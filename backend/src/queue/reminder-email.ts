import { z } from 'zod';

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

/** `code` vai para log e banco: somente código técnico, nunca destinatário ou resposta completa. */
export class ReminderDeliveryError extends Error {
  constructor(readonly code: string) {
    super(`Falha no envio do lembrete: ${code}`);
    this.name = 'ReminderDeliveryError';
  }
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const SEND_TIMEOUT_MS = 10_000;

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);
const emailEnvironmentSchema = z.object({ BREVO_API_KEY: optionalText, EMAIL_FROM: optionalText });

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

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

/** Sem as duas variáveis não há envio; somente uma delas é erro de configuração. */
export function createReminderSender(
  env: Record<string, string | undefined> = process.env,
  request: typeof fetch = fetch,
): ReminderSender | undefined {
  const { BREVO_API_KEY: apiKey, EMAIL_FROM: from } = emailEnvironmentSchema.parse(env);
  if (!apiKey && !from) return undefined;
  if (!apiKey || !from || !z.string().email().safeParse(from).success)
    throw new Error('Envio de e-mail exige BREVO_API_KEY e um endereço válido em EMAIL_FROM.');

  return async (message) => {
    const content = composeReminder(message);
    let response: Response;
    try {
      response = await request(BREVO_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        headers: {
          'api-key': apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
          idempotencyKey: message.id,
        },
        body: JSON.stringify({
          sender: { email: from, name: oneLine(message.organizationName) },
          to: [{ email: message.customerEmail, name: oneLine(message.customerName) }],
          subject: content.subject,
          textContent: content.text,
          htmlContent: content.html,
          headers: { IdempotencyKey: message.id },
        }),
      });
    } catch {
      throw new ReminderDeliveryError('sem resposta do provedor');
    }
    if (response.ok) return;
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code.slice(0, 60) : 'desconhecido';
    // A chave só se repete para o mesmo lembrete: o provedor já aceitou esta mensagem antes.
    if (code === 'duplicate_request' || code === 'Request already processed') return;
    throw new ReminderDeliveryError(`HTTP ${response.status} ${code}`);
  };
}
