import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { composeReminder, createReminderSender, type ReminderMessage } from './reminder-email.js';

const message: ReminderMessage = {
  id: randomUUID(),
  customerName: 'Ana <b>Silva</b>',
  customerEmail: 'ana@example.test',
  organizationName: 'Barbearia\nCentral',
  serviceName: 'Corte & Barba',
  professionalName: 'João',
  startsAt: new Date('2026-12-25T01:30:00Z'),
};
const env = { BREVO_API_KEY: 'chave-secreta', EMAIL_FROM: 'agenda@example.test' };
const reply = (status: number, body: unknown = {}) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

describe('mensagem do lembrete', () => {
  it('mostra data e hora de São Paulo, não UTC', () => {
    const { subject, text } = composeReminder(message);
    expect(subject).toBe('Lembrete: Corte & Barba em 24/12 às 22:30');
    expect(text).toContain('quinta-feira, 24 de dezembro, às 22:30');
  });
  it('escapa no HTML os textos cadastrados pela empresa', () => {
    const { html } = composeReminder(message);
    expect(html).toContain('Ana &lt;b&gt;Silva&lt;/b&gt;');
    expect(html).toContain('Corte &amp; Barba');
    expect(html).not.toContain('<b>');
  });
});

describe('envio pela Brevo', () => {
  it('fica desligado sem configuração e recusa configuração pela metade sem expor a chave', () => {
    expect(createReminderSender({})).toBeUndefined();
    expect(createReminderSender({ BREVO_API_KEY: '', EMAIL_FROM: ' ' })).toBeUndefined();
    for (const partial of [
      { BREVO_API_KEY: env.BREVO_API_KEY },
      { EMAIL_FROM: env.EMAIL_FROM },
      { ...env, EMAIL_FROM: 'sem-arroba' },
    ]) {
      expect(() => createReminderSender(partial)).toThrow('EMAIL_FROM');
      expect(() => createReminderSender(partial)).not.toThrow('chave-secreta');
    }
  });
  it('envia ao cliente com a empresa como remetente e chave de idempotência estável', async () => {
    const request = reply(201, { messageId: 'x' });
    await createReminderSender(env, request)!(message);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init?.headers).toMatchObject({
      'api-key': 'chave-secreta',
      idempotencyKey: message.id,
    });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      sender: { email: 'agenda@example.test', name: 'Barbearia Central' },
      to: [{ email: 'ana@example.test' }],
      headers: { IdempotencyKey: message.id },
    });
  });
  it('trata pedido repetido já aceito como enviado', async () => {
    await expect(
      createReminderSender(env, reply(400, { code: 'duplicate_request' }))!(message),
    ).resolves.toBeUndefined();
  });
  it('erro expõe somente o código técnico, nunca o destinatário', async () => {
    const send = createReminderSender(
      env,
      reply(401, { code: 'unauthorized', message: 'ana@example.test' }),
    )!;
    await expect(send(message)).rejects.toMatchObject({ code: 'HTTP 401 unauthorized' });
    await expect(send(message)).rejects.not.toThrow('ana@example.test');
  });
  it('queda de rede vira falha de entrega', async () => {
    const send = createReminderSender(env, vi.fn().mockRejectedValue(new TypeError('fetch')))!;
    await expect(send(message)).rejects.toMatchObject({ code: 'sem resposta do provedor' });
  });
});
