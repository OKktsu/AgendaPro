import { afterEach, describe, expect, it, vi } from 'vitest';

import { EmailAlreadyRegisteredError } from './auth/register.js';
import { InvalidCredentialsError } from './auth/login.js';
import {
  GoogleAuthenticationUnavailableError,
  GooglePasswordRequiredError,
  InvalidGoogleCredentialError,
} from './auth/google.js';
import { signJwt } from './auth/jwt.js';
import { buildApp } from './app.js';

describe('GET /health', () => {
  const app = buildApp();

  afterEach(async () => {
    await app.close();
  });

  it('reports the API as healthy', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok' });
  });
});

describe('CORS preflight', () => {
  it('allows PATCH requests from the local frontend', async () => {
    const app = buildApp();

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/appointments/4e0d9057-4648-44a2-8489-3c22098d3a93/cancel',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-allow-methods']).toContain('PATCH');
    expect(response.headers['access-control-allow-headers']).toContain('authorization');

    await app.close();
  });
});

describe('POST /auth/register', () => {
  const apps = new Set<ReturnType<typeof buildApp>>();

  afterEach(async () => {
    await Promise.all([...apps].map((app) => app.close()));
    apps.clear();
  });

  it('creates an organization and its owner', async () => {
    const registerOrganizationOwner = vi.fn().mockResolvedValue({
      organization: { id: '4e0d9057-4648-44a2-8489-3c22098d3a93', name: 'Barbearia Central' },
      user: {
        id: '60d98c58-1684-4a11-987c-cf19f7e526c9',
        name: 'Marcelo Luan',
        email: 'marcelo@example.com',
        role: 'OWNER',
        organizationId: '4e0d9057-4648-44a2-8489-3c22098d3a93',
      },
    });
    const app = buildApp({ registerOrganizationOwner });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        organizationName: 'Barbearia Central',
        name: 'Marcelo Luan',
        email: 'marcelo@example.com',
        password: 'senha-segura-123',
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      organization: { name: 'Barbearia Central' },
      user: { role: 'OWNER' },
    });
    expect(registerOrganizationOwner).toHaveBeenCalledOnce();
  });

  it('rejects invalid registration data', async () => {
    const registerOrganizationOwner = vi.fn();
    const app = buildApp({ registerOrganizationOwner });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { organizationName: 'A', name: 'B', email: 'invalido', password: 'curta' },
    });

    expect(response.statusCode).toBe(400);
    expect(registerOrganizationOwner).not.toHaveBeenCalled();
  });

  it('returns conflict when the email is already registered', async () => {
    const registerOrganizationOwner = vi.fn().mockRejectedValue(new EmailAlreadyRegisteredError());
    const app = buildApp({ registerOrganizationOwner });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        organizationName: 'Barbearia Central',
        name: 'Marcelo Luan',
        email: 'marcelo@example.com',
        password: 'senha-segura-123',
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ message: 'E-mail já cadastrado.' });
  });
});

describe('POST /auth/login', () => {
  const apps = new Set<ReturnType<typeof buildApp>>();

  afterEach(async () => {
    await Promise.all([...apps].map((app) => app.close()));
    apps.clear();
  });

  const mockUser = {
    id: '60d98c58-1684-4a11-987c-cf19f7e526c9',
    name: 'Marcelo Luan',
    email: 'marcelo@example.com',
    role: 'OWNER' as const,
    organizationId: '4e0d9057-4648-44a2-8489-3c22098d3a93',
  };

  it('returns 200, JWT and safe user data for valid credentials', async () => {
    const loginUser = vi.fn().mockResolvedValue({
      token: 'jwt.token.valido',
      user: mockUser,
    });
    const app = buildApp({ loginUser });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'marcelo@example.com',
        password: 'senha-segura-123',
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.token).toBe('jwt.token.valido');
    expect(body.user).toEqual(mockUser);
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(body.user).not.toHaveProperty('password');
    expect(loginUser).toHaveBeenCalledOnce();
  });

  it('returns 401 when the password is invalid without revealing details', async () => {
    const loginUser = vi.fn().mockRejectedValue(new InvalidCredentialsError());
    const app = buildApp({ loginUser });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'marcelo@example.com',
        password: 'senha-errada',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'E-mail ou senha inválidos.' });
  });

  it('returns 401 when the user does not exist without revealing details', async () => {
    const loginUser = vi.fn().mockRejectedValue(new InvalidCredentialsError());
    const app = buildApp({ loginUser });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'inexistente@example.com',
        password: 'senha-segura-123',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ message: 'E-mail ou senha inválidos.' });
  });

  it('returns 400 when input data is invalid', async () => {
    const loginUser = vi.fn();
    const app = buildApp({ loginUser });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'email-invalido',
        password: '',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toHaveProperty('issues');
    expect(loginUser).not.toHaveBeenCalled();
  });
});

