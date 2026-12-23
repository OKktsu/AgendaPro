import type { AuditAction, AuditEntity, AuditLog, Prisma } from '@prisma/client';
import { z } from 'zod';

import { prisma } from '../database/prisma.js';
import { retryTransaction } from '../database/retry-transaction.js';

/** Quem fez a alteração, sempre extraído da sessão autenticada. */
export type Actor = { id: string; name: string };
export type AuditValue = string | number | boolean | null;
export type AuditChange = { field: string; from: AuditValue; to: AuditValue };

export type AuditWriter = {
  // Ausente somente nos doubles em memória; Prisma real sempre registra o histórico.
  auditLog?: { create: (args: Prisma.AuditLogCreateArgs) => Promise<AuditLog> };
};

type AuditEntry = {
  organizationId: string;
  actor?: Actor;
  action: AuditAction;
  entity: AuditEntity;
  entityId: string;
  summary: string;
  changes: AuditChange[];
};

/** Executar na MESMA transação da alteração: sem histórico, a alteração também é revertida. */
export async function recordChange(db: AuditWriter, entry: AuditEntry) {
  if (!db.auditLog) return;
  const { actor, ...data } = entry;
  await db.auditLog.create({
    data: { ...data, actorId: actor?.id ?? null, actorName: actor?.name ?? 'Sistema' },
  });
}

export function createdFields<T extends object>(record: T, fields: Array<keyof T & string>) {
  return fields.map((field) => ({ field, from: null, to: record[field] as AuditValue }));
}

export function changedFields<T extends object>(
  before: T,
  after: T,
  fields: Array<keyof T & string>,
): AuditChange[] {
  return fields
    .filter((field) => before[field] !== after[field])
    .map((field) => ({
      field,
      from: before[field] as AuditValue,
      to: after[field] as AuditValue,
    }));
}

/** Usa transação quando o banco oferece; doubles em memória executam direto. */
export function inTransaction<DB, R>(
  db: DB & { $transaction?: <T>(fn: (tx: DB) => Promise<T>) => Promise<T> },
  run: (tx: DB) => Promise<R>,
): Promise<R> {
  return retryTransaction(() => (db.$transaction ? db.$transaction(run) : run(db)));
}

export const listAuditLogsQuerySchema = z.object({
  entity: z
    .enum(['APPOINTMENT', 'CUSTOMER', 'SERVICE', 'PROFESSIONAL'], {
      errorMap: () => ({ message: 'Tipo de registro inválido.' }),
    })
    .optional(),
  entityId: z.string().uuid('ID do registro inválido.').optional(),
  cursor: z.string().uuid('Cursor inválido.').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type AuditLogDatabase = {
  auditLog: { findMany: (args: Prisma.AuditLogFindManyArgs) => Promise<AuditLog[]> };
};

export async function listAuditLogs(
  organizationId: string,
  query: z.infer<typeof listAuditLogsQuerySchema>,
  db: AuditLogDatabase = prisma,
) {
  const rows = await db.auditLog.findMany({
    where: {
      organizationId,
      ...(query.entity ? { entity: query.entity } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const entries = rows.slice(0, query.limit);
  return {
    entries,
    nextCursor: rows.length > query.limit ? entries[entries.length - 1].id : null,
  };
}
