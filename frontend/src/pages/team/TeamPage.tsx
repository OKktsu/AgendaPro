import React, { useCallback, useEffect, useState } from 'react';
import { professionalsApi, servicesApi } from '../../api/index.js';
import { Alert } from '../../components/common/Alert.js';
import { Button } from '../../components/common/Button.js';
import { EmptyState } from '../../components/common/EmptyState.js';
import {
  BadgeIcon,
  ClockIcon,
  CloseIcon,
  EditIcon,
  PlusIcon,
  ScissorsIcon,
  TrashIcon,
} from '../../components/common/Icons.js';
import { Input } from '../../components/common/Input.js';
import { LoadError } from '../../components/common/LoadError.js';
import { Modal } from '../../components/common/Modal.js';
import { useAuth } from '../../context/useAuth.js';
import type { ProfessionalWithServices, Service, Weekday, WorkSchedule } from '../../types/api.js';
import { getWeekdayLabel, WEEKDAY_LABELS, WEEKDAY_SHORT_LABELS } from '../../utils/formatters.js';
import { getInitials, toneByIndex } from '../../utils/tone.js';

const ALL_WEEKDAYS = Object.keys(WEEKDAY_LABELS) as Weekday[];
const WORKDAYS = ALL_WEEKDAYS.slice(0, 5);

