import { describe, expect, it } from 'vitest';
import { describeChange, formatDateTime } from './describeChange.js';

// O formatador de moeda usa espaço não separável.
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

describe('texto das alterações no histórico', () => {
  it('mostra valor anterior e novo em uma edição', () => {
    expect(plain(describeChange('UPDATED', { field: 'priceInCents', from: 4000, to: 5500 }))).toBe(
      'Preço: R$ 40,00 → R$ 55,00',
    );
    expect(describeChange('UPDATED', { field: 'email', from: null, to: 'a@b.test' })).toBe(
      'E-mail: vazio → a@b.test',
    );
    expect(describeChange('UPDATED', { field: 'active', from: true, to: false })).toBe(
      'Situação: ativo → inativo',
    );
  });

  it('mostra somente o valor inicial em uma criação', () => {
    expect(describeChange('CREATED', { field: 'durationMinutes', from: null, to: 45 })).toBe(
      'Duração: 45 min',
    );
  });

  it('descreve vínculos como itens adicionados ou removidos', () => {
    expect(describeChange('UPDATED', { field: 'service', from: null, to: 'Corte' })).toBe(
      'Serviço adicionado: Corte',
    );
    expect(
      describeChange('UPDATED', { field: 'workSchedule', from: 'segunda-feira', to: null }),
    ).toBe('Expediente removido: segunda-feira');
  });

  it('usa o horário de São Paulo', () => {
    expect(formatDateTime('2026-12-24T01:30:00.000Z')).toBe('23/12/2026 22:30');
  });
});
