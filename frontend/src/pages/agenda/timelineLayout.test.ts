import { describe, expect, it } from 'vitest';
import type { Appointment } from '../../types/api.js';
import { formatWorkload, getHourRange, getMinuteOfDay, layoutBlocks } from './timelineLayout.js';

function appointment(id: string, start: string, end: string, endDay = '24'): Appointment {
  return {
    id,
    organizationId: 'org',
    customerId: 'c',
    professionalId: 'p',
    serviceId: 's',
    startsAt: new Date(`2026-12-24T${start}:00-03:00`).toISOString(),
    endsAt: new Date(`2026-12-${endDay}T${end}:00-03:00`).toISOString(),
    status: 'SCHEDULED',
    priceInCents: 5000,
    createdAt: '',
    updatedAt: '',
  };
}

const lanes = (list: Appointment[]) =>
  layoutBlocks(list).map((b) => [b.appointment.id, b.lane, b.laneCount]);

describe('grade diária', () => {
  it('usa o fuso da agenda para posicionar a reserva', () => {
    expect(getMinuteOfDay('2026-12-24T12:30:00.000Z')).toBe(9 * 60 + 30);
    expect(getMinuteOfDay('2026-12-24T03:00:00.000Z')).toBe(0);
  });

  it('mantém largura cheia quando uma reserva começa no fim da outra', () => {
    expect(lanes([appointment('b', '10:00', '11:00'), appointment('a', '09:00', '10:00')])).toEqual(
      [
        ['a', 0, 1],
        ['b', 0, 1],
      ],
    );
  });

  it('divide a largura somente entre as reservas sobrepostas', () => {
    expect(
      lanes([
        appointment('a', '09:00', '10:00'),
        appointment('b', '09:30', '11:00'),
        appointment('c', '10:00', '10:30'),
        appointment('d', '14:00', '15:00'),
      ]),
    ).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 2],
      ['d', 0, 1],
    ]);
  });

  it('dá altura mínima às reservas curtas e corta as que passam da meia-noite', () => {
    const [short, late] = layoutBlocks([
      appointment('short', '09:00', '09:05'),
      appointment('late', '23:30', '00:30', '25'),
    ]);
    expect(short.minutes).toBe(15);
    expect(late.minutes).toBe(30);
  });

  it('amplia o horário comercial até caber as reservas', () => {
    expect(getHourRange([])).toEqual({ startHour: 8, endHour: 19 });
    expect(
      getHourRange(
        layoutBlocks([appointment('a', '06:30', '07:00'), appointment('b', '21:00', '22:15')]),
      ),
    ).toEqual({ startHour: 6, endHour: 23 });
  });

  it('resume a carga em horas', () => {
    expect([0, 45, 60, 510].map(formatWorkload)).toEqual(['0 min', '45 min', '1h', '8h30']);
  });
});