describe('POST /auth/google', () => {
  const apps = new Set<ReturnType<typeof buildApp>>();
  const identity = { subject: 'google-subject-123', email: 'marcelo@example.com' };
  const user = {
    id: '60d98c58-1684-4a11-987c-cf19f7e526c9',
    name: 'Marcelo Luan',
    email: 'marcelo@example.com',
    role: 'OWNER' as const,
    organizationId: '4e0d9057-4648-44a2-8489-3c22098d3a93',
  };

  afterEach(async () => {
    await Promise.all([...apps].map((app) => app.close()));
    apps.clear();
  });

  it('verifies the Google credential and returns the application session', async () => {
    const verifyGoogleCredential = vi.fn().mockResolvedValue(identity);
    const loginWithGoogle = vi.fn().mockResolvedValue({ token: 'jwt.google', user });
    const app = buildApp({
      googleClientId: 'google-client-id',
      verifyGoogleCredential,
      loginWithGoogle,
      jwtSecret: 'google-route-test-secret',
    });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/google',
      payload: { credential: 'signed-google-token' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ token: 'jwt.google', user });
    expect(verifyGoogleCredential).toHaveBeenCalledWith('signed-google-token', 'google-client-id');
    expect(loginWithGoogle).toHaveBeenCalledWith(identity, 'google-route-test-secret', undefined);
  });

  it('asks for the password before linking Google to an existing account', async () => {
    const loginWithGoogle = vi
      .fn()
      .mockRejectedValueOnce(new GooglePasswordRequiredError())
      .mockRejectedValueOnce(new InvalidCredentialsError());
    const app = buildApp({
      googleClientId: 'google-client-id',
      verifyGoogleCredential: vi.fn().mockResolvedValue(identity),
      loginWithGoogle,
      jwtSecret: 'google-route-test-secret',
    });
    apps.add(app);
    const send = (payload: object) => app.inject({ method: 'POST', url: '/auth/google', payload });

    const first = await send({ credential: 'signed-google-token' });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ status: 'password_required' });
    expect(first.json()).not.toHaveProperty('token');

    const wrong = await send({ credential: 'signed-google-token', password: 'errada' });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ message: 'Senha incorreta.' });
    expect(loginWithGoogle).toHaveBeenLastCalledWith(
      identity,
      'google-route-test-secret',
      'errada',
    );
  });

  it('rejects malformed credentials before calling Google verification', async () => {
    const verifyGoogleCredential = vi.fn();
    const app = buildApp({ googleClientId: 'google-client-id', verifyGoogleCredential });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/google',
      payload: { credential: '' },
    });

    expect(response.statusCode).toBe(400);
    expect(verifyGoogleCredential).not.toHaveBeenCalled();
  });

  it('returns a setup message when Google login is not configured', async () => {
    const verifyGoogleCredential = vi
      .fn()
      .mockRejectedValue(new GoogleAuthenticationUnavailableError());
    const app = buildApp({ verifyGoogleCredential });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/google',
      payload: { credential: 'signed-google-token' },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      message: 'Login com Google não está configurado neste ambiente.',
    });
  });

  it('returns a generic unauthorized error for invalid Google tokens', async () => {
    const verifyGoogleCredential = vi.fn().mockRejectedValue(new InvalidGoogleCredentialError());
    const app = buildApp({ googleClientId: 'google-client-id', verifyGoogleCredential });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/google',
      payload: { credential: 'invalid-google-token' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toHaveProperty('message', expect.stringContaining('Google'));
  });

  it('does not issue a session to an identity without an AgendaPro account', async () => {
    const loginWithGoogle = vi.fn().mockRejectedValue(new InvalidCredentialsError());
    const app = buildApp({
      googleClientId: 'google-client-id',
      verifyGoogleCredential: vi.fn().mockResolvedValue(identity),
      loginWithGoogle,
    });
    apps.add(app);

    const response = await app.inject({
      method: 'POST',
      url: '/auth/google',
      payload: { credential: 'signed-google-token' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().message).toContain('conta AgendaPro');
  });
});

describe('GET /auth/me', () => {
  const apps = new Set<ReturnType<typeof buildApp>>();
  const jwtSecret = 'segredo-de-teste-auth-me';

  afterEach(async () => {
    await Promise.all([...apps].map((app) => app.close()));
    apps.clear();
  });

  const mockUser = {
    id: '60d98c58-1684-4a11-987c-cf19f7e526c9',
    name: 'Marcelo Luan',
    email: 'marcelo@example.com',
    role: 'OWNER' as const,
    organizationId: '4e0d9057-4648-44a2-8489-3c22098d3a93',
  };

  it('returns 401 when authorization header is missing', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const response = await app.inject({
      method: 'GET',
      url: '/auth/me',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      message: 'Token de autenticação não fornecido ou inválido.',
    });
  });

  it('returns 401 when token is invalid or malformed', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const response = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: {
        authorization: 'Bearer token-invalido-123',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      message: 'Token de autenticação não fornecido ou inválido.',
    });
  });

  it('returns 200 and authenticated user without passwordHash with valid token', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(mockUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toEqual({ user: mockUser });
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(body.user).not.toHaveProperty('password');
  });
});

