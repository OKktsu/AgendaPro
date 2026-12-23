import type { Prisma, Professional, ProfessionalService, Service } from '@prisma/client';
import { z } from 'zod';

import {
  changedFields,
  createdFields,
  inTransaction,
  recordChange,
  type Actor,
  type AuditWriter,
} from '../audit/audit-log.js';
import { prisma } from '../database/prisma.js';

const SERVICE_FIELDS = ['name', 'durationMinutes', 'priceInCents', 'active'] as const;
/** Um atendimento não atravessa a meia-noite. */
const MAX_DURATION_MINUTES = 24 * 60;
/** R$ 100.000,00: bem acima de qualquer serviço e dentro do inteiro de 32 bits do banco. */
const MAX_PRICE_IN_CENTS = 10_000_000;
const PROFESSIONAL_FIELDS = ['name', 'active'] as const;

export const createServiceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'O nome do serviço é obrigatório.')
    .max(120, 'O nome do serviço deve ter no máximo 120 caracteres.'),
  durationMinutes: z
    .number({
      required_error: 'A duração é obrigatória.',
      invalid_type_error: 'A duração deve ser um número inteiro em minutos.',
    })
    .int('A duração deve ser um número inteiro de minutos.')
    .positive('A duração deve ser maior que zero.')
    .max(MAX_DURATION_MINUTES, 'A duração deve ser de no máximo 24 horas (1440 minutos).'),
  priceInCents: z
    .number({
      required_error: 'O preço é obrigatório.',
      invalid_type_error: 'O preço deve ser um número inteiro em centavos.',
    })
    .int('O preço deve ser um número inteiro em centavos.')
    .min(0, 'O preço deve ser maior ou igual a zero.')
    .max(MAX_PRICE_IN_CENTS, 'O preço deve ser de no máximo R$ 100.000,00.'),
  active: z.boolean().optional().default(true),
});

const requireSomeField = {
  message: 'Pelo menos um campo deve ser informado para atualização.',
};

export const updateServiceSchema = createServiceSchema
  .extend({ active: z.boolean() })
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), requireSomeField);

export const createProfessionalSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'O nome do profissional é obrigatório.')
    .max(120, 'O nome do profissional deve ter no máximo 120 caracteres.'),
  active: z.boolean().optional().default(true),
});

export const updateProfessionalSchema = createProfessionalSchema
  .extend({ active: z.boolean() })
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), requireSomeField);

export const serviceIdParamsSchema = z.object({
  serviceId: z.string().uuid('ID do serviço inválido.'),
});

export const professionalIdParamsSchema = z.object({
  professionalId: z.string().uuid('ID do profissional inválido.'),
});

export const assignServiceParamsSchema = z.object({
  professionalId: z.string().uuid('ID do profissional inválido.'),
  serviceId: z.string().uuid('ID do serviço inválido.'),
});

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export type ProfessionalWithServices = Professional & {
  services?: Array<ProfessionalService & { service?: Service | null }>;
};

export type CatalogDatabase = AuditWriter & {
  $transaction?: <T>(fn: (tx: CatalogDatabase) => Promise<T>) => Promise<T>;
  service: {
    create: (args: Prisma.ServiceCreateArgs) => Promise<Service>;
    findMany: (args: Prisma.ServiceFindManyArgs) => Promise<Service[]>;
    findFirst: (args: Prisma.ServiceFindFirstArgs) => Promise<Service | null>;
    update: (args: Prisma.ServiceUpdateArgs) => Promise<Service>;
  };
  professional: {
    create: (args: Prisma.ProfessionalCreateArgs) => Promise<Professional>;
    findMany: (args: Prisma.ProfessionalFindManyArgs) => Promise<ProfessionalWithServices[]>;
    findFirst: (args: Prisma.ProfessionalFindFirstArgs) => Promise<Professional | null>;
    update: (args: Prisma.ProfessionalUpdateArgs) => Promise<Professional>;
  };
  professionalService: {
    create?: (args: Prisma.ProfessionalServiceCreateArgs) => Promise<ProfessionalService>;
    upsert: (args: Prisma.ProfessionalServiceUpsertArgs) => Promise<ProfessionalService>;
    findUnique?: (
      args: Prisma.ProfessionalServiceFindUniqueArgs,
    ) => Promise<ProfessionalService | null>;
    deleteMany: (args: Prisma.ProfessionalServiceDeleteManyArgs) => Promise<{ count: number }>;
  };
};

export async function createService(
  input: z.infer<typeof createServiceSchema>,
  organizationId: string,
  db: CatalogDatabase = prisma,
  actor?: Actor,
) {
  return await inTransaction(db, async (tx) => {
    const service = await tx.service.create({
      data: {
        name: input.name,
        durationMinutes: input.durationMinutes,
        priceInCents: input.priceInCents,
        active: input.active ?? true,
        organizationId,
      },
    });
    await recordChange(tx, {
      organizationId,
      actor,
      action: 'CREATED',
      entity: 'SERVICE',
      entityId: service.id,
      summary: service.name,
      changes: createdFields(service, [...SERVICE_FIELDS]),
    });
    return service;
  });
}

