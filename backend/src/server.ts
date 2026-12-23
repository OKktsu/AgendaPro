import 'dotenv/config';
import { buildApp } from './app.js';
import { createAccountsRuntime } from './accounts/runtime.js';
import { createPasswordRecovery } from './auth/password-recovery.js';
import { findSharedOrganization } from './auth/shared-organization.js';
import { prisma } from './database/prisma.js';
import { createEmailSender } from './email/email.js';
import { startDispatcherPolling } from './queue/dispatcher-polling.js';
import { createReminderDatabases } from './queue/reminder-databases.js';
import { createReminderSender } from './queue/reminder-email.js';
import { deliverDueReminders } from './queue/reminders.js';
import { readServerConfig } from './server-config.js';

const REMINDER_INTERVAL_MS = 60_000;
const config = readServerConfig();
const sendReminder = config.remindersInApi ? createReminderSender() : undefined;
const runtime =
  config.databaseMode === 'dedicated'
    ? createAccountsRuntime(config.accountsDatabaseUrl!, config.tenantDatabaseUrls!)
    : undefined;
const sendEmail = createEmailSender();
const passwordRecovery =
  sendEmail && config.siteUrl
    ? createPasswordRecovery(runtime?.identityTable ?? prisma.user, sendEmail, config.siteUrl)
    : undefined;
const app = buildApp({
  getCurrentOrganization: findSharedOrganization,
  ...runtime?.dependencies,
  jwtSecret: config.jwtSecret,
  corsOrigin: config.corsOrigin,
  trustProxy: config.trustProxy,
  passwordRecovery,
});
if (!passwordRecovery)
  app.log.warn(
    'Recuperação de senha desligada: configure BREVO_API_KEY, EMAIL_FROM e CORS_ORIGIN.',
  );
if (runtime) app.addHook('onClose', () => runtime.close());
if (sendReminder) {
  const databases = createReminderDatabases(process.env, prisma);
  const log = (message: string) => app.log.info(message);
  const polling = startDispatcherPolling(
    (shouldStop) => deliverDueReminders(databases, sendReminder, log, shouldStop),
    REMINDER_INTERVAL_MS,
    () => app.log.error('Lembretes: consulta ao banco falhou; nova tentativa no próximo ciclo.'),
  );
  app.addHook('onClose', async () => {
    await polling.close();
    await databases.close();
  });
} else if (config.remindersInApi) {
  app.log.warn('Lembretes desligados: configure BREVO_API_KEY e EMAIL_FROM.');
}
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
