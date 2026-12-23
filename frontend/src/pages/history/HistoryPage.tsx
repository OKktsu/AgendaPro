import React, { useEffect, useRef, useState } from 'react';
import { auditLogsApi } from '../../api/index.js';
import { Alert } from '../../components/common/Alert.js';
import { Badge } from '../../components/common/Badge.js';
import { Button } from '../../components/common/Button.js';
import { EmptyState } from '../../components/common/EmptyState.js';
import { ClockIcon } from '../../components/common/Icons.js';
import { LoadError } from '../../components/common/LoadError.js';
import type { AuditEntity, AuditLogEntry } from '../../types/api.js';
import { describeChange, formatDateTime } from './describeChange.js';

const ENTITY_LABELS: Record<AuditEntity, string> = {
  APPOINTMENT: 'Reserva',
  CUSTOMER: 'Cliente',
  SERVICE: 'Serviço',
  PROFESSIONAL: 'Profissional',
};

const ACTIONS = {
  CREATED: { label: 'Criação', variant: 'success' },
  UPDATED: { label: 'Alteração', variant: 'info' },
  CANCELLED: { label: 'Cancelamento', variant: 'cancelled' },
} as const;

export const HistoryPage: React.FC = () => {
  const [entity, setEntity] = useState<AuditEntity | 'ALL'>('ALL');
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const latestLoad = useRef(0);

  const load = async (filter: AuditEntity | 'ALL', cursor?: string) => {
    // Trocar o filtro durante uma busca descarta a resposta anterior.
    const loadId = ++latestLoad.current;
    if (cursor) setIsLoadingMore(true);
    else setIsLoading(true);
    setErrorMessage(null);
    try {
      const page = await auditLogsApi.list({
        entity: filter === 'ALL' ? undefined : filter,
        cursor,
      });
      if (loadId !== latestLoad.current) return;
      setEntries((prev) => (cursor ? [...prev, ...page.entries] : page.entries));
      setNextCursor(page.nextCursor);
    } catch (err: unknown) {
      if (loadId !== latestLoad.current) return;
      if (!cursor) {
        setEntries([]);
        setNextCursor(null);
      }
      setErrorMessage((err as { message?: string }).message || 'Falha ao carregar o histórico.');
    } finally {
      if (loadId === latestLoad.current) {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    void load(entity);
  }, [entity]);

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Histórico</h1>
          <p className="page-subtitle">
            Quem alterou o quê, quando, e os valores antes e depois. Visível somente para o
            proprietário.
          </p>
        </div>
        <div className="input-group history-filter">
          <label className="input-label" htmlFor="history-entity">
            Mostrar
          </label>
          <select
            id="history-entity"
            className="input-field"
            value={entity}
            onChange={(e) => setEntity(e.target.value as AuditEntity | 'ALL')}
          >
            <option value="ALL">Tudo</option>
            <option value="APPOINTMENT">Reservas</option>
            <option value="CUSTOMER">Clientes</option>
            <option value="SERVICE">Serviços</option>
            <option value="PROFESSIONAL">Equipe</option>
          </select>
        </div>
      </div>

      {errorMessage && entries.length > 0 && (
        <Alert
          type="error"
          message={errorMessage}
          onClose={() => setErrorMessage(null)}
          className="mb-4"
        />
      )}

      {isLoading ? (
        <div className="loading-state">
          <div className="btn-spinner" style={{ width: 32, height: 32 }} />
          <span>Carregando histórico...</span>
        </div>
      ) : entries.length === 0 ? (
        errorMessage ? (
          <LoadError message={errorMessage} onRetry={() => void load(entity)} />
        ) : (
          <EmptyState
            icon={<ClockIcon size={48} />}
            title="Nenhuma alteração registrada"
            description="Cadastros, edições e cancelamentos feitos a partir de agora aparecem aqui."
          />
        )
      ) : (
        <>
          <ul className="history-list">
            {entries.map((entry) => (
              <li key={entry.id} className="history-entry">
                <div className="history-entry-top">
                  <Badge variant={ACTIONS[entry.action].variant}>
                    {ACTIONS[entry.action].label}
                  </Badge>
                  <span className="history-entry-title">
                    {ENTITY_LABELS[entry.entity]}: {entry.summary}
                  </span>
                </div>
                <ul className="history-changes">
                  {entry.changes.map((change, index) => (
                    <li key={index}>{describeChange(entry.action, change)}</li>
                  ))}
                </ul>
                <span className="history-entry-meta tabular-nums">
                  {formatDateTime(entry.createdAt)} · {entry.actorName}
                </span>
              </li>
            ))}
          </ul>
          {nextCursor && (
            <div className="history-more">
              <Button
                variant="secondary"
                isLoading={isLoadingMore}
                disabled={isLoadingMore}
                onClick={() => void load(entity, nextCursor)}
              >
                Carregar mais
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
