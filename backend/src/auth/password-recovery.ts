import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { EmailDeliveryError, type EmailSender } from '../email/email.js';
import { hashPassword, newPasswordSchema } from './register.js';

export const forgotPasswordBodySchema = z.object({ email: z.string().trim().email().max(254) });
export const resetPasswordBodySchema = z.object({
  token: z.string().min(1).max(500),
  password: newPasswordSchema,
});

export class InvalidRecoveryTokenError extends Error {
  readonly statusCode = 400;
  constructor() {
    super('Este link é inválido, expirou ou já foi usado. Peça um novo em "Esqueci minha senha".');
    this.name = 'InvalidRecoveryTokenError';
  }
}

type Account = { id: string; email: string; passwordHash: string };
/** `User` no modo compartilhado, `Account` na base Accounts do modo dedicado. */
export type IdentityTable = {
  findUnique: (args: {
    where: { id: string } | { email: string };
    select: { id: true; email: true; passwordHash: true };
  }) => Promise<Account | null>;
  updateMany: (args: {
    where: { id: string; passwordHash: string };
    data: { passwordHash: string };
  }) => Promise<{ count: number }>;
};

const TOKEN_LIFETIME_MS = 60 * 60_000;
/** Protege a caixa de entrada do dono da conta e a cota diária do provedor. */
const MAX_EMAILS_PER_HOUR = 3;
const select = { id: true, email: true, passwordHash: true } as const;

/**
 * A assinatura inclui a senha atual: trocar a senha invalida o link, que assim só funciona uma vez
 * sem precisar de tabela de tokens. O prefixo impede confundi-la com a assinatura de uma sessão.
 */
function sign(account: Account, expiresAt: number, secret: string) {
  return createHmac('sha256', secret)
    .update(`password-recovery:${account.id}:${expiresAt}:${account.passwordHash}`)
    .digest();
}

export function createRecoveryToken(account: Account, secret: string, now = Date.now()) {
  const expiresAt = now + TOKEN_LIFETIME_MS;
  return `${account.id}.${expiresAt}.${sign(account, expiresAt, secret).toString('base64url')}`;
}

export function composeRecoveryEmail(link: string) {
  const intro = 'Recebemos um pedido para criar uma nova senha no AgendaPro.';
  const notice =
    'O link vale por 1 hora e só pode ser usado uma vez. Se não foi você, ignore este e-mail: sua senha continua a mesma.';
  return {
    subject: 'Crie uma nova senha no AgendaPro',
    text: [intro, `Para continuar, acesse:\n${link}`, notice].join('\n\n'),
    html:
      `<html><body><p>${intro}</p><p><a href="${link}">Criar nova senha</a></p>` +
      `<p>Se o link acima não abrir, copie este endereço no navegador:<br>${link}</p>` +
      `<p>${notice}</p></body></html>`,
  };
}

export function createPasswordRecovery(
  table: IdentityTable,
  sendEmail: EmailSender,
  siteUrl: string,
) {
  const sentAt = new Map<string, number[]>();

  return {
    /**
     * Nunca informa se a conta existe. O envio não é aguardado: a demora do provedor também
     * revelaria isso. `onFailure` recebe somente um código técnico.
     */
    async request(email: string, secret: string, onFailure: (code: string) => void) {
      const account = await table.findUnique({ where: { email: email.toLowerCase() }, select });
      if (!account) return;
      const now = Date.now();
      const recent = (sentAt.get(account.id) ?? []).filter((time) => now - time < 60 * 60_000);
      if (recent.length >= MAX_EMAILS_PER_HOUR) return;
      sentAt.set(account.id, [...recent, now]);

      const token = createRecoveryToken(account, secret, now);
      void sendEmail({
        id: randomUUID(),
        fromName: 'AgendaPro',
        to: { email: account.email },
        ...composeRecoveryEmail(`${siteUrl}/#redefinir-senha=${token}`),
      }).catch((error: unknown) =>
        onFailure(error instanceof EmailDeliveryError ? error.code : 'erro inesperado'),
      );
    },

    async reset({ token, password }: z.infer<typeof resetPasswordBodySchema>, secret: string) {
      const [id, expiry, signature, ...rest] = token.split('.');
      const expiresAt = Number(expiry);
      if (
        rest.length ||
        !signature ||
        !z.string().uuid().safeParse(id).success ||
        !(expiresAt > Date.now())
      )
        throw new InvalidRecoveryTokenError();
      const account = await table.findUnique({ where: { id }, select });
      if (!account) throw new InvalidRecoveryTokenError();
      const received = Buffer.from(signature, 'base64url');
      const expected = sign(account, expiresAt, secret);
      if (received.length !== expected.length || !timingSafeEqual(received, expected))
        throw new InvalidRecoveryTokenError();

      // A condição na senha atual impede que dois usos simultâneos do mesmo link funcionem.
      const updated = await table.updateMany({
        where: { id, passwordHash: account.passwordHash },
        data: { passwordHash: await hashPassword(password) },
      });
      if (updated.count !== 1) throw new InvalidRecoveryTokenError();
    },
  };
}

export type PasswordRecovery = ReturnType<typeof createPasswordRecovery>;