export const TeamPage: React.FC = () => {
  const { user } = useAuth();
  const canEdit = user?.role === 'OWNER';
  const [professionals, setProfessionals] = useState<ProfessionalWithServices[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [schedulesMap, setSchedulesMap] = useState<Record<string, WorkSchedule[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Alerts
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Modal 1: Novo Profissional / Editar Profissional
  const [editingProfessional, setEditingProfessional] = useState<ProfessionalWithServices | null>(
    null,
  );
  const [professionalActive, setProfessionalActive] = useState(true);
  const [isProfessionalModalOpen, setIsProfessionalModalOpen] = useState(false);
  const [professionalName, setProfessionalName] = useState('');
  const [isSubmittingProf, setIsSubmittingProf] = useState(false);

  // Modal 2: Vincular Serviço
  const [isAssignServiceModalOpen, setIsAssignServiceModalOpen] = useState(false);
  const [selectedProfessionalForService, setSelectedProfessionalForService] =
    useState<ProfessionalWithServices | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [isSubmittingAssign, setIsSubmittingAssign] = useState(false);

  // Modal 3: Adicionar Horário de Trabalho
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [selectedProfessionalForSchedule, setSelectedProfessionalForSchedule] =
    useState<ProfessionalWithServices | null>(null);
  const [weekdays, setWeekdays] = useState<Weekday[]>([]);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('18:00');
  const [isSubmittingSchedule, setIsSubmittingSchedule] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [profsData, servicesData] = await Promise.all([
        professionalsApi.list(),
        servicesApi.list(),
      ]);

      setProfessionals(profsData);
      setServices(servicesData);

      // A API libera o expediente somente ao proprietário
      if (!canEdit) return;

      // Carregar horários de cada profissional
      const schedulesObj: Record<string, WorkSchedule[]> = {};
      await Promise.all(
        profsData.map(async (prof) => {
          schedulesObj[prof.id] = await professionalsApi.listWorkSchedules(prof.id);
        }),
      );
      setSchedulesMap(schedulesObj);
    } catch (err: unknown) {
      const error = err as { message?: string };
      setLoadError(error.message || 'Falha ao carregar equipe e serviços.');
    } finally {
      setIsLoading(false);
    }
  }, [canEdit]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleOpenProfessionalModal = (prof: ProfessionalWithServices | null) => {
    setEditingProfessional(prof);
    setProfessionalName(prof?.name ?? '');
    setProfessionalActive(prof?.active ?? true);
    setErrorMessage(null);
    setIsProfessionalModalOpen(true);
  };

  // Criação e edição de Profissional
  const handleSaveProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!professionalName.trim()) return;

    setIsSubmittingProf(true);
    try {
      const data = { name: professionalName.trim(), active: professionalActive };
      if (editingProfessional) {
        const updated = await professionalsApi.update(editingProfessional.id, data);
        setProfessionals((prev) =>
          prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
        );
        setSuccessMessage(`Profissional "${updated.name}" atualizado com sucesso!`);
      } else {
        const created = await professionalsApi.create(data);
        setProfessionals((prev) => [...prev, { ...created, services: [] }]);
        setSchedulesMap((prev) => ({ ...prev, [created.id]: [] }));
        setSuccessMessage(`Profissional "${created.name}" cadastrado com sucesso!`);
      }
      setIsProfessionalModalOpen(false);
      setProfessionalName('');
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao salvar profissional.');
    } finally {
      setIsSubmittingProf(false);
    }
  };

  // Vinculação de Serviço
  const handleOpenAssignModal = (prof: ProfessionalWithServices) => {
    setSelectedProfessionalForService(prof);
    // Filtrar serviços que ainda não foram vinculados
    const linkedIds = new Set(prof.services?.map((s) => s.serviceId) || []);
    const available = services.filter((s) => s.active && !linkedIds.has(s.id));
    setSelectedServiceId(available[0]?.id || '');
    setErrorMessage(null);
    setIsAssignServiceModalOpen(true);
  };

  const handleAssignService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfessionalForService || !selectedServiceId) return;

    setIsSubmittingAssign(true);
    setErrorMessage(null);
    try {
      await professionalsApi.assignService(selectedProfessionalForService.id, selectedServiceId);

      // Recarrega lista para refletir os serviços vinculados
      const updatedProfs = await professionalsApi.list();
      setProfessionals(updatedProfs);
      setSuccessMessage('Serviço vinculado ao profissional com sucesso!');
      setIsAssignServiceModalOpen(false);
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao vincular serviço.');
    } finally {
      setIsSubmittingAssign(false);
    }
  };

  const handleUnassignService = async (
    prof: ProfessionalWithServices,
    serviceId: string,
    serviceName: string,
  ) => {
    if (
      !window.confirm(
        `Desvincular "${serviceName}" de ${prof.name}? As reservas já marcadas continuam na agenda.`,
      )
    ) {
      return;
    }

    setErrorMessage(null);
    try {
      await professionalsApi.unassignService(prof.id, serviceId);
      setProfessionals((prev) =>
        prev.map((p) =>
          p.id === prof.id
            ? { ...p, services: p.services?.filter((s) => s.serviceId !== serviceId) }
            : p,
        ),
      );
      setSuccessMessage('Serviço desvinculado com sucesso.');
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao desvincular serviço.');
    }
  };

  // Adicionar Horário de Trabalho
  const handleOpenScheduleModal = (prof: ProfessionalWithServices) => {
    setSelectedProfessionalForSchedule(prof);
    // Sugere os dias úteis que ainda não têm expediente.
    const taken = new Set((schedulesMap[prof.id] || []).map((s) => s.weekday));
    setWeekdays(WORKDAYS.filter((day) => !taken.has(day)));
    setStartTime('08:00');
    setEndTime('18:00');
    setErrorMessage(null);
    setIsScheduleModalOpen(true);
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfessionalForSchedule) return;

    if (startTime >= endTime) {
      setErrorMessage('O horário inicial deve ser anterior ao horário final.');
      return;
    }

    if (weekdays.length === 0) {
      setErrorMessage('Marque pelo menos um dia da semana.');
      return;
    }

    const professionalId = selectedProfessionalForSchedule.id;
    const failures: { day: Weekday; message: string }[] = [];
    setIsSubmittingSchedule(true);
    setErrorMessage(null);
    for (const weekday of weekdays) {
      try {
        const created = await professionalsApi.createWorkSchedule(professionalId, {
          weekday,
          startTime,
          endTime,
        });
        setSchedulesMap((prev) => ({
          ...prev,
          [professionalId]: [...(prev[professionalId] || []), created].sort((a, b) =>
            a.startTime.localeCompare(b.startTime),
          ),
        }));
      } catch (err: unknown) {
        const message = (err as { message?: string }).message;
        failures.push({ day: weekday, message: message || 'erro ao cadastrar.' });
      }
    }
    setIsSubmittingSchedule(false);

    if (failures.length === 0) {
      setSuccessMessage('Expediente cadastrado com sucesso!');
      setIsScheduleModalOpen(false);
      return;
    }
    // Só os dias que falharam continuam marcados: salvar de novo não repete os demais.
    setWeekdays(failures.map(({ day }) => day));
    setErrorMessage(
      `Não cadastrado: ${failures.map(({ day }) => WEEKDAY_LABELS[day]).join(', ')}. ${failures[0].message}`,
    );
  };

  const handleDeleteSchedule = async (profId: string, scheduleId: string) => {
    if (!window.confirm('Deseja realmente remover este horário de expediente?')) {
      return;
    }

    try {
      await professionalsApi.deleteWorkSchedule(scheduleId);
      setSchedulesMap((prev) => ({
        ...prev,
        [profId]: (prev[profId] || []).filter((s) => s.id !== scheduleId),
      }));
      setSuccessMessage('Horário removido com sucesso.');
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao remover horário.');
    }
  };

  const isAnyModalOpen = isProfessionalModalOpen || isAssignServiceModalOpen || isScheduleModalOpen;
  const linkedServiceIds = new Set(
    selectedProfessionalForService?.services?.map((s) => s.serviceId),
  );
  const linkableServices = services.filter((s) => s.active && !linkedServiceIds.has(s.id));
  const errorAlert = errorMessage ? (
    <Alert
      type="error"
      message={errorMessage}
      onClose={() => setErrorMessage(null)}
      className="mb-4"
    />
  ) : null;

  return (
    <div className="page-container">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Equipe & Expediente</h1>
          <p className="page-subtitle">
            Gerencie os profissionais, serviços executados e suas jornadas semanais de atendimento.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            variant="primary"
            onClick={() => handleOpenProfessionalModal(null)}
            className="flex items-center gap-2"
          >
            <PlusIcon size={18} />
            <span>Novo Profissional</span>
          </Button>
        )}
      </div>

      {/* Alerts */}
      {successMessage && (
        <Alert
          type="success"
          message={successMessage}
          onClose={() => setSuccessMessage(null)}
          className="mb-4"
        />
      )}
      {!isAnyModalOpen && errorAlert}

      {/* Content */}
      {isLoading ? (
        <div className="loading-state">
          <div className="btn-spinner" style={{ width: 32, height: 32 }} />
          <span>Carregando profissionais e expedientes...</span>
        </div>
      ) : loadError ? (
        <LoadError message={loadError} onRetry={loadData} />
      ) : professionals.length === 0 ? (
        <EmptyState
          icon={<BadgeIcon size={48} />}
          title="Nenhum profissional cadastrado"
          description="Cadastre os profissionais da equipe para definir horários de trabalho e receber agendamentos."
          action={
            canEdit && (
              <Button variant="primary" onClick={() => handleOpenProfessionalModal(null)}>
                Cadastrar Primeiro Profissional
              </Button>
            )
          }
        />
      ) : (
        <div className="flex flex-col gap-6">
          {professionals.map((prof, index) => {
            const schedules = schedulesMap[prof.id] || [];
            const linkedServices = prof.services || [];

            return (
              <div key={prof.id} className={`team-card ${toneByIndex(index)}`}>
                {/* Header do Card */}
                <div className="team-card-header">
                  <div className="team-card-profile">
                    <div className="avatar avatar-xl">{getInitials(prof.name)}</div>
                    <div>
                      <h3 className="team-name">{prof.name}</h3>
                      <span className={`team-badge ${prof.active ? '' : 'status-inactive'}`.trim()}>
                        {prof.active ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="team-header-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenProfessionalModal(prof)}
                        className="flex items-center gap-1.5"
                        title={`Editar ${prof.name}`}
                      >
                        <EditIcon size={16} />
                        <span>Editar</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenAssignModal(prof)}
                        className="flex items-center gap-1.5"
                      >
                        <ScissorsIcon size={16} />
                        <span>Vincular Serviço</span>
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => handleOpenScheduleModal(prof)}
                        className="flex items-center gap-1.5"
                      >
                        <PlusIcon size={16} />
                        <span>Adicionar Horário</span>
                      </Button>
                    </div>
                  )}
                </div>

                {/* Seção 1: Serviços Vinculados */}
                <div className="team-section">
                  <h4 className="team-section-title flex items-center gap-2">
                    <ScissorsIcon size={16} />
                    <span>Serviços Vinculados ({linkedServices.length})</span>
                  </h4>
                  {linkedServices.length === 0 ? (
                    <p className="team-empty-hint">
                      Nenhum serviço vinculado. Clique em "Vincular Serviço" para habilitar
                      agendamentos para este profissional.
                    </p>
                  ) : (
                    <div className="pill-list">
                      {linkedServices.map((rel) => (
                        <span key={rel.serviceId} className="service-pill">
                          {rel.service?.name || 'Serviço'}
                          {canEdit && (
                            <button
                              type="button"
                              className="service-pill-remove"
                              onClick={() =>
                                handleUnassignService(
                                  prof,
                                  rel.serviceId,
                                  rel.service?.name || 'Serviço',
                                )
                              }
                              title="Desvincular serviço"
                              aria-label={`Desvincular ${rel.service?.name || 'serviço'} de ${prof.name}`}
                            >
                              <CloseIcon size={12} />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Seção 2: Jornada Semanal (visível somente ao proprietário) */}
                {canEdit && (
                  <div className="team-section">
                    <h4 className="team-section-title flex items-center gap-2">
                      <ClockIcon size={16} />
                      <span>Jornada Semanal Cadastrada ({schedules.length})</span>
                    </h4>
                    {schedules.length === 0 ? (
                      <p className="team-empty-hint">
                        Nenhuma jornada semanal cadastrada. Clique em "Adicionar Horário" para
                        definir o expediente deste profissional.
                      </p>
                    ) : (
                      <ul className="week-strip">
                        {(Object.keys(WEEKDAY_SHORT_LABELS) as Weekday[]).map((day) => {
                          const shifts = schedules.filter((sch) => sch.weekday === day);
                          return (
                            <li
                              key={day}
                              className={`week-strip-day ${shifts.length === 0 ? 'week-strip-off' : ''}`}
                            >
                              <span className="week-strip-name" title={getWeekdayLabel(day)}>
                                {WEEKDAY_SHORT_LABELS[day]}
                              </span>
                              {shifts.length === 0 && (
                                <span className="week-strip-empty">Sem horário</span>
                              )}
                              {shifts.map((sch) => (
                                <span key={sch.id} className="week-strip-shift tabular-nums">
                                  <span>
                                    {sch.startTime}
                                    <span className="week-strip-to"> às </span>
                                    {sch.endTime}
                                  </span>
                                  <button
                                    type="button"
                                    className="schedule-delete-btn"
                                    onClick={() => handleDeleteSchedule(prof.id, sch.id)}
                                    title="Remover horário"
                                    aria-label={`Remover horário de ${getWeekdayLabel(day)}, ${sch.startTime} às ${sch.endTime}`}
                                  >
                                    <TrashIcon size={15} />
                                  </button>
                                </span>
                              ))}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal 1: Novo Profissional */}
      <Modal
        isOpen={isProfessionalModalOpen}
        onClose={() => setIsProfessionalModalOpen(false)}
        title={editingProfessional ? 'Editar Profissional' : 'Novo Profissional'}
      >
        <form onSubmit={handleSaveProfessional} className="modal-form">
          {errorAlert}
          <Input
            label="Nome do Profissional"
            type="text"
            required
            value={professionalName}
            onChange={(e) => setProfessionalName(e.target.value)}
            placeholder="Ex: Lucas Silva"
          />
          {editingProfessional && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={professionalActive}
                onChange={(e) => setProfessionalActive(e.target.checked)}
              />
              <span>
                Recebe novos agendamentos. Ao desativar, as reservas já marcadas continuam na
                agenda.
              </span>
            </label>
          )}
          <div className="modal-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsProfessionalModalOpen(false)}
              disabled={isSubmittingProf}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={isSubmittingProf}>
              {editingProfessional ? 'Salvar Alterações' : 'Salvar Profissional'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 2: Vincular Serviço */}
      <Modal
        isOpen={isAssignServiceModalOpen}
        onClose={() => setIsAssignServiceModalOpen(false)}
        title={`Vincular Serviço a ${selectedProfessionalForService?.name || ''}`}
      >
        <form onSubmit={handleAssignService} className="modal-form">
          {errorAlert}
          {linkableServices.length === 0 ? (
            <p className="team-empty-hint">
              {services.length === 0
                ? 'Nenhum serviço disponível no catálogo. Cadastre serviços na aba "Serviços" primeiro.'
                : 'Todos os serviços ativos já estão vinculados a este profissional.'}
            </p>
          ) : (
            <div className="input-group">
              <label htmlFor="service-select" className="input-label">
                Selecione o Serviço *
              </label>
              <select
                id="service-select"
                className="input-field"
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                required
              >
                {linkableServices.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name} ({svc.durationMinutes} min)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="modal-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsAssignServiceModalOpen(false)}
              disabled={isSubmittingAssign}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={linkableServices.length === 0 || !selectedServiceId}
              isLoading={isSubmittingAssign}
            >
              Vincular Serviço
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 3: Adicionar Horário de Trabalho */}
      <Modal
        isOpen={isScheduleModalOpen}
        onClose={() => setIsScheduleModalOpen(false)}
        title={`Adicionar Expediente - ${selectedProfessionalForSchedule?.name || ''}`}
      >
        <form onSubmit={handleCreateSchedule} className="modal-form">
          {errorAlert}
          <fieldset className="weekday-picker">
            <legend className="input-label">Dias da Semana *</legend>
            {ALL_WEEKDAYS.map((day) => (
              <label key={day} title={WEEKDAY_LABELS[day]}>
                <input
                  type="checkbox"
                  aria-label={WEEKDAY_LABELS[day]}
                  checked={weekdays.includes(day)}
                  onChange={(e) =>
                    setWeekdays((prev) =>
                      ALL_WEEKDAYS.filter((d) => (d === day ? e.target.checked : prev.includes(d))),
                    )
                  }
                />
                <span>{WEEKDAY_SHORT_LABELS[day]}</span>
              </label>
            ))}
          </fieldset>

          <div className="grid-2-cols">
            <Input
              label="Horário Inicial"
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
            <Input
              label="Horário Final"
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </div>

          <div className="modal-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsScheduleModalOpen(false)}
              disabled={isSubmittingSchedule}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={isSubmittingSchedule}>
              Salvar Horário
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
