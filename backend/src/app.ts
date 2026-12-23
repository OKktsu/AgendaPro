import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';
import { TenantSelectionRequiredError, type createAccountsAuth } from './accounts/auth.js';
import { selectOrganizationSchema } from './accounts/selection.js';
import { sharedTenantDatabaseResolver, type TenantDatabaseResolver } from './tenant/database.js';

import {
  EmailAlreadyRegisteredError,
  registerBodySchema,
  registerOrganizationOwner,
} from './auth/register.js';
import { InvalidCredentialsError, loginBodySchema, loginUser } from './auth/login.js';
import { signJwt, type TenantContext } from './auth/jwt.js';
import {
  GoogleAuthenticationUnavailableError,
  GooglePasswordRequiredError,
  GoogleRegistrationRequiredError,
  InvalidGoogleCredentialError,
  googleLoginBodySchema,
  loginWithGoogleIdentity,
  verifyGoogleCredential,
  type GoogleIdentity,
} from './auth/google.js';
import {
  forgotPasswordBodySchema,
  resetPasswordBodySchema,
  type PasswordRecovery,
} from './auth/password-recovery.js';
import {
  createAuthMiddleware,
  createRequireOwnerMiddleware,
  getTenantContext,
} from './auth/middleware.js';
import {
  listAuditLogs,
  listAuditLogsQuerySchema,
  type AuditLogDatabase,
} from './audit/audit-log.js';
import {
  assignProfessionalToService,
  assignServiceParamsSchema,
  createProfessional,
  createProfessionalSchema,
  createService,
  createServiceSchema,
  listProfessionals,
  listServices,
  NotFoundError,
  unassignProfessionalFromService,
  updateProfessional,
  updateProfessionalSchema,
  updateService,
  updateServiceSchema,
  professionalIdParamsSchema,
  serviceIdParamsSchema,
  type CatalogDatabase,
} from './catalog/catalog.js';
import {
  createWorkSchedule,
  createWorkScheduleSchema,
  deleteWorkSchedule,
  deleteWorkScheduleParamsSchema,
  listWorkSchedules,
  NotFoundError as ScheduleNotFoundError,
  professionalParamsSchema,
  ScheduleConflictError,
  type WorkScheduleDatabase,
} from './schedule/work-schedule.js';
import {
  availabilityQuerySchema,
  getAvailability,
  InactiveResourceError,
  NotFoundError as AvailabilityNotFoundError,
  ServiceNotProvidedByProfessionalError,
  type AvailabilityDatabase,
} from './schedule/availability.js';
import {
  createCustomer,
  createCustomerSchema,
  customerParamsSchema,
  listCustomers,
  listCustomersQuerySchema,
  updateCustomer,
  updateCustomerSchema,
  type CustomerDatabase,
} from './appointment/customer.js';
import {
  appointmentParamsSchema,
  cancelAppointment,
  createAppointment,
  createAppointmentSchema,
  listAppointments,
  listAppointmentsQuerySchema,
  AppointmentConflictError,
  AppointmentInPastError,
  AppointmentNotFoundError,
  AppointmentOutsideWorkScheduleError,
  CustomerNotFoundError,
  ProfessionalNotFoundError,
  ServiceNotFoundError,
  type AppointmentDatabase,
} from './appointment/appointment.js';

