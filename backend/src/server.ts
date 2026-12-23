import 'dotenv/config';
import { buildApp } from './app.js';
import { createAccountsRuntime } from './accounts/runtime.js';
import { findSharedOrganization } from './auth/shared-organization.js';
import { readServerConfig } from './server-config.js';

const config = readServerConfig();
const runtime =
  config.databaseMode === 'dedicated'
    ? createAccountsRuntime(config.accountsDatabaseUrl!, config.tenantDatabaseUrls!)
    : undefined;
const app = buildApp({
  getCurrentOrganization: findSharedOrganization,
  ...runtime?.dependencies,
  jwtSecret: config.jwtSecret,
  corsOrigin: config.corsOrigin,
  trustProxy: config.trustProxy,
});
if (runtime) app.addHook('onClose', () => runtime.close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
  });
}

try {
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
