import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { EmailDeliveryError } from '../email/email.js';
import type { ReminderSender } from './reminder-email.js';

export type ReminderSql = {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray | Prisma.Sql,
    ...values: unknown[]
  ): Promise<T>;
  $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<number>;
};
export type ReminderRow = {
  id: string;
  organizationId: string;
  appointmentId: string;
  dueAt: Date;
};

export const REMINDER_LEAD_MS = 24 * 60 * 60 * 1000;
export class ReminderNotDueError extends Error {
  constructor(readonly delayMs: number) {
    super('Lembrete ainda não está no horário de processamento.');
    this.name = 'ReminderNotDueError';
  }
}
export function reminderSchedule(startsAt: Date, now = new Date()) {
  return {
    dueAt: new Date(Math.max(now.getTime(), startsAt.getTime() - REMINDER_LEAD_MS)),
    status: startsAt <= now ? ('SKIPPED' as const) : ('PENDING' as const),
  };
}

/** Executar dentro da MESMA transação que cria a reserva; sem Redis no caminho HTTP. */
export async function recordReminder(
  db: Pick<ReminderSql, '$executeRaw'>,
  appointment: { id: string; organizationId: string; startsAt: Date },
  now = new Date(),
) {
  const plan = reminderSchedule(appointment.startsAt, now);
  await db.$executeRaw`
    INSERT INTO "ReminderOutbox" ("id", "organizationId", "appointmentId", "dueAt", "status", "updatedAt")
    VALUES (${randomUUID()}::uuid, ${appointment.organizationId}::uuid, ${appointment.id}::uuid,
            ${plan.dueAt}, ${plan.status}::"ReminderStatus", ${now})`;
}

export async function cancelReminder(
  db: Pick<ReminderSql, '$executeRaw'>,
  organizationId: string,
  appointmentId: string,
) {
  await db.$executeRaw`
    UPDATE "ReminderOutbox" SET "status" = 'CANCELLED', "updatedAt" = NOW()
    WHERE "organizationId" = ${organizationId}::uuid AND "appointmentId" = ${appointmentId}::uuid
      AND "status" IN ('PENDING', 'QUEUED')`;
}

export async function pendingReminders(
  db: ReminderSql,
  organizationId: string,
): Promise<ReminderRow[]> {
  return db.$queryRaw<ReminderRow[]>`
    SELECT "id", "organizationId", "appointmentId", "dueAt" FROM "ReminderOutbox"
    WHERE "organizationId" = ${organizationId}::uuid
      AND ("status" = 'PENDING' OR ("status" = 'QUEUED' AND "dueAt" <= NOW()))
    ORDER BY CASE WHEN "status" = 'PENDING' THEN 0 ELSE 1 END, "updatedAt", "id" LIMIT 100`;
}

export async function markQueued(db: ReminderSql, row: ReminderRow) {
  // Não ressuscitar um trabalho que foi cancelado/processado durante queue.add().
  await db.$executeRaw`
    UPDATE "ReminderOutbox" SET "status" = 'QUEUED', "updatedAt" = NOW()
    WHERE "id" = ${row.id}::uuid AND "organizationId" = ${row.organizationId}::uuid
      AND "appointmentId" = ${row.appointmentId}::uuid AND "status" IN ('PENDING', 'QUEUED')`;
}

type ReminderKey = Pick<ReminderRow, 'id' | 'organizationId' | 'appointmentId'>;

/** Simulação, sem envio: o efeito é exclusivamente esta atualização atômica no PostgreSQL. */
export async function processStoredReminder(db: ReminderSql, row: ReminderKey) {
  const processed = await db.$queryRaw<Array<{ id: string }>>`
    UPDATE "ReminderOutbox" AS r SET "status" = 'PROCESSED', "processedAt" = NOW(), "updatedAt" = NOW()
    FROM "Appointment" AS a
    WHERE r."id" = ${row.id}::uuid AND r."organizationId" = ${row.organizationId}::uuid
      AND r."appointmentId" = ${row.appointmentId}::uuid AND r."status" IN ('PENDING', 'QUEUED')
      AND r."dueAt" <= NOW() AND a."id" = r."appointmentId" AND a."organizationId" = r."organizationId"
      AND a."status" = 'SCHEDULED' AND a."startsAt" > NOW()
    RETURNING r."id"`;
  if (processed.length) return 'processed' as const;
  return settleUnavailable(db, row);
}

/** Pedido que não pôde ser processado agora: adia, ou encerra se a reserva não vale mais. */
async function settleUnavailable(db: ReminderSql, row: ReminderKey) {
  const early = await db.$queryRaw<Array<{ delayMs: number }>>`
    SELECT LEAST(60000, CEIL(EXTRACT(EPOCH FROM (GREATEST(r."dueAt", r."nextAttemptAt") - NOW())) * 1000))::integer AS "delayMs"
    FROM "ReminderOutbox" AS r JOIN "Appointment" AS a
      ON a."id" = r."appointmentId" AND a."organizationId" = r."organizationId"
    WHERE r."id" = ${row.id}::uuid AND r."organizationId" = ${row.organizationId}::uuid
      AND r."appointmentId" = ${row.appointmentId}::uuid AND r."status" IN ('PENDING', 'QUEUED')
      AND GREATEST(r."dueAt", r."nextAttemptAt") > NOW()
      AND a."status" = 'SCHEDULED' AND a."startsAt" > NOW()`;
  if (early.length) throw new ReminderNotDueError(Math.max(1000, early[0].delayMs));
  await db.$executeRaw`
    UPDATE "ReminderOutbox" AS r
    SET "status" = CASE WHEN a."status" = 'CANCELLED' THEN 'CANCELLED'::"ReminderStatus" ELSE 'SKIPPED'::"ReminderStatus" END,
        "updatedAt" = NOW()
    FROM "Appointment" AS a
    WHERE r."id" = ${row.id}::uuid AND r."organizationId" = ${row.organizationId}::uuid
      AND r."appointmentId" = ${row.appointmentId}::uuid AND r."status" IN ('PENDING', 'QUEUED')
      AND a."id" = r."appointmentId" AND a."organizationId" = r."organizationId"
      AND (a."status" = 'CANCELLED' OR a."startsAt" <= NOW())`;
  return 'skipped' as const;
}

