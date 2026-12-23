import React from 'react';
import { Button } from './Button.js';
import { EmptyState } from './EmptyState.js';

/** Substitui a lista quando a busca falha: uma lista vazia pareceria perda de dados. */
export const LoadError: React.FC<{ message: string; onRetry: () => void }> = ({
  message,
  onRetry,
}) => (
  <div role="alert">
    <EmptyState
      title="Não foi possível carregar"
      description={message}
      action={<Button onClick={onRetry}>Tentar novamente</Button>}
    />
  </div>
);
