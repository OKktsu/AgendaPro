import { z } from 'zod';

export type EmailMessage = {
  /** Mesmo valor em toda tentativa: permite ao provedor descartar repetições. */
  id: string;
  fromName: string;
  to: { email: string; name?: string };
  subject: string;
  text: string;
  html: string;
};
export type EmailSender = (message: EmailMessage) => Promise<void>;

/** `code` vai para log e banco: somente código técnico, nunca destinatário ou resposta completa. */
export class EmailDeliveryError extends Error {
  constructor(readonly code: string) {
    super(`Falha no envio do e-mail: ${code}`);
    this.name = 'EmailDeliveryError';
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

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

export const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Sem as duas variáveis não há envio; somente uma delas é erro de configuração. */
export function createEmailSender(
  env: Record<string, string | undefined> = process.env,
  request: typeof fetch = fetch,
): EmailSender | undefined {
  const { BREVO_API_KEY: apiKey, EMAIL_FROM: from } = emailEnvironmentSchema.parse(env);
  if (!apiKey && !from) return undefined;
  if (!apiKey || !from || !z.string().email().safeParse(from).success)
    throw new Error('Envio de e-mail exige BREVO_API_KEY e um endereço válido em EMAIL_FROM.');

  return async (message) => {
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
          sender: { email: from, name: oneLine(message.fromName) },
          to: [message.to],
          subject: message.subject,
          textContent: message.text,
          htmlContent: message.html,
          headers: { IdempotencyKey: message.id },
        }),
      });
    } catch {
      throw new EmailDeliveryError('sem resposta do provedor');
    }
    if (response.ok) return;
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code.slice(0, 60) : 'desconhecido';
    // A chave só se repete para a mesma mensagem: o provedor já a aceitou antes.
    if (code === 'duplicate_request' || code === 'Request already processed') return;
    throw new EmailDeliveryError(`HTTP ${response.status} ${code}`);
  };
}