type AppDependencies = {
  corsOrigin?: boolean | string[];
  /** Quantidade de proxies confiáveis à frente da API; define o IP usado no limite de tentativas. */
  trustProxy?: number;
  /** Tentativas por minuto e por IP nas rotas públicas de autenticação. */
  authRateLimit?: number;
  selectOrganization?: ReturnType<typeof createAccountsAuth>['selectOrganization'];
  listOrganizations?: ReturnType<typeof createAccountsAuth>['listOrganizations'];
  getCurrentOrganization?: (context: TenantContext) => Promise<{ id: string; name: string }>;
  authorizeTenantContext?: (context: TenantContext) => Promise<void>;
  tenantDatabaseResolver?: TenantDatabaseResolver;
  registerOrganizationOwner?: typeof registerOrganizationOwner;
  loginUser?: (
    input: Parameters<typeof loginUser>[0],
    secret: string,
  ) => ReturnType<typeof loginUser>;
  /** Ausente quando não há provedor de e-mail ou endereço do site configurado. */
  passwordRecovery?: PasswordRecovery;
  googleClientId?: string;
  verifyGoogleCredential?: typeof verifyGoogleCredential;
  loginWithGoogle?: (
    identity: GoogleIdentity,
    secret: string,
    password?: string,
  ) => ReturnType<typeof loginWithGoogleIdentity>;
  jwtSecret?: string;
  catalogDatabase?: CatalogDatabase;
  createService?: typeof createService;
  listServices?: typeof listServices;
  createProfessional?: typeof createProfessional;
  listProfessionals?: typeof listProfessionals;
  assignProfessionalToService?: typeof assignProfessionalToService;
  workScheduleDatabase?: WorkScheduleDatabase;
  createWorkSchedule?: typeof createWorkSchedule;
  listWorkSchedules?: typeof listWorkSchedules;
  deleteWorkSchedule?: typeof deleteWorkSchedule;
  availabilityDatabase?: AvailabilityDatabase;
  getAvailability?: typeof getAvailability;
  customerDatabase?: CustomerDatabase;
  createCustomer?: typeof createCustomer;
  updateCustomer?: typeof updateCustomer;
  listCustomers?: typeof listCustomers;
  appointmentDatabase?: AppointmentDatabase;
  createAppointment?: typeof createAppointment;
  cancelAppointment?: typeof cancelAppointment;
  listAppointments?: typeof listAppointments;
  auditLogDatabase?: AuditLogDatabase;
};

