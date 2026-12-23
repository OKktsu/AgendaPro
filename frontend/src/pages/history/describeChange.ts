import type { AuditLogEntry, AuditValue } from '../../types/api.js';
import { formatCurrency } from '../../utils/formatters.js';

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome',
  phone: 'Telefone',
  email: 'E-mail',
  durationMinutes: 'Duração',
  priceInCents: 'Preço',
  active: 'Situação',
  customer: 'Cliente',
  professional: 'Profissional',
  service: 'Serviço',
  startsAt: 'Horário',
  status: 'Situação',
  workSchedule: 'Expediente',
};

/** Data e hora de São Paulo. Ex: "23/12/2026 10:00" */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date(iso))
    .replace(', ', ' ');
}

function formatValue(field: string, value: AuditValue): string {
  if (value === null || value === '') return 'vazio';
  if (field === 'priceInCents') return formatCurrency(Number(value));
  if (field === 'durationMinutes') return `${value} min`;
  if (field === 'active') return value ? 'ativo' : 'inativo';
  if (field === 'startsAt') return formatDateTime(String(value));
  if (field === 'status') return value === 'CANCELLED' ? 'cancelado' : 'agendado';
  return String(value);
}

export function describeChange(
  action: AuditLogEntry['action'],
  change: AuditLogEntry['changes'][number],
): string {
  const { field, from, to } = change;
  const label = FIELD_LABELS[field] ?? field;
  if (action === 'CREATED') return `${label}: ${formatValue(field, to)}`;
  // Vínculos e expedientes são itens de uma lista: entram ou saem, não mudam de valor.
  if (field === 'service' || field === 'workSchedule') {
    return from === null
      ? `${label} adicionado: ${formatValue(field, to)}`
      : `${label} removido: ${formatValue(field, from)}`;
  }
  return `${label}: ${formatValue(field, from)} → ${formatValue(field, to)}`;
}
