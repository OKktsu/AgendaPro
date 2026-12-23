import React, { useEffect, useMemo, useState } from 'react';
import { PlusIcon } from '../../components/common/Icons.js';
import type { Appointment, Customer, Service } from '../../types/api.js';
import {
  formatCurrency,
  formatTime,
  formatTimeRange,
  getAppointmentDateString,
} from '../../utils/formatters.js';
import { getInitials } from '../../utils/tone.js';
import { getHourRange, getMinuteOfDay, layoutBlocks } from './timelineLayout.js';

export interface TimelineColumn {
  id: string;
  name: string;
  tone: string;
  canBook: boolean;
}

interface DayTimelineProps {
  date: string;
  columns: TimelineColumn[];
  appointments: Appointment[];
  customers: Map<string, Customer>;
  services: Map<string, Service>;
  selectedId?: string;
  onSelect: (appointmentId: string) => void;
  onBook: (professionalId: string) => void;
}

/** Posição vertical, em horas a partir do início da grade. */
const hoursToHeight = (hours: number) => `calc(var(--hour-height) * ${hours})`;

export const DayTimeline: React.FC<DayTimelineProps> = ({
  date,
  columns,
  appointments,
  customers,
  services,
  selectedId,
  onSelect,
  onBook,
}) => {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const blocksByColumn = useMemo(
    () =>
      new Map(
        columns.map((column) => [
          column.id,
          layoutBlocks(appointments.filter((a) => a.professionalId === column.id)),
        ]),
      ),
    [appointments, columns],
  );
  const { startHour, endHour } = getHourRange([...blocksByColumn.values()].flat());
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);

  const nowOffset = getMinuteOfDay(now) / 60 - startHour;
  const showNow =
    getAppointmentDateString(now) === date && nowOffset >= 0 && nowOffset <= endHour - startHour;

  return (
    <div className="timeline">
      <div
        className="timeline-grid"
        style={{ '--columns': columns.length, '--hours': hours.length } as React.CSSProperties}
      >
        <div className="timeline-corner" />
        {columns.map((column) => (
          <div key={column.id} className={`timeline-head ${column.tone}`}>
            <span className="avatar">{getInitials(column.name)}</span>
            <span className="timeline-head-name" title={column.name}>
              {column.name}
            </span>
            {column.canBook && (
              <button
                type="button"
                className="timeline-add-btn"
                onClick={() => onBook(column.id)}
                title={`Novo agendamento com ${column.name}`}
                aria-label={`Novo agendamento com ${column.name}`}
              >
                <PlusIcon size={16} />
              </button>
            )}
          </div>
        ))}

        <div className="timeline-hours" aria-hidden="true">
          {hours.map((hour) => (
            <span key={hour}>{String(hour).padStart(2, '0')}:00</span>
          ))}
          {showNow && (
            <strong className="timeline-now-time" style={{ top: hoursToHeight(nowOffset) }}>
              {formatTime(now)}
            </strong>
          )}
        </div>

        {/* Coluna explícita: a linha do horário atual ocupa a mesma linha da grade. */}
        {columns.map((column, index) => (
          <div
            key={column.id}
            className={`timeline-column ${column.tone}`}
            style={{ gridColumn: index + 2 }}
          >
            {blocksByColumn.get(column.id)?.map((block) => {
              const { appointment } = block;
              const isCancelled = appointment.status === 'CANCELLED';
              const service = services.get(appointment.serviceId)?.name || 'Serviço';
              const customer = customers.get(appointment.customerId)?.name || 'Cliente';
              const time = formatTimeRange(appointment.startsAt, appointment.endsAt);
              const size = block.minutes < 30 ? 'xs' : block.minutes < 45 ? 'sm' : 'md';

              return (
                <button
                  key={appointment.id}
                  type="button"
                  className={`tl-event tl-event-${size} ${isCancelled ? 'tl-event-cancelled' : ''}`}
                  style={{
                    top: hoursToHeight(block.startMinute / 60 - startHour),
                    height: `calc(${hoursToHeight(block.minutes / 60)} - 3px)`,
                    left: `calc(${(block.lane / block.laneCount) * 100}% + 4px)`,
                    width: `calc(${100 / block.laneCount}% - 8px)`,
                  }}
                  onClick={() => onSelect(appointment.id)}
                  aria-pressed={selectedId === appointment.id}
                  aria-label={`${time}, ${service}, ${customer}, com ${column.name}${isCancelled ? ', cancelado' : ''}`}
                  title={`${time} · ${service} · ${customer}`}
                >
                  <span className="tl-event-customer">{customer}</span>
                  <span className="tl-event-service">{service}</span>
                  <span className="tl-event-meta tabular-nums">
                    <span>{formatTime(appointment.startsAt)}</span>
                    <span>
                      {isCancelled ? 'Cancelado' : formatCurrency(appointment.priceInCents)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
        {showNow && (
          <div className="timeline-now" aria-hidden="true">
            <span style={{ top: hoursToHeight(nowOffset) }} />
          </div>
        )}
      </div>
    </div>
  );
};
