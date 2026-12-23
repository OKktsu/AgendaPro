import { z } from 'zod';

/** Valores publicados no repositório: conhecidos por qualquer pessoa, nunca aceitáveis em produção. */
const PUBLIC_JWT_SECRETS = [
  'agendapro-dev-secret-change-in-production',
  'agendapro-secret-key-change-in-production',
];

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

const environmentSchema = z.object({
  NODE_ENV: optionalText,
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_MODE: z.enum(['shared', 'dedicated']).default('shared'),
  ACCOUNTS_DATABASE_URL: optionalText,
  TENANT_DATABASE_URLS: optionalText,
  JWT_SECRET: optionalText,
  CORS_ORIGIN: optionalText,
  REMINDERS_IN_API: z.enum(['true', 'false']).default('false'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
});

function parseOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function readServerConfig(env: Record<string, string | undefined> = process.env) {
  const environment = environmentSchema.parse(env);
  const isProduction = environment.NODE_ENV === 'production';

  if (
    environment.DATABASE_MODE === 'dedicated' &&
    (!environment.ACCOUNTS_DATABASE_URL ||
      !environment.TENANT_DATABASE_URLS ||
      !environment.JWT_SECRET)
  ) {
    throw new Error('Modo dedicado exige Accounts, mapa de bases e JWT_SECRET explícitos.');
  }

  if (
    isProduction &&
    (!environment.JWT_SECRET ||
      environment.JWT_SECRET.length < 32 ||
      PUBLIC_JWT_SECRETS.includes(environment.JWT_SECRET))
  ) {
    // Não incluir o valor recebido na mensagem: ela costuma parar em logs.
    throw new Error(
      'Em produção, JWT_SECRET deve ser exclusivo e ter ao menos 32 caracteres (ex.: openssl rand -hex 32).',
    );
  }

  const origins = parseOrigins(environment.CORS_ORIGIN);
  for (const origin of origins) {
    if (!/^https?:\/\/[^/\s*]+$/.test(origin)) {
      throw new Error(
        'CORS_ORIGIN deve listar origens completas separadas por vírgula (ex.: https://app.exemplo.com).',
      );
    }
  }

  return {
    port: environment.PORT,
    host: environment.HOST,
    databaseMode: environment.DATABASE_MODE,
    accountsDatabaseUrl: environment.ACCOUNTS_DATABASE_URL,
    tenantDatabaseUrls: environment.TENANT_DATABASE_URLS,
    jwtSecret: environment.JWT_SECRET,
    // Sem lista explícita: desenvolvimento aceita qualquer origem; produção, só a mesma origem.
    corsOrigin: origins.length ? origins : !isProduction,
    trustProxy: environment.TRUST_PROXY,
    // Endereço do site usado nos links enviados por e-mail; nunca vem da requisição.
    siteUrl: origins[0] ?? (isProduction ? undefined : 'http://localhost:5173'),
    // Hospedagem sem worker nem Redis: a própria API envia os lembretes vencidos.
    remindersInApi: environment.REMINDERS_IN_API === 'true',
  };
}
