import type {
  Appointment,
  Customer,
  Prisma,
  Professional,
  ProfessionalService,
  ProfessionalWorkSchedule,
  Service,
  Weekday,
} from '@prisma/client';
import { z } from 'zod';

import { recordChange, type Actor, type AuditWriter } from '../audit/audit-log.js';
import { prisma } from '../database/prisma.js';
import { retryTransaction } from '../database/retry-transaction.js';
import {
  assertAcceptsAppointments,
  isValidCalendarDate,
  SCHEDULE_DEFAULT_TIMEZONE,
  ServiceNotProvidedByProfessionalError,
  timeToMinutes,
} from '../schedule/availability.js';
import { CustomerNotFoundError } from './customer.js';
import { recordReminder, cancelReminder, type ReminderSql } from '../queue/reminder-store.js';

export function parseAppointmentDate(input: string | Date): Date {
  if (input instanceof Date) {
    return input;
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    // Data sem horário: início do dia comercial. Sem isto, "-24" de "2026-09-24" pareceria offset.
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return new Date(`${trimmed}T00:00:00-03:00`);
    }
    // Se não tiver indicador de timezone (Z ou offset +/-HH:mm),
    // assume o fuso horário padrão America/Sao_Paulo (-03:00)
    if (!/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(trimmed)) {
      return new Date(`${trimmed}-03:00`);
    }
    return new Date(trimmed);
  }
  return new Date(input);
}

export function getDateTimePartsInTimezone(
  date: Date,
  timeZone: string = SCHEDULE_DEFAULT_TIMEZONE,
) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'long',
  });
  const parts = formatter.formatToParts(date);
  const partMap: Record<string, string> = {};
  for (const part of parts) {
    partMap[part.type] = part.value;
  }
  const year = partMap.year;
  const month = partMap.month;
  const day = partMap.day;
  const rawHour = (partMap.hour ?? '00').padStart(2, '0');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = (partMap.minute ?? '00').padStart(2, '0');
  const weekday = (partMap.weekday ?? '').toUpperCase() as Weekday;
  const dateStr = `${year}-${month}-${day}`;
  const timeStr = `${hour}:${minute}`;

  return { dateStr, timeStr, weekday };
}

export const createAppointmentSchema = z.object({
  customerId: z.string().uuid('ID do cliente inválido.'),
  professionalId: z.string().uuid('ID do profissional inválido.'),
  serviceId: z.string().uuid('ID do serviço inválido.'),
  startsAt: z
    .string({
      required_error: 'O horário de início (startsAt) é obrigatório.',
      invalid_type_error: 'O horário de início deve ser uma string ISO 8601.',
    })
    .refine(
      (val) => {
        const date = parseAppointmentDate(val);
        // O JavaScript aceita 30/02 e o converte em 02/03: o dia escrito precisa existir.
        return !isNaN(date.getTime()) && isValidCalendarDate(val.trim().slice(0, 10));
      },
      { message: 'Data/horário de início inválido.' },
    )
    .refine((val) => parseAppointmentDate(val).getTime() % 60_000 === 0, {
      message: 'O horário de início deve ser um minuto exato, sem segundos.',
    }),
});

export const appointmentParamsSchema = z.object({
  id: z.string().uuid('ID da reserva inválido.'),
});

export function parseAppointmentFilterEndDate(input: string | Date): Date {
  if (input instanceof Date) {
    return input;
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return parseAppointmentDate(`${trimmed}T23:59:59.999-03:00`);
    }
    return parseAppointmentDate(trimmed);
  }
  return new Date(input);
}

