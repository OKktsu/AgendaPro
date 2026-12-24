import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appointmentsApi, customersApi, professionalsApi, servicesApi } from '../../api/index.js';
import { Alert } from '../../components/common/Alert.js';
import { Badge } from '../../components/common/Badge.js';
import { Button } from '../../components/common/Button.js';
import { EmptyState } from '../../components/common/EmptyState.js';
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PhoneIcon,
  PlusIcon,
} from '../../components/common/Icons.js';
import { LoadError } from '../../components/common/LoadError.js';
import { useAuth } from '../../context/useAuth.js';
import type { Appointment, Customer, ProfessionalWithServices, Service } from '../../types/api.js';
import {
  addDays,
  addWeeks,
  formatCurrency,
  formatDateDisplay,
  formatTimeRange,
  formatWeekRangeDisplay,
  getAppointmentDateString,
  getDurationMinutes,
  getTodayDateString,
  getWeekDays,
  getWeekStart,
  isAppointmentOnDate,
} from '../../utils/formatters.js';
import { getInitials, toneByIndex } from '../../utils/tone.js';
import { CancelAppointmentModal } from './CancelAppointmentModal.js';
import { DayTimeline, type TimelineColumn } from './DayTimeline.js';
import { formatWorkload } from './timelineLayout.js';
import { NewAppointmentModal } from './NewAppointmentModal.js';

const SESSION_VIEW_MODE_KEY = 'agendapro_agenda_view_mode';
const WEEKDAY_NAMES = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

/** Reservas feitas em outro aparelho aparecem sozinhas, sem precisar recarregar a página. */
const REFRESH_INTERVAL_MS = 60_000;

interface AgendaPageProps {
  onNavigate: (tab: 'services' | 'team') => void;
}

