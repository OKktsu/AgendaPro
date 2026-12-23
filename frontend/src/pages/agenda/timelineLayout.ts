import type { Appointment } from '../../types/api.js';
import { formatTime, getDurationMinutes } from '../../utils/formatters.js';

const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 19;
const DAY_MINUTES = 24 * 60;
/** Reservas mais curtas que isto ainda ocupam esta altura, para caber o texto. */
export const MIN_BLOCK_MINUTES = 15;

export interface TimelineBlock {
  appointment: Appointment;
  startMinute: number;
  /** Duração desenhada, limitada ao fim do dia. */
  minutes: number;
  lane: number;
  laneCount: number;
}

/** Minutos desde a meia-noite no fuso da agenda. */
export function getMinuteOfDay(iso: string): number {
  const [hours, minutes] = formatTime(iso).split(':').map(Number);
  return (hours % 24) * 60 + minutes;
}

/**
 * Posiciona as reservas de uma coluna. As que se sobrepõem (uma cancelada e a que
 * entrou no lugar, por exemplo) dividem a largura em faixas.
 */
export function layoutBlocks(appointments: Appointment[]): TimelineBlock[] {
  const blocks = appointments
    .map((appointment) => {
      const startMinute = getMinuteOfDay(appointment.startsAt);
      const duration = getDurationMinutes(appointment.startsAt, appointment.endsAt);
      const minutes = Math.min(Math.max(duration, MIN_BLOCK_MINUTES), DAY_MINUTES - startMinute);
      return { appointment, startMinute, minutes, lane: 0, laneCount: 1 };
    })
    .sort((a, b) => a.startMinute - b.startMinute);

  let group: TimelineBlock[] = [];
  let laneEnds: number[] = [];
  const closeGroup = () => {
    for (const block of group) block.laneCount = laneEnds.length;
    group = [];
    laneEnds = [];
  };

  for (const block of blocks) {
    if (laneEnds.every((end) => end <= block.startMinute)) closeGroup();
    const freeLane = laneEnds.findIndex((end) => end <= block.startMinute);
    block.lane = freeLane === -1 ? laneEnds.length : freeLane;
    laneEnds[block.lane] = block.startMinute + block.minutes;
    group.push(block);
  }
  closeGroup();
  return blocks;
}

/** Horas mostradas na grade: o horário comercial, ampliado até caber todas as reservas. */
export function getHourRange(blocks: TimelineBlock[]): { startHour: number; endHour: number } {
  let startHour = DEFAULT_START_HOUR;
  let endHour = DEFAULT_END_HOUR;
  for (const { startMinute, minutes } of blocks) {
    startHour = Math.min(startHour, Math.floor(startMinute / 60));
    endHour = Math.max(endHour, Math.ceil((startMinute + minutes) / 60));
  }
  return { startHour, endHour };
}

/** Ex: 45 -> "45 min", 60 -> "1h", 510 -> "8h30". */
export function formatWorkload(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours}h` : `${hours}h${String(rest).padStart(2, '0')}`;
}
