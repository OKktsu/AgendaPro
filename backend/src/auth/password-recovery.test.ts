import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { EmailDeliveryError, type EmailMessage, type EmailSender } from '../email/email.js';
import { signJwt, verifyJwt } from './jwt.js';
import {
  createPasswordRecovery,
  createRecoveryToken,
  type IdentityTable,
} from './password-recovery.js';
import { hashPassword, verifyPassword } from './register.js';

const SECRET = 'segredo-de-teste';
const apps = new Set<ReturnType<typeof buildApp>>();
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all([...apps].map((app) => app.close()));
  apps.clear();
});

async function setup(sendEmail = vi.fn<EmailSender>(async () => {})) {
  const account = {
    id: randomUUID(),
    email: 'dona@empresa.test',
    passwordHash: await hashPassword('senha-antiga'),
  };
  const table: IdentityTable = {
    findUnique: async ({ where }) =>
      ('id' in where ? where.id === account.id : where.email === account.email)
        ? { ...account }
        : null,
    updateMany: async ({ where, data }) => {
      if (where.id !== account.id || where.passwordHash !== account.passwordHash)
        return { count: 0 };
      account.passwordHash = data.passwordHash;
      return { count: 1 };
    },
  };
  const app = buildApp({
    jwtSecret: SECRET,
    authRateLimit: 100,
    passwordRecovery: createPasswordRecovery(table, sendEmail, 'https://app.test'),
  });
  apps.add(app);
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  return {
    account,
    sendEmail,
    forgot: (email: string) => post('/auth/forgot-password', { email }),
    reset: (token: string, password = 'senha-nova-1') =>
      post('/auth/reset-password', { token, password }),
  };
}
const tokenFrom = (message: EmailMessage) =>
  /https:\/\/app\.test\/#redefinir-senha=(\S+)/.exec(message.text)![1];

describe('recuperação de senha', () => {
  it('envia um link que troca a senha uma única vez', async () => {
    const { account, sendEmail, forgot, reset } = await setup();
    expect((await forgot(' Dona@Empresa.test ')).statusCode).toBe(202);
    expect(sendEmail.mock.calls[0][0].to.email).toBe('dona@empresa.test');
    const token = tokenFrom(sendEmail.mock.calls[0][0]);

    expect((await reset(token, 'curta')).statusCode).toBe(400);
    expect((await reset(token)).statusCode).toBe(204);
    expect(await verifyPassword('senha-nova-1', account.passwordHash)).toBe(true);
    const reused = await reset(token, 'outra-senha-2');
    expect(reused.statusCode).toBe(400);
    expect(reused.json().message).toContain('já foi usado');
    expect(await verifyPassword('senha-nova-1', account.passwordHash)).toBe(true);
  });

  it('dois usos simultâneos do mesmo link: somente um funciona', async () => {
    const { account, reset } = await setup();
    const token = createRecoveryToken(account, SECRET);
    const results = await Promise.all([reset(token, 'senha-nova-a'), reset(token, 'senha-nova-b')]);
    expect(results.map((result) => result.statusCode).sort()).toEqual([204, 400]);
  });

  it('responde igual para conta inexistente e quando o provedor falha', async () => {
    const failing = vi.fn<EmailSender>(async () => {
      throw new EmailDeliveryError('HTTP 401 unauthorized');
    });
    const { sendEmail, forgot } = await setup(failing);
    const missing = await forgot('ninguem@empresa.test');
    expect(sendEmail).not.toHaveBeenCalled();
    const existing = await forgot('dona@empresa.test');
    expect(sendEmail).toHaveBeenCalledOnce();
    expect([existing.statusCode, existing.body]).toEqual([missing.statusCode, missing.body]);
  });

  it('não espera o provedor para responder', async () => {
    const { forgot } = await setup(vi.fn<EmailSender>(() => new Promise(() => {})));
    expect((await forgot('dona@empresa.test')).statusCode).toBe(202);
  });

  it('envia no máximo três e-mails por hora para a mesma conta', async () => {
    const { sendEmail, forgot } = await setup();
    for (let attempt = 0; attempt < 5; attempt++)
      expect((await forgot('dona@empresa.test')).statusCode).toBe(202);
    expect(sendEmail).toHaveBeenCalledTimes(3);
  });

  it('recusa link expirado, adulterado, de outro segredo e token de sessão', async () => {
    const { account, reset } = await setup();
    const valid = createRecoveryToken(account, SECRET);
    const [id, expiry, signature] = valid.split('.');
    const session = signJwt(
      { ...account, name: 'Dona', role: 'OWNER', organizationId: randomUUID() },
      SECRET,
    );
    for (const token of [
      createRecoveryToken(account, SECRET, Date.now() - 61 * 60_000),
      `${id}.${Number(expiry) + 1}.${signature}`,
      `${randomUUID()}.${expiry}.${signature}`,
      `${id}.${expiry}.`,
      `${valid}.x`,
      createRecoveryToken(account, 'outro-segredo'),
      session,
      'lixo',
    ])
      expect((await reset(token)).statusCode).toBe(400);
    expect(() => verifyJwt(valid, SECRET)).toThrow();
    expect(await verifyPassword('senha-antiga', account.passwordHash)).toBe(true);
  });

  it('informa indisponibilidade sem provedor configurado', async () => {
    const app = buildApp({ jwtSecret: SECRET });
    apps.add(app);
    for (const url of ['/auth/forgot-password', '/auth/reset-password'])
      expect((await app.inject({ method: 'POST', url, payload: {} })).statusCode).toBe(503);
  });
});
