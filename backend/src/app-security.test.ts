import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from './app.js';
import { InvalidCredentialsError } from './auth/login.js';

const apps = new Set<ReturnType<typeof buildApp>>();
function create(dependencies: Parameters<typeof buildApp>[0]) {
  const app = buildApp({ jwtSecret: 'test-secret', ...dependencies });
  apps.add(app);
  return app;
}
afterEach(async () => {
  await Promise.all([...apps].map((app) => app.close()));
  apps.clear();
});

const login = (app: ReturnType<typeof buildApp>, forwardedFor?: string) =>
  app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: 'dono@empresa.test', password: 'qualquer-senha' },
    headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {},
  });
const rejectLogin = async () => {
  throw new InvalidCredentialsError();
};

describe('limite de tentativas de autenticação', () => {
  it('bloqueia com 429 após o limite, sem afetar as demais rotas', async () => {
    const app = create({ loginUser: rejectLogin, authRateLimit: 2 });

    expect((await login(app)).statusCode).toBe(401);
    expect((await login(app)).statusCode).toBe(401);
    const blocked = await login(app);

    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().message).toContain('Muitas tentativas');
    expect((await app.inject('/health')).statusCode).toBe(200);
  });

  it('ignora X-Forwarded-For quando não há proxy confiável', async () => {
    const app = create({ loginUser: rejectLogin, authRateLimit: 1 });
    expect((await login(app, '203.0.113.1')).statusCode).toBe(401);
    expect((await login(app, '203.0.113.2')).statusCode).toBe(429);
  });

  it('com um proxy confiável separa clientes e não aceita IP forjado', async () => {
    const app = create({ loginUser: rejectLogin, authRateLimit: 1, trustProxy: 1 });
    expect((await login(app, '203.0.113.1')).statusCode).toBe(401);
    expect((await login(app, '203.0.113.2')).statusCode).toBe(401);
    // O proxy acrescenta o IP real no fim; o começo é controlado por quem chama.
    expect((await login(app, '198.51.100.9, 203.0.113.1')).statusCode).toBe(429);
  });
});

describe('respostas de erro e CORS', () => {
  it('não revela detalhes de falhas internas', async () => {
    const app = create({
      loginUser: async () => {
        throw new Error('connect postgresql://usuario:senha@banco-interno');
      },
    });
    const response = await login(app);

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('banco-interno');
    expect(response.json().message).toBe('Erro interno. Tente novamente em instantes.');
  });

  it('libera somente as origens configuradas', async () => {
    const app = create({ corsOrigin: ['https://app.exemplo.com'] });
    const allowed = await app.inject({
      url: '/health',
      headers: { origin: 'https://app.exemplo.com' },
    });
    const denied = await app.inject({ url: '/health', headers: { origin: 'https://outro.test' } });

    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.exemplo.com');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});