export async function updateService(
  id: string,
  input: z.infer<typeof updateServiceSchema>,
  organizationId: string,
  db: CatalogDatabase = prisma,
  actor?: Actor,
) {
  return await inTransaction(db, async (tx) => {
    const existing = await tx.service.findFirst({ where: { id, organizationId } });

    if (!existing) {
      throw new NotFoundError('Serviço não encontrado na organização.');
    }

    const updated = await tx.service.update({ where: { id }, data: input });
    const changes = changedFields(existing, updated, [...SERVICE_FIELDS]);
    if (changes.length) {
      await recordChange(tx, {
        organizationId,
        actor,
        action: 'UPDATED',
        entity: 'SERVICE',
        entityId: id,
        summary: updated.name,
        changes,
      });
    }
    return updated;
  });
}

export async function listServices(organizationId: string, db: CatalogDatabase = prisma) {
  return await db.service.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'asc' },
  });
}

export async function createProfessional(
  input: z.infer<typeof createProfessionalSchema>,
  organizationId: string,
  db: CatalogDatabase = prisma,
  actor?: Actor,
) {
  return await inTransaction(db, async (tx) => {
    const professional = await tx.professional.create({
      data: {
        name: input.name,
        active: input.active ?? true,
        organizationId,
      },
    });
    await recordChange(tx, {
      organizationId,
      actor,
      action: 'CREATED',
      entity: 'PROFESSIONAL',
      entityId: professional.id,
      summary: professional.name,
      changes: createdFields(professional, [...PROFESSIONAL_FIELDS]),
    });
    return professional;
  });
}

export async function updateProfessional(
  id: string,
  input: z.infer<typeof updateProfessionalSchema>,
  organizationId: string,
  db: CatalogDatabase = prisma,
  actor?: Actor,
) {
  return await inTransaction(db, async (tx) => {
    const existing = await tx.professional.findFirst({ where: { id, organizationId } });

    if (!existing) {
      throw new NotFoundError('Profissional não encontrado na organização.');
    }

    const updated = await tx.professional.update({ where: { id }, data: input });
    const changes = changedFields(existing, updated, [...PROFESSIONAL_FIELDS]);
    if (changes.length) {
      await recordChange(tx, {
        organizationId,
        actor,
        action: 'UPDATED',
        entity: 'PROFESSIONAL',
        entityId: id,
        summary: updated.name,
        changes,
      });
    }
    return updated;
  });
}

export async function listProfessionals(organizationId: string, db: CatalogDatabase = prisma) {
  return await db.professional.findMany({
    where: { organizationId },
    include: {
      services: {
        include: {
          service: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

export async function assignProfessionalToService(
  professionalId: string,
  serviceId: string,
  organizationId: string,
  db: CatalogDatabase = prisma,
  actor?: Actor,
) {
  return await inTransaction(db, async (tx) => {
    const professional = await tx.professional.findFirst({
      where: {
        id: professionalId,
        organizationId,
      },
    });

    if (!professional) {
      throw new NotFoundError('Profissional não encontrado na organização.');
    }

    const service = await tx.service.findFirst({
      where: {
        id: serviceId,
        organizationId,
      },
    });

    if (!service) {
      throw new NotFoundError('Serviço não encontrado na organização.');
    }

    const link = { professionalId_serviceId: { professionalId, serviceId } };
    const alreadyLinked = await tx.professionalService.findUnique?.({ where: link });
    const professionalService = await tx.professionalService.upsert({
      where: link,
      create: {
        professionalId,
        serviceId,
      },
      update: {},
    });

    if (!alreadyLinked) {
      await recordChange(tx, {
        organizationId,
        actor,
        action: 'UPDATED',
        entity: 'PROFESSIONAL',
        entityId: professionalId,
        summary: professional.name,
        changes: [{ field: 'service', from: null, to: service.name }],
      });
    }

    return {
      professional,
      service,
      professionalService,
    };
  });
}

/** Remove apenas o vínculo; reservas já criadas com este serviço continuam na agenda. */
export async function unassignProfessionalFromService(
  professionalId: string,
  serviceId: string,
  organizationId: string,
  db: CatalogDatabase = prisma,
  actor?: Actor,
) {
  await inTransaction(db, async (tx) => {
    const professional = await tx.professional.findFirst({
      where: { id: professionalId, organizationId },
    });

    if (!professional) {
      throw new NotFoundError('Profissional não encontrado na organização.');
    }

    const removed = await tx.professionalService.deleteMany({
      where: { professionalId, serviceId },
    });

    if (removed.count === 0) {
      throw new NotFoundError('Este serviço não está vinculado ao profissional.');
    }

    const service = await tx.service.findFirst({ where: { id: serviceId, organizationId } });
    await recordChange(tx, {
      organizationId,
      actor,
      action: 'UPDATED',
      entity: 'PROFESSIONAL',
      entityId: professionalId,
      summary: professional.name,
      changes: [{ field: 'service', from: service?.name ?? 'Serviço', to: null }],
    });
  });
}