export const listAppointmentsQuerySchema = z
  .object({
    professionalId: z.string().uuid('ID do profissional inválido.').optional(),
    customerId: z.string().uuid('ID do cliente inválido.').optional(),
    startDate: z
      .string({ invalid_type_error: 'A data inicial (startDate) deve ser uma string.' })
      .refine((val) => !isNaN(parseAppointmentDate(val).getTime()), {
        message: 'Data inicial (startDate) inválida.',
      })
      .optional(),
    endDate: z
      .string({ invalid_type_error: 'A data final (endDate) deve ser uma string.' })
      .refine((val) => !isNaN(parseAppointmentDate(val).getTime()), {
        message: 'Data final (endDate) inválida.',
      })
      .optional(),
  })
  .refine(
    (data) => {
      if (data.startDate && data.endDate) {
        const start = parseAppointmentDate(data.startDate).getTime();
        const end = parseAppointmentFilterEndDate(data.endDate).getTime();
        return start <= end;
      }
      return true;
    },
    {
      message: 'A data inicial (startDate) deve ser menor ou igual à data final (endDate).',
      path: ['endDate'],
    },
  );

export type ListAppointmentsFilters = z.infer<typeof listAppointmentsQuerySchema>;

export { CustomerNotFoundError, ServiceNotProvidedByProfessionalError };

export class ProfessionalNotFoundError extends Error {
  constructor(message: string = 'Profissional não encontrado na organização.') {
    super(message);
    this.name = 'ProfessionalNotFoundError';
  }
}

export class ServiceNotFoundError extends Error {
  constructor(message: string = 'Serviço não encontrado na organização.') {
    super(message);
    this.name = 'ServiceNotFoundError';
  }
}

export class AppointmentOutsideWorkScheduleError extends Error {
  constructor(
    message: string = 'O horário da reserva está fora da jornada de trabalho do profissional.',
  ) {
    super(message);
    this.name = 'AppointmentOutsideWorkScheduleError';
  }
}

export class AppointmentInPastError extends Error {
  constructor() {
    super('Este horário já passou. Escolha outro.');
    this.name = 'AppointmentInPastError';
  }
}

export class AppointmentConflictError extends Error {
  constructor(
    message: string = 'Conflito de horário: já existe uma reserva agendada para este profissional no intervalo selecionado.',
  ) {
    super(message);
    this.name = 'AppointmentConflictError';
  }
}

export class AppointmentNotFoundError extends Error {
  constructor(message: string = 'Reserva não encontrada na organização.') {
    super(message);
    this.name = 'AppointmentNotFoundError';
  }
}

/** Texto que identifica a reserva no histórico, mesmo que os cadastros mudem depois. */
function describeAppointment(service: string, customer: string, startsAt: Date) {
  const { dateStr, timeStr } = getDateTimePartsInTimezone(startsAt);
  const [year, month, day] = dateStr.split('-');
  return `${service} · ${customer} · ${day}/${month}/${year} ${timeStr}`;
}

export type AppointmentDatabase = AuditWriter & {
  // Ausente somente nos doubles em memória; Prisma real sempre fornece SQL transacional.
  $executeRaw?: ReminderSql['$executeRaw'];
  customer: {
    findFirst: (args: Prisma.CustomerFindFirstArgs) => Promise<Customer | null>;
  };
  professional: {
    findFirst: (args: Prisma.ProfessionalFindFirstArgs) => Promise<Professional | null>;
  };
  service: {
    findFirst: (args: Prisma.ServiceFindFirstArgs) => Promise<Service | null>;
  };
  professionalService: {
    findFirst: (
      args: Prisma.ProfessionalServiceFindFirstArgs,
    ) => Promise<ProfessionalService | null>;
  };
  professionalWorkSchedule: {
    findMany: (
      args: Prisma.ProfessionalWorkScheduleFindManyArgs,
    ) => Promise<ProfessionalWorkSchedule[]>;
  };
  appointment: {
    create: (args: Prisma.AppointmentCreateArgs) => Promise<Appointment>;
    findFirst: (args: Prisma.AppointmentFindFirstArgs) => Promise<Appointment | null>;
    findMany: (args: Prisma.AppointmentFindManyArgs) => Promise<Appointment[]>;
    update: (args: Prisma.AppointmentUpdateArgs) => Promise<Appointment>;
  };
  $transaction?: <T>(fn: (tx: AppointmentDatabase) => Promise<T>) => Promise<T>;
};

