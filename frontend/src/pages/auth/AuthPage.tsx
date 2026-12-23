import React, { useCallback, useState } from 'react';
import { Alert } from '../../components/common/Alert.js';
import { Button } from '../../components/common/Button.js';
import { AuthShell } from './AuthShell.js';
import { Input } from '../../components/common/Input.js';
import { authApi } from '../../api/index.js';
import { useAuth } from '../../context/useAuth.js';
import { GoogleSignInButton } from './GoogleSignInButton.js';

// Sem Client ID, o aviso de configuração interessa a quem desenvolve, não ao cliente do site.
const showGoogle = import.meta.env.DEV || Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim());

export const AuthPage: React.FC = () => {
  const { login, loginWithGoogle, register, sessionNotice } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'link'>('login');

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [googleCredential, setGoogleCredential] = useState<string | null>(null);

  // Status states
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(sessionNotice);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsLoading(true);

    try {
      await login({ email, password });
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao realizar login. Verifique suas credenciais.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsLoading(true);
    try {
      setSuccessMessage((await authApi.forgotPassword(email)).message);
    } catch (err: unknown) {
      setErrorMessage((err as { message?: string }).message || 'Não foi possível enviar o link.');
    } finally {
      setIsLoading(false);
    }
  };

  const openMode = (next: 'login' | 'forgot') => {
    setMode(next);
    setGoogleCredential(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setErrorMessage(null);
      setSuccessMessage(null);
      setIsLoading(true);
      try {
        const result = await loginWithGoogle(credential);
        if ('status' in result && result.status === 'registration_required') {
          setGoogleCredential(credential);
          setEmail(result.profile.email);
          setName(result.profile.name);
          setPassword('');
          setMode('register');
          setSuccessMessage('Conta Google confirmada! Cadastre sua empresa para começar.');
        } else if ('status' in result && result.status === 'password_required') {
          setGoogleCredential(credential);
          setPassword('');
          setMode('link');
        }
      } catch (err: unknown) {
        const error = err as { message?: string };
        setErrorMessage(error.message || 'Não foi possível entrar com o Google.');
      } finally {
        setIsLoading(false);
      }
    },
    [loginWithGoogle],
  );

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleCredential) return;
    setErrorMessage(null);
    setIsLoading(true);
    try {
      await loginWithGoogle(googleCredential, password);
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Não foi possível vincular a conta Google.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleError = useCallback((message: string) => {
    setErrorMessage(message);
  }, []);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (password.length < 8) {
      setErrorMessage('A senha deve conter no mínimo 8 caracteres.');
      return;
    }

    setIsLoading(true);

    try {
      await register({
        organizationName,
        name,
        email,
        password,
        ...(googleCredential ? { googleCredential } : {}),
      });

      if (googleCredential) {
        return;
      }

      try {
        await login({ email, password });
      } catch {
        // A empresa já existe: um erro de cadastro aqui levaria a pessoa a tentar de novo.
        setSuccessMessage('Empresa cadastrada com sucesso! Entre com sua senha para começar.');
        setMode('login');
        setPassword('');
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMessage(error.message || 'Erro ao cadastrar empresa.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title={
        mode === 'link'
          ? 'Vincular ao Google'
          : mode === 'forgot'
            ? 'Recuperar senha'
            : mode === 'register'
              ? 'Cadastre sua empresa'
              : 'Entre na sua agenda'
      }
      subtitle="Sistema de agendamento e gestão para negócios de serviços"
    >
      {/* Tab Toggle */}
      <div className="auth-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={`auth-tab ${mode === 'login' ? 'auth-tab-active' : ''}`}
          onClick={() => {
            setMode('login');
            setGoogleCredential(null);
            setSuccessMessage(null);
            setErrorMessage(null);
          }}
        >
          Entrar
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={`auth-tab ${mode === 'register' ? 'auth-tab-active' : ''}`}
          onClick={() => {
            if (mode === 'link') setGoogleCredential(null);
            setMode('register');
            setErrorMessage(null);
          }}
        >
          Cadastrar Empresa
        </button>
      </div>

      {/* Feedback Alerts */}
      {errorMessage && (
        <Alert
          type="error"
          message={errorMessage}
          onClose={() => setErrorMessage(null)}
          className="mb-4"
        />
      )}
      {successMessage && (
        <Alert
          type="success"
          message={successMessage}
          onClose={() => setSuccessMessage(null)}
          className="mb-4"
        />
      )}

      {/* Form Body */}
      {mode === 'link' ? (
        <form onSubmit={handleLinkSubmit} className="auth-form">
          <p className="auth-hint">
            Já existe uma conta com o e-mail do seu Google, criada com senha. Informe essa senha uma
            vez para vincular. Se não foi você que criou a conta ou não lembra a senha, crie uma
            nova em “Esqueci minha senha”.
          </p>
          <Input
            label="Senha da conta"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
          <Button type="submit" size="lg" className="w-full mt-2" isLoading={isLoading}>
            Vincular e entrar
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => openMode('forgot')}
          >
            Esqueci minha senha
          </Button>
        </form>
      ) : mode === 'forgot' ? (
        <form onSubmit={handleForgotSubmit} className="auth-form">
          <p className="auth-hint">
            Informe o e-mail da sua conta. Enviaremos um link para você criar uma nova senha.
          </p>
          <Input
            label="E-mail"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu@email.com"
          />
          <Button type="submit" size="lg" className="w-full mt-2" isLoading={isLoading}>
            Enviar link
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => openMode('login')}
          >
            Voltar ao login
          </Button>
        </form>
      ) : mode === 'login' ? (
        <form onSubmit={handleLoginSubmit} className="auth-form">
          <Input
            label="E-mail"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu@email.com"
          />
          <Input
            label="Senha"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full mt-2"
            isLoading={isLoading}
          >
            Acessar Sistema
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => openMode('forgot')}
          >
            Esqueci minha senha
          </Button>
          {showGoogle && (
            <>
              <div className="auth-divider" aria-hidden="true">
                <span />
                <small>ou</small>
                <span />
              </div>
              <GoogleSignInButton
                disabled={isLoading}
                onCredential={handleGoogleCredential}
                onError={handleGoogleError}
              />
            </>
          )}
        </form>
      ) : (
        <form onSubmit={handleRegisterSubmit} className="auth-form">
          <Input
            label="Nome da Empresa / Estabelecimento"
            type="text"
            required
            value={organizationName}
            onChange={(e) => setOrganizationName(e.target.value)}
            placeholder="Ex: Studio Bella Arte"
          />
          <Input
            label="Seu Nome Completo (Administrador)"
            type="text"
            required
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Dra. Marcela Dias"
          />
          <Input
            label="E-mail Corporativo"
            type="email"
            readOnly={!!googleCredential}
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="contato@studiobella.com"
          />
          <Input
            label="Senha de Acesso (mínimo 8 caracteres)"
            type="password"
            required
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            helperText="Mínimo de 8 caracteres"
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full mt-2"
            isLoading={isLoading}
          >
            Criar Conta e Começar
          </Button>
        </form>
      )}
    </AuthShell>
  );
};
