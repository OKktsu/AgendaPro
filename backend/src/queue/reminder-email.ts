import { createEmailSender, escapeHtml, oneLine } from '../email/email.js';

export type ReminderMessage = {
  /** Mesmo valor em toda tentativa: permite ao provedor descartar repetições. */
  id: string;
  customerName: string;
  customerEmail: string;
  organizationName: string;
  serviceName: string;
  professionalName: string;
  startsAt: Date;
};
export type ReminderSender = (message: ReminderMessage) => Promise<void>;

export function composeReminder(message: ReminderMessage) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...options }).format(
      message.startsAt,
    );
  const shortDate = format({ day: '2-digit', month: '2-digit' });
  const longDate = format({ weekday: 'long', day: 'numeric', month: 'long' });
  const time = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const customer = oneLine(message.customerName);
  const organization = oneLine(message.organizationName);
  const service = oneLine(message.serviceName);
  const professional = oneLine(message.professionalName);
  const lines = [
    `Olá, ${customer}!`,
    `Lembrete do seu horário em ${organization}:`,
    `${service} com ${professional}, ${longDate}, às ${time}.`,
    `Precisa remarcar ou cancelar? Fale diretamente com ${organization}. Este e-mail é automático.`,
  ];
  return {
    subject: `Lembrete: ${service} em ${shortDate} às ${time}`,
    text: lines.join('\n\n'),
    html: `<html><body>${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</body></html>`,
  };
}

/** Indefinido quando o provedor de e-mail não está configurado. */
export function createReminderSender(
  env: Record<string, string | undefined> = process.env,
  request: typeof fetch = fetch,
): ReminderSender | undefined {
  const sendEmail = createEmailSender(env, request);
  return (
    sendEmail &&
    ((message) =>
      sendEmail({
        id: message.id,
        fromName: message.organizationName,
        to: { email: message.customerEmail, name: oneLine(message.customerName) },
        ...composeReminder(message),
      }))
  );
}
