import React, { useState } from 'react';
import { authApi } from '../../api/index.js';
import { Alert } from '../../components/common/Alert.js';
import { Button } from '../../components/common/Button.js';
import { CalendarIcon } from '../../components/common/Icons.js';
import { Input } from '../../components/common/Input.js';
import { useAuth } from '../../context/useAuth.js';

interface ResetPasswordPageProps {
  token: string;
  onClose: () => void;
}

export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({ token, onClose }) => {
  const { logout } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (password.length < 8) {
      setErrorMessage('A senha deve conter no mínimo 8 caracteres.');
      return;
    }
    if (password !== confirmation) {
      setErrorMessage('As senhas não são iguais.');
      return;
    }

    setIsLoading(true);
    try {
      await authApi.resetPassword(token, password);
      // A sessão aberta neste navegador pode ser de outra conta: o próximo acesso usa a senha nova.
      logout();
      setIsDone(true);
    } catch (err: unknown) {
      setErrorMessage((err as { message?: string }).message || 'Não foi possível trocar a senha.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-brand-icon">
            <CalendarIcon size={28} />
          </div>
          <h1 className="auth-brand-title">Criar nova senha</h1>
          <p className="auth-brand-subtitle">Escolha a senha que você usará no AgendaPro</p>
        </div>

        {errorMessage && (
          <Alert
            type="error"
            message={errorMessage}
            onClose={() => setErrorMessage(null)}
            className="mb-4"
          />
        )}

        {isDone ? (
          <div className="auth-form">
            <Alert type="success" message="Senha alterada! Entre com a nova senha." />
            <Button size="lg" className="w-full" onClick={onClose}>
              Ir para o login
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <Input
              label="Nova senha"
              type="password"
              required
              maxLength={72}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              helperText="Mínimo de 8 caracteres"
            />
            <Input
              label="Repita a nova senha"
              type="password"
              required
              maxLength={72}
              autoComplete="new-password"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder="••••••••"
            />
            <Button type="submit" size="lg" className="w-full mt-2" isLoading={isLoading}>
              Salvar nova senha
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={onClose}>
              Voltar
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};