describe('GET /me', () => {
  const apps = new Set<ReturnType<typeof buildApp>>();
  const jwtSecret = 'segredo-de-teste-me';

  afterEach(async () => {
    await Promise.all([...apps].map((app) => app.close()));
    apps.clear();
  });

  const staffUser = {
    id: 'staff-user-id-123',
    name: 'Atendente João',
    email: 'joao@example.com',
    role: 'STAFF' as const,
    organizationId: 'org-456',
  };

  const ownerUser = {
    id: 'owner-user-id-789',
    name: 'Dono Carlos',
    email: 'carlos@example.com',
    role: 'OWNER' as const,
    organizationId: 'org-456',
  };

  it('rejects request without token with 401', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const response = await app.inject({
      method: 'GET',
      url: '/me',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      message: 'Token de autenticação não fornecido ou inválido.',
    });
  });

  it('allows STAFF user to access /me returning user and organization context', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(staffUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      userId: staffUser.id,
      organizationId: staffUser.organizationId,
      role: 'STAFF',
      user: staffUser,
      organization: { id: staffUser.organizationId },
    });
  });

  it('allows OWNER user to access /me', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(ownerUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      userId: ownerUser.id,
      organizationId: ownerUser.organizationId,
      role: 'OWNER',
    });
  });

  it('ignores any organizationId or role sent in body or query params to prevent tenant spoofing', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(staffUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/me?organizationId=malicious-org-id&role=OWNER',
      payload: {
        organizationId: 'another-org-id',
        role: 'OWNER',
        userId: 'fake-user-id',
      },
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.userId).toBe(staffUser.id);
    expect(body.organizationId).toBe(staffUser.organizationId);
    expect(body.role).toBe('STAFF');
    expect(body.userId).not.toBe('fake-user-id');
    expect(body.organizationId).not.toBe('another-org-id');
    expect(body.organizationId).not.toBe('malicious-org-id');
    expect(body.role).not.toBe('OWNER');
  });
});

describe('GET /owner-area', () => {
  const apps = new Set<ReturnType<typeof buildApp>>();
  const jwtSecret = 'segredo-de-teste-owner-area';

  afterEach(async () => {
    await Promise.all([...apps].map((app) => app.close()));
    apps.clear();
  });

  const staffUser = {
    id: 'staff-user-id-123',
    name: 'Atendente João',
    email: 'joao@example.com',
    role: 'STAFF' as const,
    organizationId: 'org-456',
  };

  const ownerUser = {
    id: 'owner-user-id-789',
    name: 'Dono Carlos',
    email: 'carlos@example.com',
    role: 'OWNER' as const,
    organizationId: 'org-456',
  };

  it('rejects request without token with 401', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const response = await app.inject({
      method: 'GET',
      url: '/owner-area',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      message: 'Token de autenticação não fornecido ou inválido.',
    });
  });

  it('rejects STAFF user with 403 Forbidden', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(staffUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/owner-area',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      message: expect.stringMatching(/negado|permissão/i),
    });
  });

  it('rejects STAFF user even if client attempts to send role OWNER in body', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(staffUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/owner-area',
      payload: {
        role: 'OWNER',
      },
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(403);
  });

  it('allows OWNER user to access /owner-area with 200', async () => {
    const app = buildApp({ jwtSecret });
    apps.add(app);

    const token = signJwt(ownerUser, jwtSecret);

    const response = await app.inject({
      method: 'GET',
      url: '/owner-area',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      role: 'OWNER',
      organizationId: ownerUser.organizationId,
    });
  });
});