export function buildApp(dependencies: AppDependencies = {}) {
  const trustedProxies = dependencies.trustProxy ?? 0;
  const app = Fastify({
    logger: true,
    trustProxy: (_address, hop) => hop < trustedProxies,
  });
  const tenantDatabases = dependencies.tenantDatabaseResolver ?? sharedTenantDatabaseResolver;
  const resolveDatabase = (request: FastifyRequest) =>
    tenantDatabases.resolve(getTenantContext(request));
  // Autor registrado no histórico: vem da sessão validada, nunca do corpo da requisição.
  const getActor = (request: FastifyRequest) =>
    request.user && { id: request.user.id, name: request.user.name };
  const registerOwner = dependencies.registerOrganizationOwner ?? registerOrganizationOwner;
  const login = dependencies.loginUser ?? loginUser;
  const loginWithGoogle =
    dependencies.loginWithGoogle ??
    ((identity: GoogleIdentity, secret: string, password?: string) =>
      loginWithGoogleIdentity(identity, secret, undefined, password));
  const verifyGoogle = dependencies.verifyGoogleCredential ?? verifyGoogleCredential;
  const googleClientId = dependencies.googleClientId ?? process.env.GOOGLE_CLIENT_ID;
  const jwtSecret =
    dependencies.jwtSecret ?? process.env.JWT_SECRET ?? 'agendapro-dev-secret-change-in-production';
  const authenticate = createAuthMiddleware(jwtSecret, dependencies.authorizeTenantContext);
  const requireAuth = authenticate;
  const requireOwner = createRequireOwnerMiddleware(jwtSecret, dependencies.authorizeTenantContext);

  const catalogDb = dependencies.catalogDatabase;
  const svcCreateService = dependencies.createService ?? createService;
  const svcListServices = dependencies.listServices ?? listServices;
  const svcCreateProfessional = dependencies.createProfessional ?? createProfessional;
  const svcListProfessionals = dependencies.listProfessionals ?? listProfessionals;
  const svcAssignProfessional =
    dependencies.assignProfessionalToService ?? assignProfessionalToService;

  const workScheduleDb = dependencies.workScheduleDatabase;
  const svcCreateWorkSchedule = dependencies.createWorkSchedule ?? createWorkSchedule;
  const svcListWorkSchedules = dependencies.listWorkSchedules ?? listWorkSchedules;
  const svcDeleteWorkSchedule = dependencies.deleteWorkSchedule ?? deleteWorkSchedule;

  const availabilityDb = dependencies.availabilityDatabase;
  const svcGetAvailability = dependencies.getAvailability ?? getAvailability;

  const customerDb = dependencies.customerDatabase;
  const svcCreateCustomer = dependencies.createCustomer ?? createCustomer;
  const svcUpdateCustomer = dependencies.updateCustomer ?? updateCustomer;
  const svcListCustomers = dependencies.listCustomers ?? listCustomers;

  const appointmentDb = dependencies.appointmentDatabase;
  const svcCreateAppointment = dependencies.createAppointment ?? createAppointment;
  const svcCancelAppointment = dependencies.cancelAppointment ?? cancelAppointment;
  const svcListAppointments = dependencies.listAppointments ?? listAppointments;

  app.register(cors, {
    origin: dependencies.corsOrigin ?? true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    // Erros próprios da aplicação declaram o status; os demais podem conter SQL, caminhos ou dados.
    if (status < 500 || status === 503) return reply.code(status).send(error);
    request.log.error(error);
    return reply.code(500).send({ message: 'Erro interno. Tente novamente em instantes.' });
  });

  app.register(rateLimit, { global: false });
  let checkAuthLimit: ReturnType<typeof app.rateLimit>;
  app.after(() => {
    checkAuthLimit = app.rateLimit({
      max: dependencies.authRateLimit ?? 10,
      timeWindow: '1 minute',
      errorResponseBuilder: () =>
        Object.assign(new Error('Muitas tentativas. Aguarde um minuto e tente novamente.'), {
          statusCode: 429,
        }),
    });
  });
  // O plugin só fica disponível no carregamento; as rotas abaixo são declaradas antes disso.
  const limitAuthAttempts = {
    onRequest: (request: FastifyRequest, reply: FastifyReply) =>
      checkAuthLimit.call(app, request, reply),
  };

  app.get('/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  app.post('/auth/login', limitAuthAttempts, async (request, reply) => {
    const parsedBody = loginBodySchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de login inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    try {
      const result = await login(parsedBody.data, jwtSecret);

      return reply.code(200).send(result);
    } catch (error) {
      if (error instanceof TenantSelectionRequiredError)
        return reply.code(200).send(error.selection);
      if (error instanceof InvalidCredentialsError) {
        return reply.code(401).send({ message: error.message });
      }

      throw error;
    }
  });

  const recoveryUnavailable = {
    message: 'Recuperação de senha indisponível. Fale com o administrador do sistema.',
  };

  app.post('/auth/forgot-password', limitAuthAttempts, async (request, reply) => {
    if (!dependencies.passwordRecovery) return reply.code(503).send(recoveryUnavailable);
    const parsedBody = forgotPasswordBodySchema.safeParse(request.body);
    if (!parsedBody.success) return reply.code(400).send({ message: 'Informe um e-mail válido.' });

    await dependencies.passwordRecovery.request(parsedBody.data.email, jwtSecret, (code) =>
      request.log.error({ code }, 'E-mail de recuperação de senha não enviado'),
    );
    return reply.code(202).send({
      message:
        'Se houver uma conta com este e-mail, enviaremos um link para criar uma nova senha. Confira também o spam.',
    });
  });

  app.post('/auth/reset-password', limitAuthAttempts, async (request, reply) => {
    if (!dependencies.passwordRecovery) return reply.code(503).send(recoveryUnavailable);
    const parsedBody = resetPasswordBodySchema.safeParse(request.body);
    if (!parsedBody.success)
      return reply.code(400).send({ message: 'A senha deve ter de 8 a 72 caracteres.' });

    await dependencies.passwordRecovery.reset(parsedBody.data, jwtSecret);
    return reply.code(204).send();
  });

  app.post('/auth/google', limitAuthAttempts, async (request, reply) => {
    const parsedBody = googleLoginBodySchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Credencial do Google inválida.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    try {
      const identity = await verifyGoogle(parsedBody.data.credential, googleClientId);
      const result = await loginWithGoogle(identity, jwtSecret, parsedBody.data.password);
      return reply.code(200).send(result);
    } catch (error) {
      if (error instanceof TenantSelectionRequiredError)
        return reply.code(200).send(error.selection);
      if (error instanceof GoogleRegistrationRequiredError) {
        return reply.code(200).send({
          status: 'registration_required',
          profile: { email: error.identity.email, name: error.identity.name ?? '' },
        });
      }
      if (error instanceof GooglePasswordRequiredError) {
        return reply.code(200).send({ status: 'password_required', message: error.message });
      }
      if (error instanceof GoogleAuthenticationUnavailableError) {
        return reply.code(503).send({ message: error.message });
      }

      if (error instanceof InvalidGoogleCredentialError) {
        app.log.warn({ reason: 'invalid_google_credential' }, 'Google sign-in rejected');
        return reply.code(401).send({
          message:
            'Não foi possível autenticar com Google ou encontrar uma conta AgendaPro para este e-mail.',
        });
      }

      if (error instanceof InvalidCredentialsError) {
        app.log.warn(
          { reason: 'no_matching_account_or_google_link_conflict' },
          'Google sign-in rejected',
        );
        if (parsedBody.data.password) return reply.code(401).send({ message: 'Senha incorreta.' });
        return reply.code(401).send({
          message:
            'Não foi possível autenticar com Google ou encontrar uma conta AgendaPro para este e-mail.',
        });
      }

      throw error;
    }
  });

  app.post('/auth/select-organization', limitAuthAttempts, async (request, reply) => {
    const parsed = selectOrganizationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: 'Seleção de empresa inválida.' });
    if (!dependencies.selectOrganization)
      return reply.code(404).send({ message: 'Seleção de empresa indisponível neste modo.' });
    try {
      return reply.code(200).send(await dependencies.selectOrganization(parsed.data, jwtSecret));
    } catch (error) {
      if (error instanceof InvalidCredentialsError)
        return reply.code(401).send({ message: 'Seleção inválida ou expirada. Entre novamente.' });
      throw error;
    }
  });

  app.get('/auth/me', { preHandler: authenticate }, async (request, reply) => {
    return reply.code(200).send({
      user: request.user,
      ...(dependencies.getCurrentOrganization
        ? { organization: await dependencies.getCurrentOrganization(getTenantContext(request)) }
        : {}),
      ...(dependencies.listOrganizations ? { canSwitchOrganization: true } : {}),
    });
  });

  app.get('/auth/organizations', { preHandler: authenticate }, async (request, reply) => {
    if (!dependencies.listOrganizations)
      return reply.code(404).send({ message: 'Troca de empresa indisponível neste modo.' });
    try {
      return reply
        .code(200)
        .send(await dependencies.listOrganizations(getTenantContext(request).userId, jwtSecret));
    } catch (error) {
      if (error instanceof InvalidCredentialsError)
        return reply.code(401).send({ message: 'Entre novamente para escolher uma empresa.' });
      throw error;
    }
  });

  app.get('/me', { preHandler: requireAuth }, async (request, reply) => {
    const tenantContext = getTenantContext(request);

    return reply.code(200).send({
      userId: tenantContext.userId,
      organizationId: tenantContext.organizationId,
      role: tenantContext.role,
      user: request.user,
      organization: {
        id: tenantContext.organizationId,
      },
    });
  });

  app.get('/owner-area', { preHandler: requireOwner }, async (request, reply) => {
    const tenantContext = getTenantContext(request);

    return reply.code(200).send({
      message: 'Acesso permitido à área do proprietário.',
      tenantContext,
      role: tenantContext.role,
      organizationId: tenantContext.organizationId,
    });
  });

  app.post('/auth/register', limitAuthAttempts, async (request, reply) => {
    const parsedBody = registerBodySchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de cadastro inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    try {
      const identity = parsedBody.data.googleCredential
        ? await verifyGoogle(parsedBody.data.googleCredential, googleClientId)
        : undefined;
      const registration = identity
        ? await registerOwner({ ...parsedBody.data, email: identity.email }, identity)
        : await registerOwner(parsedBody.data);

      return reply.code(201).send(
        identity
          ? {
              ...registration,
              token: signJwt(registration.user, jwtSecret),
              ...(dependencies.listOrganizations ? { canSwitchOrganization: true } : {}),
            }
          : registration,
      );
    } catch (error) {
      if (error instanceof GoogleAuthenticationUnavailableError) {
        return reply.code(503).send({ message: error.message });
      }
      if (error instanceof InvalidGoogleCredentialError) {
        return reply.code(401).send({
          message: 'Seu acesso Google expirou ou é inválido. Entre com Google novamente.',
        });
      }
      if (error instanceof EmailAlreadyRegisteredError) {
        return reply.code(409).send({ message: error.message });
      }

      throw error;
    }
  });

  app.post('/services', { preHandler: requireOwner }, async (request, reply) => {
    const parsedBody = createServiceSchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de serviço inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);
    const service = await svcCreateService(
      parsedBody.data,
      tenantContext.organizationId,
      catalogDb ?? (await resolveDatabase(request)),
      getActor(request),
    );

    return reply.code(201).send({ service, ...service });
  });

  app.patch('/services/:serviceId', { preHandler: requireOwner }, async (request, reply) => {
    const parsedParams = serviceIdParamsSchema.safeParse(request.params);

    if (!parsedParams.success) {
      return reply.code(400).send({
        message: 'Parâmetros de rota inválidos.',
        issues: parsedParams.error.flatten().fieldErrors,
      });
    }

    const parsedBody = updateServiceSchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de serviço inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    try {
      const service = await updateService(
        parsedParams.data.serviceId,
        parsedBody.data,
        getTenantContext(request).organizationId,
        catalogDb ?? (await resolveDatabase(request)),
        getActor(request),
      );

      return reply.code(200).send({ service });
    } catch (error) {
      if (error instanceof NotFoundError) {
        return reply.code(404).send({ message: error.message });
      }

      throw error;
    }
  });

  app.get('/services', { preHandler: requireAuth }, async (request, reply) => {
    const tenantContext = getTenantContext(request);
    const services = await svcListServices(
      tenantContext.organizationId,
      catalogDb ?? (await resolveDatabase(request)),
    );

    return reply.code(200).send({ services });
  });

  app.post('/professionals', { preHandler: requireOwner }, async (request, reply) => {
    const parsedBody = createProfessionalSchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de profissional inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);
    const professional = await svcCreateProfessional(
      parsedBody.data,
      tenantContext.organizationId,
      catalogDb ?? (await resolveDatabase(request)),
      getActor(request),
    );

    return reply.code(201).send({ professional, ...professional });
  });

  app.patch(
    '/professionals/:professionalId',
    { preHandler: requireOwner },
    async (request, reply) => {
      const parsedParams = professionalIdParamsSchema.safeParse(request.params);

      if (!parsedParams.success) {
        return reply.code(400).send({
          message: 'Parâmetros de rota inválidos.',
          issues: parsedParams.error.flatten().fieldErrors,
        });
      }

      const parsedBody = updateProfessionalSchema.safeParse(request.body);

      if (!parsedBody.success) {
        return reply.code(400).send({
          message: 'Dados de profissional inválidos.',
          issues: parsedBody.error.flatten().fieldErrors,
        });
      }

      try {
        const professional = await updateProfessional(
          parsedParams.data.professionalId,
          parsedBody.data,
          getTenantContext(request).organizationId,
          catalogDb ?? (await resolveDatabase(request)),
          getActor(request),
        );

        return reply.code(200).send({ professional });
      } catch (error) {
        if (error instanceof NotFoundError) {
          return reply.code(404).send({ message: error.message });
        }

        throw error;
      }
    },
  );

  app.get('/professionals', { preHandler: requireAuth }, async (request, reply) => {
    const tenantContext = getTenantContext(request);
    const professionals = await svcListProfessionals(
      tenantContext.organizationId,
      catalogDb ?? (await resolveDatabase(request)),
    );

    return reply.code(200).send({ professionals });
  });

  app.post(
    '/professionals/:professionalId/services/:serviceId',
    { preHandler: requireOwner },
    async (request, reply) => {
      const parsedParams = assignServiceParamsSchema.safeParse(request.params);

      if (!parsedParams.success) {
        return reply.code(400).send({
          message: 'Parâmetros de rota inválidos.',
          issues: parsedParams.error.flatten().fieldErrors,
        });
      }

      const tenantContext = getTenantContext(request);

      try {
        const result = await svcAssignProfessional(
          parsedParams.data.professionalId,
          parsedParams.data.serviceId,
          tenantContext.organizationId,
          catalogDb ?? (await resolveDatabase(request)),
          getActor(request),
        );

        return reply.code(201).send({
          message: 'Profissional vinculado ao serviço com sucesso.',
          professionalId: result.professionalService.professionalId,
          serviceId: result.professionalService.serviceId,
          professionalService: result.professionalService,
        });
      } catch (error) {
        if (error instanceof NotFoundError) {
          return reply.code(404).send({ message: error.message });
        }

        throw error;
      }
    },
  );

  app.delete(
    '/professionals/:professionalId/services/:serviceId',
    { preHandler: requireOwner },
    async (request, reply) => {
      const parsedParams = assignServiceParamsSchema.safeParse(request.params);

      if (!parsedParams.success) {
        return reply.code(400).send({
          message: 'Parâmetros de rota inválidos.',
          issues: parsedParams.error.flatten().fieldErrors,
        });
      }

      try {
        await unassignProfessionalFromService(
          parsedParams.data.professionalId,
          parsedParams.data.serviceId,
          getTenantContext(request).organizationId,
          catalogDb ?? (await resolveDatabase(request)),
          getActor(request),
        );

        return reply.code(200).send({ message: 'Serviço desvinculado do profissional.' });
      } catch (error) {
        if (error instanceof NotFoundError) {
          return reply.code(404).send({ message: error.message });
        }

        throw error;
      }
    },
  );

  app.post(
    '/professionals/:professionalId/work-schedules',
    { preHandler: requireOwner },
    async (request, reply) => {
      const parsedParams = professionalParamsSchema.safeParse(request.params);

      if (!parsedParams.success) {
        return reply.code(400).send({
          message: 'Parâmetros de rota inválidos.',
          issues: parsedParams.error.flatten().fieldErrors,
        });
      }

      const parsedBody = createWorkScheduleSchema.safeParse(request.body);

      if (!parsedBody.success) {
        return reply.code(400).send({
          message: 'Dados de horário de trabalho inválidos.',
          issues: parsedBody.error.flatten().fieldErrors,
        });
      }

      const tenantContext = getTenantContext(request);

      try {
        const schedule = await svcCreateWorkSchedule(
          parsedBody.data,
          parsedParams.data.professionalId,
          tenantContext.organizationId,
          workScheduleDb ?? (await resolveDatabase(request)),
          getActor(request),
        );

        return reply.code(201).send({ schedule, ...schedule });
      } catch (error) {
        if (error instanceof ScheduleNotFoundError) {
          return reply.code(404).send({ message: error.message });
        }

        if (error instanceof ScheduleConflictError) {
          return reply.code(409).send({ message: error.message });
        }

        throw error;
      }
    },
  );

  app.get(
    '/professionals/:professionalId/work-schedules',
    { preHandler: requireOwner },
    async (request, reply) => {
      const parsedParams = professionalParamsSchema.safeParse(request.params);

      if (!parsedParams.success) {
        return reply.code(400).send({
          message: 'Parâmetros de rota inválidos.',
          issues: parsedParams.error.flatten().fieldErrors,
        });
      }

      const tenantContext = getTenantContext(request);

      try {
        const schedules = await svcListWorkSchedules(
          parsedParams.data.professionalId,
          tenantContext.organizationId,
          workScheduleDb ?? (await resolveDatabase(request)),
        );

        return reply.code(200).send({ schedules, workSchedules: schedules });
      } catch (error) {
        if (error instanceof ScheduleNotFoundError) {
          return reply.code(404).send({ message: error.message });
        }

        throw error;
      }
    },
  );

  app.delete('/work-schedules/:id', { preHandler: requireOwner }, async (request, reply) => {
    const parsedParams = deleteWorkScheduleParamsSchema.safeParse(request.params);

    if (!parsedParams.success) {
      return reply.code(400).send({
        message: 'Parâmetros de rota inválidos.',
        issues: parsedParams.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);

    try {
      await svcDeleteWorkSchedule(
        parsedParams.data.id,
        tenantContext.organizationId,
        workScheduleDb ?? (await resolveDatabase(request)),
        getActor(request),
      );

      return reply.code(200).send({
        message: 'Horário de trabalho removido com sucesso.',
        id: parsedParams.data.id,
      });
    } catch (error) {
      if (error instanceof ScheduleNotFoundError) {
        return reply.code(404).send({ message: error.message });
      }

      throw error;
    }
  });

  app.get('/availability', { preHandler: requireAuth }, async (request, reply) => {
    const parsedQuery = availabilityQuerySchema.safeParse(request.query);

    if (!parsedQuery.success) {
      return reply.code(400).send({
        message: 'Parâmetros de consulta inválidos.',
        issues: parsedQuery.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);

    try {
      const availability = await svcGetAvailability(
        parsedQuery.data,
        tenantContext.organizationId,
        availabilityDb ?? (await resolveDatabase(request)),
      );

      return reply.code(200).send(availability);
    } catch (error) {
      if (
        error instanceof AvailabilityNotFoundError ||
        (error as Error)?.name === 'NotFoundError'
      ) {
        return reply.code(404).send({ message: (error as Error).message });
      }

      if (
        error instanceof ServiceNotProvidedByProfessionalError ||
        error instanceof InactiveResourceError
      ) {
        return reply.code(400).send({ message: error.message });
      }

      throw error;
    }
  });

  app.post('/customers', { preHandler: requireAuth }, async (request, reply) => {
    const parsedBody = createCustomerSchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de cliente inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);
    const customer = await svcCreateCustomer(
      parsedBody.data,
      tenantContext.organizationId,
      customerDb ?? (await resolveDatabase(request)),
      getActor(request),
    );

    return reply.code(201).send({ customer, ...customer });
  });

  app.get('/customers', { preHandler: requireAuth }, async (request, reply) => {
    const parsedQuery = listCustomersQuerySchema.safeParse(request.query);

    if (!parsedQuery.success) {
      return reply.code(400).send({
        message: 'Parâmetros de consulta inválidos.',
        issues: parsedQuery.error.flatten().fieldErrors,
      });
    }

    const searchTerm = (parsedQuery.data.search ?? parsedQuery.data.q)?.trim();
    const tenantContext = getTenantContext(request);
    const customers = await svcListCustomers(
      tenantContext.organizationId,
      searchTerm ? { search: searchTerm } : undefined,
      customerDb ?? (await resolveDatabase(request)),
    );

    return reply.code(200).send({ customers });
  });

  app.patch('/customers/:id', { preHandler: requireAuth }, async (request, reply) => {
    const parsedParams = customerParamsSchema.safeParse(request.params);

    if (!parsedParams.success) {
      return reply.code(400).send({
        message: 'Parâmetros de rota inválidos.',
        issues: parsedParams.error.flatten().fieldErrors,
      });
    }

    const parsedBody = updateCustomerSchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de cliente inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);

    try {
      const customer = await svcUpdateCustomer(
        parsedParams.data.id,
        parsedBody.data,
        tenantContext.organizationId,
        customerDb ?? (await resolveDatabase(request)),
        getActor(request),
      );

      return reply.code(200).send({
        message: 'Cliente atualizado com sucesso.',
        customer,
        ...customer,
      });
    } catch (error) {
      if (error instanceof CustomerNotFoundError) {
        return reply.code(404).send({ message: error.message });
      }

      throw error;
    }
  });

  app.post('/appointments', { preHandler: requireAuth }, async (request, reply) => {
    const parsedBody = createAppointmentSchema.safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        message: 'Dados de reserva inválidos.',
        issues: parsedBody.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);

    try {
      const appointment = await svcCreateAppointment(
        parsedBody.data,
        tenantContext.organizationId,
        appointmentDb ?? (await resolveDatabase(request)),
        getActor(request),
      );

      return reply.code(201).send({ appointment, ...appointment });
    } catch (error) {
      if (
        error instanceof CustomerNotFoundError ||
        error instanceof ProfessionalNotFoundError ||
        error instanceof ServiceNotFoundError
      ) {
        return reply.code(404).send({ message: error.message });
      }

      if (
        error instanceof ServiceNotProvidedByProfessionalError ||
        error instanceof InactiveResourceError ||
        error instanceof AppointmentOutsideWorkScheduleError ||
        error instanceof AppointmentInPastError
      ) {
        return reply.code(400).send({ message: error.message });
      }

      if (error instanceof AppointmentConflictError) {
        return reply.code(409).send({ message: error.message });
      }

      throw error;
    }
  });

  app.get('/appointments', { preHandler: requireAuth }, async (request, reply) => {
    const parsedQuery = listAppointmentsQuerySchema.safeParse(request.query);

    if (!parsedQuery.success) {
      return reply.code(400).send({
        message: 'Parâmetros de consulta inválidos.',
        issues: parsedQuery.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);
    const appointments = await svcListAppointments(
      tenantContext.organizationId,
      parsedQuery.data,
      appointmentDb ?? (await resolveDatabase(request)),
    );

    return reply.code(200).send({ appointments });
  });

  const handleCancelAppointment = async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedParams = appointmentParamsSchema.safeParse(request.params);

    if (!parsedParams.success) {
      return reply.code(400).send({
        message: 'Parâmetros de rota inválidos.',
        issues: parsedParams.error.flatten().fieldErrors,
      });
    }

    const tenantContext = getTenantContext(request);

    try {
      const appointment = await svcCancelAppointment(
        parsedParams.data.id,
        tenantContext.organizationId,
        appointmentDb ?? (await resolveDatabase(request)),
        getActor(request),
      );

      return reply.code(200).send({
        message: 'Reserva cancelada com sucesso.',
        appointment,
        ...appointment,
      });
    } catch (error) {
      if (error instanceof AppointmentNotFoundError) {
        return reply.code(404).send({ message: error.message });
      }

      throw error;
    }
  };

  app.patch('/appointments/:id/cancel', { preHandler: requireAuth }, handleCancelAppointment);
  app.post('/appointments/:id/cancel', { preHandler: requireAuth }, handleCancelAppointment);
  app.delete('/appointments/:id', { preHandler: requireAuth }, handleCancelAppointment);

  app.get('/audit-logs', { preHandler: requireOwner }, async (request, reply) => {
    const parsedQuery = listAuditLogsQuerySchema.safeParse(request.query);

    if (!parsedQuery.success) {
      return reply.code(400).send({
        message: 'Parâmetros de consulta inválidos.',
        issues: parsedQuery.error.flatten().fieldErrors,
      });
    }

    return reply
      .code(200)
      .send(
        await listAuditLogs(
          getTenantContext(request).organizationId,
          parsedQuery.data,
          dependencies.auditLogDatabase ?? (await resolveDatabase(request)),
        ),
      );
  });

  return app;
}
