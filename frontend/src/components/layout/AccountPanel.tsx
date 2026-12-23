import React, { useState } from 'react';
import { useAuth } from '../../context/useAuth.js';
import { getInitials } from '../../utils/tone.js';
import { LogoutIcon } from '../common/Icons.js';
import { Button } from '../common/Button.js';

/** Rodapé do menu: quem está conectado, troca de empresa e saída. */
export const AccountPanel: React.FC = () => {
  const { user, canSwitchOrganization, beginOrganizationSwitch, logout } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function switchCompany() {
    setSwitching(true);
    setError(null);
    try {
      await beginOrganizationSwitch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível listar as empresas.');
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="account-panel">
      {error && (
        <span role="alert" className="account-error">
          {error}
        </span>
      )}
      {canSwitchOrganization && (
        <Button
          size="sm"
          variant="ghost"
          className="account-switch-btn"
          isLoading={switching}
          onClick={() => void switchCompany()}
        >
          Trocar empresa
        </Button>
      )}
      <div className="account-row">
        <span className="avatar">{getInitials(user?.name)}</span>
        <div className="account-info">
          <span className="account-name truncate" title={user?.name}>
            {user?.name || 'Usuário'}
          </span>
          <span className="account-role">{user?.role === 'OWNER' ? 'Proprietário' : 'Equipe'}</span>
        </div>
        <button
          type="button"
          className="account-logout-btn"
          onClick={logout}
          title="Sair"
          aria-label="Sair"
        >
          <LogoutIcon size={20} />
        </button>
      </div>
    </div>
  );
};
