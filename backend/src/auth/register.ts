import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { prisma } from '../database/prisma.js';
import type { GoogleIdentity } from './google.js';

const scrypt = promisify(scryptCallback);

export const newPasswordSchema = z
  .string()
  .min(8, 'A senha deve ter no mínimo 8 caracteres.')
  .max(72, 'A senha deve ter no máximo 72 caracteres.');

export const registerBodySchema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(2, 'O nome da empresa deve ter no mínimo 2 caracteres.')
    .max(120, 'O nome da empresa deve ter no máximo 120 caracteres.'),
  name: z
    .string()
    .trim()
    .min(2, 'Seu nome deve ter no mínimo 2 caracteres.')
    .max(120, 'Seu nome deve ter no máximo 120 caracteres.'),
  email: z
    .string()
    .trim()
    .email('Informe um e-mail válido.')
    .max(254, 'O e-mail deve ter no máximo 254 caracteres.'),
  password: newPasswordSchema,
  googleCredential: z.string().min(1).max(10_000).optional(),
});

export async function registerOrganizationOwner(
  input: z.infer<typeof registerBodySchema>,
  googleIdentity?: GoogleIdentity,
) {
  const email = googleIdentity?.email ?? input.email.toLowerCase();
  const passwordHash = await hashPassword(input.password);

  try {
    return await prisma.$transaction(async (transaction) => {
      const organization = await transaction.organization.create({
        data: { name: input.organizationName },
      });

      const user = await transaction.user.create({
        data: {
          name: input.name,
          email,
          passwordHash,
          googleSubject: googleIdentity?.subject,
          role: 'OWNER',
          organizationId: organization.id,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          organizationId: true,
        },
      });

      return { organization, user };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new EmailAlreadyRegisteredError();
    }

    throw error;
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = (await scrypt(password, salt, 64)) as Buffer;

  return `scrypt$${salt}$${Buffer.from(derivedKey).toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, salt, expectedHashHex] = parts;
  if (!salt || !expectedHashHex) {
    return false;
  }

  try {
    const derivedKey = (await scrypt(password, salt, 64)) as Buffer;
    const expectedKey = Buffer.from(expectedHashHex, 'hex');

    if (derivedKey.length !== expectedKey.length) {
      return false;
    }

    return timingSafeEqual(derivedKey, expectedKey);
  } catch {
    return false;
  }
}

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super('E-mail já cadastrado.');
  }
}
