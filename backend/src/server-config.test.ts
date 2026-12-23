import { describe, expect, it } from 'vitest';

import { readServerConfig } from './server-config.js';

const strongSecret = 'a'.repeat(64);

describe('readServerConfig', () => {
  it('mantém os padrões de desenvolvimento sem exigir configuração', () => {
    expect(readServerConfig({})).toMatchObject({
      port: 3000,
      databaseMode: 'shared',
      corsOrigin: true,
      trustProxy: 0,
    });
  });

  it.each([
    undefined,
    '',
    'curto',
    'agendapro-dev-secret-change-in-production',
    'agendapro-secret-key-change-in-production',
  ])('recusa iniciar em produção com JWT_SECRET inseguro (%s)', (JWT_SECRET) => {
    expect(() => readServerConfig({ NODE_ENV: 'production', JWT_SECRET })).toThrow('JWT_SECRET');
  });

  it('não expõe o segredo recusado na mensagem de erro', () => {
    try {
      readServerConfig({ NODE_ENV: 'production', JWT_SECRET: 'segredo-fraco' });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain('segredo-fraco');
    }
  });

  it('em produção sem CORS_ORIGIN não libera outras origens', () => {
    const config = readServerConfig({ NODE_ENV: 'production', JWT_SECRET: strongSecret });
    expect(config.corsOrigin).toBe(false);
  });

  it('aceita várias origens e ignora barra final', () => {
    const config = readServerConfig({
      NODE_ENV: 'production',
      JWT_SECRET: strongSecret,
      CORS_ORIGIN: 'https://app.exemplo.com/, https://www.exemplo.com',
    });
    expect(config.corsOrigin).toEqual(['https://app.exemplo.com', 'https://www.exemplo.com']);
  });

  it.each(['*', 'app.exemplo.com', 'https://app.exemplo.com/caminho'])(
    'recusa origem inválida (%s)',
    (CORS_ORIGIN) => {
      expect(() => readServerConfig({ CORS_ORIGIN })).toThrow('CORS_ORIGIN');
    },
  );

  it('modo dedicado continua exigindo bases e segredo explícitos', () => {
    expect(() => readServerConfig({ DATABASE_MODE: 'dedicated' })).toThrow('Modo dedicado');
  });

  it('só envia lembretes pela API quando pedido', () => {
    expect(readServerConfig({}).remindersInApi).toBe(false);
    expect(readServerConfig({ REMINDERS_IN_API: 'true' }).remindersInApi).toBe(true);
  });
});