export const MAX_DELIVERY_ATTEMPTS = 6;
/** 1, 2, 4, 8, 16 minutos: as primeiras tentativas cabem na janela de idempotência do provedor. */
export const retryDelayMs = (attempts: number) => 60_000 * 2 ** (attempts - 1);

/** Pedidos vencidos e livres para uma tentativa de envio agora. */
export async function dueReminders(
  db: ReminderSql,
  organizationId: string,
): Promise<ReminderRow[]> {
  return db.$queryRaw<ReminderRow[]>`
    SELECT "id", "organizationId", "appointmentId", "dueAt" FROM "ReminderOutbox"
    WHERE "organizationId" = ${organizationId}::uuid AND "status" IN ('PENDING', 'QUEUED')
      AND "dueAt" <= NOW() AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW())
    ORDER BY "dueAt", "id" LIMIT 100`;
}

/**
 * Envio real. A primeira atualização reserva o pedido por cinco minutos, de modo que processos
 * concorrentes não enviem o mesmo lembrete; se este processo morrer, outro retoma depois disso.
 * A garantia é "ao menos uma vez": um crash entre o envio e a confirmação pode repetir a mensagem.
 */
export async function deliverStoredReminder(
  db: ReminderSql,
  row: ReminderKey,
  send: ReminderSender,
): Promise<'sent' | 'skipped' | 'failed'> {
  const [claimed] = await db.$queryRaw<
    Array<{
      attempts: number;
      startsAt: Date;
      customerName: string;
      customerEmail: string | null;
      organizationName: string;
      serviceName: string;
      professionalName: string;
    }>
  >`
    UPDATE "ReminderOutbox" AS r
    SET "attempts" = r."attempts" + 1, "nextAttemptAt" = NOW() + INTERVAL '5 minutes', "updatedAt" = NOW()
    FROM "Appointment" AS a, "Customer" AS c, "Service" AS s, "Professional" AS p, "Organization" AS o
    WHERE r."id" = ${row.id}::uuid AND r."organizationId" = ${row.organizationId}::uuid
      AND r."appointmentId" = ${row.appointmentId}::uuid AND r."status" IN ('PENDING', 'QUEUED')
      AND r."dueAt" <= NOW() AND (r."nextAttemptAt" IS NULL OR r."nextAttemptAt" <= NOW())
      AND a."id" = r."appointmentId" AND a."organizationId" = r."organizationId"
      AND a."status" = 'SCHEDULED' AND a."startsAt" > NOW()
      AND c."id" = a."customerId" AND s."id" = a."serviceId"
      AND p."id" = a."professionalId" AND o."id" = a."organizationId"
    RETURNING r."attempts", a."startsAt", c."name" AS "customerName", c."email" AS "customerEmail",
              o."name" AS "organizationName", s."name" AS "serviceName", p."name" AS "professionalName"`;
  if (!claimed) return settleUnavailable(db, row);

  const finish = (status: 'SENT' | 'SKIPPED' | 'FAILED', lastError: string | null) =>
    db.$executeRaw`
      UPDATE "ReminderOutbox"
      SET "status" = ${status}::"ReminderStatus", "lastError" = ${lastError}, "nextAttemptAt" = NULL,
          "processedAt" = CASE WHEN ${status} = 'SENT' THEN NOW() END, "updatedAt" = NOW()
      WHERE "id" = ${row.id}::uuid AND "organizationId" = ${row.organizationId}::uuid
        AND "status" IN ('PENDING', 'QUEUED')`;

  if (!claimed.customerEmail) {
    await finish('SKIPPED', 'cliente sem e-mail');
    return 'skipped';
  }

  try {
    await send({ ...claimed, id: row.id, customerEmail: claimed.customerEmail });
  } catch (error) {
    if (!(error instanceof EmailDeliveryError)) throw error;
    if (claimed.attempts >= MAX_DELIVERY_ATTEMPTS) {
      await finish('FAILED', error.code);
      return 'failed';
    }
    const delayMs = retryDelayMs(claimed.attempts);
    await db.$executeRaw`
      UPDATE "ReminderOutbox"
      SET "lastError" = ${error.code}, "updatedAt" = NOW(),
          "nextAttemptAt" = NOW() + ${delayMs}::double precision * INTERVAL '1 millisecond'
      WHERE "id" = ${row.id}::uuid AND "organizationId" = ${row.organizationId}::uuid
        AND "status" IN ('PENDING', 'QUEUED')`;
    throw new ReminderNotDueError(delayMs);
  }
  await finish('SENT', null);
  return 'sent';
}