export async function createAppointment(
  input: z.infer<typeof createAppointmentSchema>,
  organizationId: string,
  db: AppointmentDatabase = prisma,
  actor?: Actor,
): Promise<Appointment> {
  if (db.$executeRaw && !db.$transaction) throw new Error('Lembretes exigem transação.');
  const [customer, professional, service] = await Promise.all([
    db.customer.findFirst({
      where: { id: input.customerId, organizationId },
    }),
    db.professional.findFirst({
      where: { id: input.professionalId, organizationId },
    }),
    db.service.findFirst({
      where: { id: input.serviceId, organizationId },
    }),
  ]);

  if (!customer) {
    throw new CustomerNotFoundError('Cliente não encontrado na organização.');
  }

  if (!professional) {
    throw new ProfessionalNotFoundError('Profissional não encontrado na organização.');
  }

  if (!service) {
    throw new ServiceNotFoundError('Serviço não encontrado na organização.');
  }

  assertAcceptsAppointments(professional, service);

  const professionalService = await db.professionalService.findFirst({
    where: {
      professionalId: input.professionalId,
      serviceId: input.serviceId,
    },
  });

  if (!professionalService) {
    throw new ServiceNotProvidedByProfessionalError(
      'O profissional selecionado não executa este serviço.',
    );
  }

  const startsAt = parseAppointmentDate(input.startsAt);
  if (startsAt.getTime() <= Date.now()) throw new AppointmentInPastError();
  const endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60 * 1000);

  // Verificar jornada de trabalho no fuso horário comercial
  const startParts = getDateTimePartsInTimezone(startsAt, SCHEDULE_DEFAULT_TIMEZONE);
  const endParts = getDateTimePartsInTimezone(endsAt, SCHEDULE_DEFAULT_TIMEZONE);

  if (startParts.dateStr !== endParts.dateStr) {
    throw new AppointmentOutsideWorkScheduleError(
      'O horário da reserva está fora da jornada de trabalho do profissional.',
    );
  }

  const schedules = await db.professionalWorkSchedule.findMany({
    where: {
      professionalId: input.professionalId,
      weekday: startParts.weekday,
    },
  });

  const startMinutes = timeToMinutes(startParts.timeStr);
  const endMinutes = timeToMinutes(endParts.timeStr);

  const isWithinShift = schedules.some((shift) => {
    const shiftStart = timeToMinutes(shift.startTime);
    const shiftEnd = timeToMinutes(shift.endTime);
    return shiftStart <= startMinutes && endMinutes <= shiftEnd;
  });

  if (!isWithinShift) {
    throw new AppointmentOutsideWorkScheduleError(
      'O horário da reserva está fora da jornada de trabalho do profissional.',
    );
  }

  const executeTx = db.$transaction
    ? (fn: (tx: AppointmentDatabase) => Promise<Appointment>) => db.$transaction!(fn)
    : (fn: (tx: AppointmentDatabase) => Promise<Appointment>) => fn(db);

  try {
    return await retryTransaction(() =>
      executeTx(async (tx: AppointmentDatabase) => {
        // Verificação em nível de aplicação (fast-path)
        const existingConflict = await tx.appointment.findFirst({
          where: {
            professionalId: input.professionalId,
            status: 'SCHEDULED',
            startsAt: { lt: endsAt },
            endsAt: { gt: startsAt },
          },
        });

        if (existingConflict) {
          throw new AppointmentConflictError(
            'Conflito de horário: já existe uma reserva agendada para este profissional no intervalo selecionado.',
          );
        }

        const appointment = await tx.appointment.create({
          data: {
            organizationId,
            customerId: input.customerId,
            professionalId: input.professionalId,
            serviceId: input.serviceId,
            startsAt,
            endsAt,
            status: 'SCHEDULED',
            priceInCents: service.priceInCents,
          },
        });
        if (db.$executeRaw) {
          if (!tx.$executeRaw) throw new Error('Transação sem suporte a lembretes.');
          await recordReminder({ $executeRaw: tx.$executeRaw.bind(tx) }, appointment);
        }
        await recordChange(tx, {
          organizationId,
          actor,
          action: 'CREATED',
          entity: 'APPOINTMENT',
          entityId: appointment.id,
          summary: describeAppointment(service.name, customer.name, startsAt),
          changes: [
            { field: 'customer', from: null, to: customer.name },
            { field: 'professional', from: null, to: professional.name },
            { field: 'service', from: null, to: service.name },
            { field: 'startsAt', from: null, to: startsAt.toISOString() },
            { field: 'priceInCents', from: null, to: service.priceInCents },
          ],
        });
        return appointment;
      }),
    );
  } catch (error: unknown) {
    const err = error as {
      code?: string;
      meta?: { driverException?: { code?: string } };
      message?: string;
    };
    if (
      error instanceof AppointmentConflictError ||
      err?.code === '23P01' || // PostgreSQL exclusion_violation
      err?.code === 'P2004' || // Prisma: database constraint failed
      err?.code === 'P2002' || // Prisma: unique/exclusion violation
      err?.meta?.driverException?.code === '23P01' ||
      String(err?.message).includes('no_overlapping_scheduled_appointments') ||
      String(err?.message).includes('exclusion')
    ) {
      throw new AppointmentConflictError(
        'Conflito de horário: já existe uma reserva agendada para este profissional no intervalo selecionado.',
      );
    }
    throw error;
  }
}

