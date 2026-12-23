import { prisma } from '../database/prisma.js';
import type { TenantContext } from '../tenant/context.js';

/** Modo compartilhado: nome da empresa da sessão atual, para exibição. */
export async function findSharedOrganization(context: TenantContext) {
  return prisma.organization.findUniqueOrThrow({
    where: { id: context.organizationId },
    select: { id: true, name: true },
  });
}
