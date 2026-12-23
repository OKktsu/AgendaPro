import React, { useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext.js';
import { useAuth } from './context/useAuth.js';
import { AppLayout } from './components/layout/AppLayout.js';
import type { NavTab } from './components/layout/Sidebar.js';
import { tabFromHash, tabToHash } from './components/layout/tabHash.js';
import { LoadError } from './components/common/LoadError.js';
import { AuthPage } from './pages/auth/AuthPage.js';
import { readRecoveryToken } from './pages/auth/recoveryLink.js';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage.js';
import { AgendaPage } from './pages/agenda/AgendaPage.js';
import { CustomersPage } from './pages/customers/CustomersPage.js';
import { ServicesPage } from './pages/services/ServicesPage.js';
import { TeamPage } from './pages/team/TeamPage.js';
import { HistoryPage } from './pages/history/HistoryPage.js';
import { OrganizationSelectionPage } from './pages/auth/OrganizationSelectionPage.js';

const MainRouter: React.FC = () => {
  const { user, isAuthenticated, isLoading, isOffline, retrySession, selection } = useAuth();
  // A tela fica no endereço: recarregar a página a mantém, e o Voltar do navegador funciona.
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const readHash = () => setHash(location.hash);
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, []);
  const requestedTab = tabFromHash(hash);
  const activeTab = requestedTab === 'history' && user?.role !== 'OWNER' ? 'agenda' : requestedTab;
  const setActiveTab = (tab: NavTab) => {
    location.hash = tabToHash(tab);
  };

  if (isLoading) {
    return (
      <div className="app-loading">
        <div className="loading-state">
          <div className="btn-spinner" style={{ width: 36, height: 36, borderWidth: 3 }} />
          <span style={{ fontSize: '1rem', fontWeight: 600 }}>Carregando AgendaPro...</span>
        </div>
      </div>
    );
  }

  if (isOffline) {
    return (
      <div className="app-loading">
        <LoadError
          message="Sem conexão com o servidor. Você continua conectado: confira sua internet e tente de novo."
          onRetry={() => void retrySession()}
        />
      </div>
    );
  }

  if (selection) return <OrganizationSelectionPage />;
  if (!isAuthenticated) {
    return <AuthPage />;
  }

  return (
    <AppLayout activeTab={activeTab} onTabChange={setActiveTab}>
      {activeTab === 'agenda' && <AgendaPage onNavigate={setActiveTab} />}
      {activeTab === 'customers' && <CustomersPage />}
      {activeTab === 'services' && <ServicesPage />}
      {activeTab === 'team' && <TeamPage />}
      {activeTab === 'history' && <HistoryPage />}
    </AppLayout>
  );
};

const SessionRouter: React.FC = () => {
  const { sessionVersion } = useAuth();
  const [recoveryToken, setRecoveryToken] = useState(() => readRecoveryToken(location.hash));

  useEffect(() => {
    const takeToken = () => {
      const token = readRecoveryToken(location.hash);
      if (!token) return;
      setRecoveryToken(token);
      // O link não fica na barra de endereço nem no histórico do navegador.
      history.replaceState(null, '', location.pathname + location.search);
    };
    takeToken();
    window.addEventListener('hashchange', takeToken);
    return () => window.removeEventListener('hashchange', takeToken);
  }, []);

  if (recoveryToken)
    return (
      <ResetPasswordPage
        key={recoveryToken}
        token={recoveryToken}
        onClose={() => setRecoveryToken(null)}
      />
    );
  return <MainRouter key={sessionVersion} />;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <SessionRouter />
    </AuthProvider>
  );
};