export async function cancelAppointment(
  appointmentId: string,
  organizationId: string,
  db: AppointmentDatabase = prisma,
  actor?: Actor,
): Promise<Appointment> {
  if (db.$executeRaw && !db.$transaction) throw new Error('Lembretes exigem transação.');
  const cancel = async (tx: AppointmentDatabase) => {
    const appointment = await tx.appointment.findFirst({
      where: {
        id: appointmentId,
        organizationId,
      },
    });

    if (!appointment) {
      throw new AppointmentNotFoundError('Reserva não encontrada na organização.');
    }

    if (appointment.status === 'CANCELLED') {
      return appointment;
    }

    const cancelled = await tx.appointment.update({
      where: { id: appointmentId },
      data: {
        status: 'CANCELLED',
        updatedAt: new Date(),
      },
    });
    if (db.$executeRaw) {
      if (!tx.$executeRaw) throw new Error('Transação sem suporte a lembretes.');
      await cancelReminder({ $executeRaw: tx.$executeRaw.bind(tx) }, organizationId, appointmentId);
    }
    if (tx.auditLog) {
      const [service, customer] = [
        await tx.service.findFirst({ where: { id: appointment.serviceId, organizationId } }),
        await tx.customer.findFirst({ where: { id: appointment.customerId, organizationId } }),
      ];
      await recordChange(tx, {
        organizationId,
        actor,
        action: 'CANCELLED',
        entity: 'APPOINTMENT',
        entityId: appointmentId,
        summary: describeAppointment(
          service?.name ?? 'Serviço',
          customer?.name ?? 'Cliente',
          appointment.startsAt,
        ),
        changes: [{ field: 'status', from: 'SCHEDULED', to: 'CANCELLED' }],
      });
    }
    return cancelled;
  };
  return retryTransaction(() => (db.$transaction ? db.$transaction(cancel) : cancel(db)));
}

export async function listAppointments(
  organizationId: string,
  filters: ListAppointmentsFilters = {},
  db: AppointmentDatabase = prisma,
): Promise<Appointment[]> {
  const startsAtFilter: Prisma.DateTimeFilter = {};
  if (filters.startDate) {
    startsAtFilter.gte = parseAppointmentDate(filters.startDate);
  }
  if (filters.endDate) {
    startsAtFilter.lte = parseAppointmentFilterEndDate(filters.endDate);
  }

  const hasDateFilter = Boolean(filters.startDate || filters.endDate);

  return await db.appointment.findMany({
    where: {
      organizationId,
      ...(filters.professionalId ? { professionalId: filters.professionalId } : {}),
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(hasDateFilter ? { startsAt: startsAtFilter } : {}),
    },
    orderBy: { startsAt: 'asc' },
  });
}