export const AgendaPage: React.FC<AgendaPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState<'DAY' | 'WEEK'>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_VIEW_MODE_KEY);
      return saved === 'WEEK' ? 'WEEK' : 'DAY';
    } catch {
      return 'DAY';
    }
  });

  const [selectedDate, setSelectedDate] = useState(() => getTodayDateString());
  const [selectedProfessionalFilter, setSelectedProfessionalFilter] = useState<string>('ALL');

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [professionals, setProfessionals] = useState<ProfessionalWithServices[]>([]);
  const [services, setServices] = useState<Service[]>([]);

  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string | null>(null);
  const [appointmentToCancel, setAppointmentToCancel] = useState<Appointment | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingReferences, setIsLoadingReferences] = useState(true);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [bookingProfessionalId, setBookingProfessionalId] = useState<string>();

  // Alerts
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const today = getTodayDateString();
  const weekStart = getWeekStart(selectedDate);
  const latestLoad = useRef(0);
  const loadedWeek = useRef<string | null>(null);
  const hasReferences = useRef(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const refresh = useCallback(() => setReloadCount((count) => count + 1), []);

  // Pausa enquanto um formulário está aberto, para não mexer nas opções durante o preenchimento.
  const isBusy = isModalOpen || appointmentToCancel !== null;
  useEffect(() => {
    if (isBusy) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = window.setInterval(refreshIfVisible, REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [isBusy, refresh]);

  // Clientes, equipe e serviços. Falhas ao atualizar em segundo plano mantêm o que já está na tela.
  useEffect(() => {
    let active = true;
    async function loadReferences() {
      try {
        const [custsData, profsData, svcsData] = await Promise.all([
          customersApi.list(),
          professionalsApi.list(),
          servicesApi.list(),
        ]);
        if (!active) return;
        hasReferences.current = true;
        setCustomers(custsData);
        setProfessionals(profsData);
        setServices(svcsData);
      } catch (err: unknown) {
        if (!active || hasReferences.current) return;
        const error = err as { message?: string };
        setLoadError(error.message || 'Falha ao carregar dados da agenda.');
      } finally {
        if (active) setIsLoadingReferences(false);
      }
    }
    loadReferences();
    return () => {
      active = false;
    };
  }, [reloadCount]);

  // Reservas: somente a semana visível, em vez de todo o histórico da empresa.
  useEffect(() => {
    async function loadWeek() {
      const loadId = ++latestLoad.current;
      setIsLoading(loadedWeek.current !== weekStart);
      try {
        const data = await appointmentsApi.list({
          startDate: weekStart,
          endDate: addDays(weekStart, 6),
        });
        if (loadId !== latestLoad.current) return;
        loadedWeek.current = weekStart;
        setAppointments(data);
        if (hasReferences.current) setLoadError(null);
      } catch (err: unknown) {
        if (loadId !== latestLoad.current || loadedWeek.current === weekStart) return;
        const error = err as { message?: string };
        loadedWeek.current = null;
        setAppointments([]);
        setLoadError(error.message || 'Falha ao carregar reservas da semana.');
      } finally {
        if (loadId === latestLoad.current) setIsLoading(false);
      }
    }
    loadWeek();
  }, [weekStart, reloadCount]);

  const retryLoad = () => {
    setLoadError(null);
    setIsLoadingReferences(!hasReferences.current);
    refresh();
  };

  const handleViewModeChange = (mode: 'DAY' | 'WEEK') => {
    setViewMode(mode);
    try {
      sessionStorage.setItem(SESSION_VIEW_MODE_KEY, mode);
    } catch {
      // Ignorar caso sessionStorage não esteja disponível
    }
  };

  // Mapas para lookup rápido de entidades
  const customerMap = useMemo(() => {
    return new Map(customers.map((c) => [c.id, c]));
  }, [customers]);

  const professionalMap = useMemo(() => {
    return new Map(professionals.map((p) => [p.id, p]));
  }, [professionals]);

  const serviceMap = useMemo(() => {
    return new Map(services.map((s) => [s.id, s]));
  }, [services]);

  // Cada profissional mantém a mesma cor em todas as telas.
  const toneOf = (professionalId: string) =>
    toneByIndex(professionals.findIndex((p) => p.id === professionalId));

  const openNewAppointment = (professionalId?: string) => {
    const preferred = professionalId ?? selectedProfessionalFilter;
    setBookingProfessionalId(preferred === 'ALL' ? undefined : preferred);
    setIsModalOpen(true);
  };

  // Inativos continuam visíveis em reservas antigas, mas não recebem novas.
  const bookableProfessionals = useMemo(
    () => professionals.filter((p) => p.active),
    [professionals],
  );
  const bookableServices = useMemo(() => services.filter((s) => s.active), [services]);

  // Lista dos 7 dias da semana selecionada (Segunda a Domingo)
  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);

  // Filtragem dos agendamentos do dia selecionado
  const appointmentsForSelectedDate = useMemo(() => {
    return appointments
      .filter((apt) => {
        const matchDate = isAppointmentOnDate(apt.startsAt, selectedDate);
        const matchProf =
          selectedProfessionalFilter === 'ALL' || apt.professionalId === selectedProfessionalFilter;
        return matchDate && matchProf;
      })
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }, [appointments, selectedDate, selectedProfessionalFilter]);

  // Filtragem dos agendamentos da semana selecionada
  const appointmentsForSelectedWeek = useMemo(() => {
    return appointments.filter((apt) => {
      const aptDate = getAppointmentDateString(apt.startsAt);
      const matchWeek = weekDays.includes(aptDate);
      const matchProf =
        selectedProfessionalFilter === 'ALL' || apt.professionalId === selectedProfessionalFilter;
      return matchWeek && matchProf;
    });
  }, [appointments, weekDays, selectedProfessionalFilter]);

  // Agrupamento dos agendamentos por dia da semana
  const appointmentsByDay = useMemo(() => {
    const map: Record<string, Appointment[]> = {};
    for (const day of weekDays) {
      map[day] = [];
    }
    for (const apt of appointmentsForSelectedWeek) {
      const aptDate = getAppointmentDateString(apt.startsAt);
      if (map[aptDate]) {
        map[aptDate].push(apt);
      }
    }
    for (const day of weekDays) {
      map[day].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    }
    return map;
  }, [weekDays, appointmentsForSelectedWeek]);

  // Métricas calculadas estritamente com dados reais para a visão atual
  const metrics = useMemo(() => {
    const currentList =
      viewMode === 'WEEK' ? appointmentsForSelectedWeek : appointmentsForSelectedDate;
    const active = currentList.filter((apt) => apt.status === 'SCHEDULED');
    const cancelled = currentList.filter((apt) => apt.status === 'CANCELLED');

    return {
      activeCount: active.length,
      cancelledCount: cancelled.length,
      revenueCents: active.reduce((acc, apt) => acc + apt.priceInCents, 0),
      bookedMinutes: active.reduce(
        (acc, apt) => acc + getDurationMinutes(apt.startsAt, apt.endsAt),
        0,
      ),
    };
  }, [viewMode, appointmentsForSelectedWeek, appointmentsForSelectedDate]);

  // Reserva selecionada para o painel de detalhes (Inspector)
  const selectedAppointment = useMemo(() => {
    const currentList =
      viewMode === 'WEEK' ? appointmentsForSelectedWeek : appointmentsForSelectedDate;
    // Fora da lista visível, a seleção anterior mostraria detalhes de outro dia ou profissional.
    return currentList.find((a) => a.id === selectedAppointmentId) || currentList[0] || null;
  }, [selectedAppointmentId, viewMode, appointmentsForSelectedWeek, appointmentsForSelectedDate]);

  // Colunas da grade diária: a equipe ativa e quem mais tiver reserva no dia.
  const timelineColumns = useMemo<TimelineColumn[]>(() => {
    const busyIds = new Set(appointmentsForSelectedDate.map((a) => a.professionalId));
    const known = professionals.flatMap((p, index) => {
      const isVisible =
        selectedProfessionalFilter === 'ALL'
          ? p.active || busyIds.has(p.id)
          : p.id === selectedProfessionalFilter;
      return isVisible
        ? [{ id: p.id, name: p.name, tone: toneByIndex(index), canBook: p.active }]
        : [];
    });
    const unknown = [...busyIds]
      .filter((id) => !professionals.some((p) => p.id === id))
      .map((id) => ({ id, name: 'Profissional', tone: toneByIndex(-1), canBook: false }));
    return [...known, ...unknown];
  }, [appointmentsForSelectedDate, professionals, selectedProfessionalFilter]);

  // Navegação diária
  const handlePrevDay = () => setSelectedDate((prev) => addDays(prev, -1));
  const handleNextDay = () => setSelectedDate((prev) => addDays(prev, 1));
  const handleToday = () => setSelectedDate(getTodayDateString());

  // Navegação semanal
  const handlePrevWeek = () => setSelectedDate((prev) => addWeeks(prev, -1));
  const handleNextWeek = () => setSelectedDate((prev) => addWeeks(prev, 1));
  const handleThisWeek = () => setSelectedDate(getTodayDateString());

  const handleConfirmCancel = async () => {
    if (isCancelling || !appointmentToCancel) {
      return;
    }

    setIsCancelling(true);
    setErrorMessage(null);
    try {
      const updated = await appointmentsApi.cancel(appointmentToCancel.id);
      setAppointments((prev) => prev.map((apt) => (apt.id === updated.id ? updated : apt)));
      setSuccessMessage('Reserva cancelada com sucesso!');
      setAppointmentToCancel(null);
      refresh();
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao cancelar reserva.');
      setAppointmentToCancel(null);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleAppointmentCreated = (newAppointment: Appointment) => {
    setAppointments((prev) => [...prev, newAppointment]);
    // Uma busca iniciada antes da reserva não a contém e a apagaria da lista ao responder.
    refresh();
    // Mostra a reserva criada mesmo que a data escolhida no formulário seja outra.
    setSelectedDate(getAppointmentDateString(newAppointment.startsAt));
    setSelectedProfessionalFilter((current) =>
      current === 'ALL' ? current : newAppointment.professionalId,
    );
    setSelectedAppointmentId(newAppointment.id);
    setSuccessMessage('Novo agendamento realizado com sucesso!');
  };

  // Contagens para o ribbon de profissionais conforme a visão atual
  const allFilterCount = useMemo(() => {
    if (viewMode === 'WEEK') {
      return appointments.filter((a) => weekDays.includes(getAppointmentDateString(a.startsAt)))
        .length;
    }
    return appointments.filter((a) => isAppointmentOnDate(a.startsAt, selectedDate)).length;
  }, [viewMode, appointments, weekDays, selectedDate]);

  const getProfFilterCount = (profId: string) => {
    if (viewMode === 'WEEK') {
      return appointments.filter(
        (a) =>
          a.professionalId === profId && weekDays.includes(getAppointmentDateString(a.startsAt)),
      ).length;
    }
    return appointments.filter(
      (a) => a.professionalId === profId && isAppointmentOnDate(a.startsAt, selectedDate),
    ).length;
  };

  // Painel lateral de detalhes (Inspector) reutilizado nas visões diária e semanal
  const renderInspectorPanel = () => {
    if (!selectedAppointment) return null;
    const customer = customerMap.get(selectedAppointment.customerId);
    const professional = professionalMap.get(selectedAppointment.professionalId);
    const service = serviceMap.get(selectedAppointment.serviceId);
    const isCancelled = selectedAppointment.status === 'CANCELLED';

    return (
      <div
        className={`agenda-inspector-panel ${selectedAppointmentId === selectedAppointment.id ? 'agenda-inspector-open' : ''}`}
      >
        <div className={`inspector-card ${toneOf(selectedAppointment.professionalId)}`}>
          <div className="inspector-header">
            <Badge variant={isCancelled ? 'cancelled' : 'scheduled'} dot>
              {isCancelled ? 'Cancelado' : 'Agendado'}
            </Badge>
            <button
              type="button"
              className="inspector-close-btn"
              onClick={() => setSelectedAppointmentId(null)}
              aria-label="Fechar detalhes"
            >
              <CloseIcon size={20} />
            </button>
          </div>

          {/* Serviço e Preço */}
          <div className="inspector-service-box">
            <span className="inspector-time tabular-nums">
              {formatTimeRange(selectedAppointment.startsAt, selectedAppointment.endsAt)}
            </span>
            <h3 className="inspector-service-name">{service?.name || 'Serviço'}</h3>
            <div className="inspector-meta-row tabular-nums">
              <span>
                {getDurationMinutes(selectedAppointment.startsAt, selectedAppointment.endsAt)} min
              </span>
              <span className="inspector-price">
                {formatCurrency(selectedAppointment.priceInCents)}
              </span>
            </div>
          </div>

          {/* Ficha do Cliente */}
          <div className="inspector-client-box">
            <div className="flex items-center gap-3">
              <div className="avatar avatar-lg tone-neutral">{getInitials(customer?.name)}</div>
              <div>
                <h4 className="inspector-client-name">{customer?.name || 'Cliente'}</h4>
                <span className="inspector-client-phone tabular-nums">
                  {customer?.phone || 'Sem telefone'}
                </span>
              </div>
            </div>
            {customer?.phone && (
              <a
                href={`tel:${customer.phone}`}
                className="inspector-phone-btn"
                title="Ligar para cliente"
                aria-label={`Ligar para ${customer.name}`}
              >
                <PhoneIcon size={16} />
              </a>
            )}
          </div>

          {/* Profissional Responsável */}
          <div className="inspector-prof-row">
            <span className="inspector-prof-label">Profissional</span>
            <div className="flex items-center gap-2">
              <div className="avatar avatar-sm">{getInitials(professional?.name)}</div>
              <span className="inspector-prof-name">{professional?.name || 'Profissional'}</span>
            </div>
          </div>

          {/* Ações */}
          {!isCancelled ? (
            <div className="inspector-actions">
              <Button
                type="button"
                variant="danger"
                className="w-full flex items-center justify-center gap-2"
                onClick={() => setAppointmentToCancel(selectedAppointment)}
                isLoading={isCancelling}
              >
                <CloseIcon size={18} />
                <span>Cancelar Agendamento</span>
              </Button>
            </div>
          ) : (
            <div className="inspector-cancelled-notice">Esta reserva foi cancelada.</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="agenda-layout">
      {/* Cabeçalho: período, navegação e números da visão atual */}
      <section className="agenda-hero">
        <div className="agenda-hero-top">
          <div className="view-mode-switcher" role="group" aria-label="Modo de visualização">
            <button
              type="button"
              className={`view-mode-btn ${viewMode === 'DAY' ? 'view-mode-btn-active' : ''}`}
              aria-pressed={viewMode === 'DAY'}
              onClick={() => handleViewModeChange('DAY')}
            >
              Dia
            </button>
            <button
              type="button"
              className={`view-mode-btn ${viewMode === 'WEEK' ? 'view-mode-btn-active' : ''}`}
              aria-pressed={viewMode === 'WEEK'}
              onClick={() => handleViewModeChange('WEEK')}
            >
              Semana
            </button>
          </div>
          <div className="date-navigator">
            <button
              type="button"
              className="date-nav-btn"
              onClick={viewMode === 'WEEK' ? handlePrevWeek : handlePrevDay}
              aria-label={viewMode === 'WEEK' ? 'Semana anterior' : 'Dia anterior'}
              title={viewMode === 'WEEK' ? 'Semana anterior' : 'Dia anterior'}
            >
              <ChevronLeftIcon size={20} />
            </button>
            <button
              type="button"
              className="date-today-btn"
              onClick={viewMode === 'WEEK' ? handleThisWeek : handleToday}
            >
              {viewMode === 'WEEK' ? 'Esta semana' : 'Hoje'}
            </button>
            <button
              type="button"
              className="date-nav-btn"
              onClick={viewMode === 'WEEK' ? handleNextWeek : handleNextDay}
              aria-label={viewMode === 'WEEK' ? 'Próxima semana' : 'Próximo dia'}
              title={viewMode === 'WEEK' ? 'Próxima semana' : 'Próximo dia'}
            >
              <ChevronRightIcon size={20} />
            </button>
          </div>
          <Button
            type="button"
            variant="accent"
            onClick={() => openNewAppointment()}
            className="agenda-new-btn"
          >
            <PlusIcon size={18} />
            <span>Novo Agendamento</span>
          </Button>
        </div>

        <div className="agenda-hero-main">
          <h1 className="agenda-heading">
            {viewMode === 'WEEK' ? (
              <>
                Semana <span>{formatWeekRangeDisplay(selectedDate)}</span>
              </>
            ) : (
              <>
                {formatDateDisplay(selectedDate).split(', ')[0]}{' '}
                <span>{formatDateDisplay(selectedDate).split(', ')[1]}</span>
              </>
            )}
          </h1>
          <dl className="agenda-figures tabular-nums">
            <div>
              <dt>{metrics.activeCount === 1 ? 'reserva' : 'reservas'}</dt>
              <dd>{metrics.activeCount}</dd>
            </div>
            <div>
              <dt>de serviço</dt>
              <dd>{formatWorkload(metrics.bookedMinutes)}</dd>
            </div>
            <div>
              <dt>previstos</dt>
              <dd>{formatCurrency(metrics.revenueCents)}</dd>
            </div>
            {metrics.cancelledCount > 0 && (
              <div>
                <dt>{metrics.cancelledCount === 1 ? 'cancelada' : 'canceladas'}</dt>
                <dd>{metrics.cancelledCount}</dd>
              </div>
            )}
          </dl>
        </div>

        {viewMode === 'DAY' && (
          <div className="day-strip" role="group" aria-label="Dias da semana">
            {weekDays.map((day, index) => {
              const count = (appointmentsByDay[day] || []).filter(
                (a) => a.status === 'SCHEDULED',
              ).length;
              return (
                <button
                  key={day}
                  type="button"
                  className={`day-strip-btn ${day === today ? 'day-strip-today' : ''}`}
                  aria-pressed={day === selectedDate}
                  aria-label={`${formatDateDisplay(day)}, ${count} ${count === 1 ? 'reserva' : 'reservas'}`}
                  onClick={() => setSelectedDate(day)}
                >
                  <span>{WEEKDAY_NAMES[index]}</span>
                  <strong>{Number(day.slice(8))}</strong>
                  <span className="day-strip-dots" aria-hidden="true">
                    {Array.from({ length: Math.min(count, 5) }, (_, dot) => (
                      <i key={dot} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Alerts */}
      {successMessage && (
        <Alert
          type="success"
          message={successMessage}
          onClose={() => setSuccessMessage(null)}
          className="mb-4"
        />
      )}
      {errorMessage && (
        <Alert
          type="error"
          message={errorMessage}
          onClose={() => setErrorMessage(null)}
          className="mb-4"
        />
      )}

      {/* Ribbon de Filtro por Profissional */}
      <div className="professional-filter-ribbon">
        <button
          type="button"
          className={`prof-filter-btn ${selectedProfessionalFilter === 'ALL' ? 'prof-filter-btn-active' : ''}`}
          aria-pressed={selectedProfessionalFilter === 'ALL'}
          onClick={() => setSelectedProfessionalFilter('ALL')}
        >
          <span>Todos</span>
          <span className="prof-filter-count">{allFilterCount}</span>
        </button>

        {professionals.map((prof) => {
          const isSelected = selectedProfessionalFilter === prof.id;
          const count = getProfFilterCount(prof.id);
          if (!prof.active && !isSelected && count === 0) return null;

          return (
            <button
              key={prof.id}
              type="button"
              className={`prof-filter-btn ${toneOf(prof.id)} ${isSelected ? 'prof-filter-btn-active' : ''}`}
              aria-pressed={isSelected}
              onClick={() => setSelectedProfessionalFilter(prof.id)}
            >
              <span className="avatar avatar-sm">{getInitials(prof.name)}</span>
              <span>{prof.name}</span>
              <span className="prof-filter-count">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Main Agenda Grid: Cards Canvas + Inspector Panel */}
      {isLoading || isLoadingReferences ? (
        <div className="loading-state">
          <div className="btn-spinner" style={{ width: 32, height: 32 }} />
          <span>Carregando agenda...</span>
        </div>
      ) : loadError ? (
        <LoadError message={loadError} onRetry={retryLoad} />
      ) : viewMode === 'DAY' ? (
        /* VISÃO DIÁRIA */
        timelineColumns.length === 0 ? (
          <EmptyState
            icon={<CalendarIcon size={48} />}
            title="Sua agenda ainda não tem profissionais"
            description="Para receber reservas: 1) cadastre os serviços; 2) cadastre a equipe, com os serviços e os horários de cada pessoa; 3) cadastre os clientes."
            action={
              user?.role === 'OWNER' && (
                <Button onClick={() => onNavigate(services.length === 0 ? 'services' : 'team')}>
                  {services.length === 0 ? 'Cadastrar serviços' : 'Cadastrar equipe'}
                </Button>
              )
            }
          />
        ) : (
          <div
            className={`agenda-grid-workspace ${selectedAppointment ? '' : 'agenda-grid-single'}`}
          >
            <DayTimeline
              date={selectedDate}
              columns={timelineColumns}
              appointments={appointmentsForSelectedDate}
              customers={customerMap}
              services={serviceMap}
              selectedId={selectedAppointment?.id}
              onSelect={setSelectedAppointmentId}
              onBook={openNewAppointment}
            />

            {/* Coluna Direita: Painel Inspector */}
            {selectedAppointment && renderInspectorPanel()}
          </div>
        )
      ) : (
        /* VISÃO SEMANAL */
        <div className="agenda-week-workspace">
          {/* Canvas Semanal com 7 colunas */}
          <div className="agenda-week-container">
            {appointmentsForSelectedWeek.length === 0 && (
              <div className="agenda-week-empty-banner">
                <div className="flex items-center gap-2">
                  <CalendarIcon size={18} className="text-primary" />
                  <span>
                    Nenhuma reserva encontrada nesta semana ({formatWeekRangeDisplay(selectedDate)}
                    ).
                  </span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => openNewAppointment()}>
                  Novo Agendamento
                </Button>
              </div>
            )}

            <div className="agenda-week-grid">
              {weekDays.map((dayDateStr, dayIndex) => {
                const dayApts = appointmentsByDay[dayDateStr] || [];
                const isToday = dayDateStr === today;

                return (
                  <div
                    key={dayDateStr}
                    className={`agenda-week-col ${isToday ? 'agenda-week-col-today' : ''}`}
                  >
                    <button
                      type="button"
                      className="agenda-week-col-header"
                      onClick={() => {
                        setSelectedDate(dayDateStr);
                        handleViewModeChange('DAY');
                      }}
                      title="Abrir este dia"
                      aria-label={`Abrir ${formatDateDisplay(dayDateStr)}`}
                    >
                      <span className="week-col-day-name">
                        {isToday ? 'Hoje' : WEEKDAY_NAMES[dayIndex]}
                      </span>
                      <span className="week-col-date-num">{Number(dayDateStr.slice(8))}</span>
                      {dayApts.length > 0 && (
                        <span className="week-col-count">{dayApts.length}</span>
                      )}
                    </button>

                    <div className="agenda-week-col-body">
                      {dayApts.length === 0 ? (
                        <div className="week-day-empty">
                          <span>Sem reservas</span>
                        </div>
                      ) : (
                        dayApts.map((apt) => {
                          const customer = customerMap.get(apt.customerId);
                          const professional = professionalMap.get(apt.professionalId);
                          const service = serviceMap.get(apt.serviceId);
                          const isSelected = selectedAppointmentId === apt.id;
                          const isCancelled = apt.status === 'CANCELLED';

                          return (
                            <button
                              key={apt.id}
                              type="button"
                              className={`agenda-week-card ${toneOf(apt.professionalId)} ${isCancelled ? 'agenda-week-card-cancelled' : ''}`}
                              aria-pressed={isSelected}
                              onClick={() => setSelectedAppointmentId(apt.id)}
                            >
                              <span className="agenda-week-card-time tabular-nums">
                                {formatTimeRange(apt.startsAt, apt.endsAt)}
                              </span>
                              <span className="agenda-week-card-customer">
                                {customer?.name || 'Cliente'}
                              </span>
                              <span className="agenda-week-card-service">
                                {service?.name || 'Serviço'}
                              </span>
                              <span className="agenda-week-card-prof">
                                {isCancelled ? 'Cancelado' : professional?.name}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Coluna Direita: Painel Inspector */}
          {selectedAppointment && renderInspectorPanel()}
        </div>
      )}

      {/* Modal de Novo Agendamento */}
      <NewAppointmentModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          refresh();
        }}
        defaultDate={selectedDate}
        defaultProfessionalId={bookingProfessionalId}
        customers={customers}
        professionals={bookableProfessionals}
        services={bookableServices}
        onAppointmentCreated={handleAppointmentCreated}
      />

      {/* Modal de Confirmação de Cancelamento */}
      <CancelAppointmentModal
        isOpen={Boolean(appointmentToCancel)}
        onClose={() => setAppointmentToCancel(null)}
        onConfirm={handleConfirmCancel}
        appointment={appointmentToCancel}
        customer={appointmentToCancel ? customerMap.get(appointmentToCancel.customerId) : undefined}
        professional={
          appointmentToCancel ? professionalMap.get(appointmentToCancel.professionalId) : undefined
        }
        service={appointmentToCancel ? serviceMap.get(appointmentToCancel.serviceId) : undefined}
        isCancelling={isCancelling}
      />
    </div>
  );
};
