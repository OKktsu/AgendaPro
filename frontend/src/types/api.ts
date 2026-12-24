export type UserRole = 'OWNER' | 'STAFF';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  organizationId: string;
}

export interface Organization {
  id: string;
  name: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthLoginResponse {
  organization?: Organization;
  canSwitchOrganization?: boolean;
  token: string;
  user: User;
}

export interface OrganizationSelection {
  status: 'organization_selection_required';
  selectionToken: string;
  organizations: Array<{ id: string; name: string; role: UserRole }>;
}

export type PasswordLoginResponse = AuthLoginResponse | OrganizationSelection;

export type GoogleLoginResponse =
  | AuthLoginResponse
  | OrganizationSelection
  | {
      status: 'registration_required';
      profile: { email: string; name: string };
    }
  | { status: 'password_required'; message: string };

export interface AuthRegisterResponse {
  canSwitchOrganization?: boolean;
  token?: string;
  organization: Organization;
  user: User;
}

export interface AuthMeResponse {
  organization?: Organization;
  canSwitchOrganization?: boolean;
  user: User;
}

export interface Service {
  id: string;
  organizationId: string;
  name: string;
  durationMinutes: number;
  priceInCents: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateServiceInput {
  name: string;
  durationMinutes: number;
  priceInCents: number;
  active?: boolean;
}

export type UpdateServiceInput = Partial<CreateServiceInput>;

export interface ProfessionalServiceRelation {
  professionalId: string;
  serviceId: string;
  createdAt?: string;
  service?: Service | null;
}

export interface Professional {
  id: string;
  organizationId: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfessionalWithServices extends Professional {
  services?: ProfessionalServiceRelation[];
}

export interface CreateProfessionalInput {
  name: string;
  active?: boolean;
}

export type UpdateProfessionalInput = Partial<CreateProfessionalInput>;

export type Weekday =
  'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';

export interface WorkSchedule {
  id: string;
  professionalId: string;
  weekday: Weekday;
  startTime: string;
  endTime: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWorkScheduleInput {
  weekday: Weekday;
  startTime: string;
  endTime: string;
}

export interface Customer {
  id: string;
  organizationId: string;
  name: string;
  phone: string;
  email: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerInput {
  name: string;
  phone: string;
  email?: string | null;
}

export interface UpdateCustomerInput {
  name?: string;
  phone?: string;
  email?: string | null;
}

export type AppointmentStatus = 'SCHEDULED' | 'CANCELLED';

export interface Appointment {
  id: string;
  organizationId: string;
  customerId: string;
  professionalId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  /** Preço no momento da reserva; não acompanha edições do serviço. */
  priceInCents: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppointmentInput {
  customerId: string;
  professionalId: string;
  serviceId: string;
  startsAt: string;
}

export interface AvailabilityResult {
  date: string;
  weekday: Weekday;
  timezone: string;
  professionalId: string;
  serviceId: string;
  serviceDurationMinutes: number;
  slots: string[];
  availableSlots: string[];
  worksOnDate: boolean;
}

export type AuditEntity = 'APPOINTMENT' | 'CUSTOMER' | 'SERVICE' | 'PROFESSIONAL';
export type AuditValue = string | number | boolean | null;

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  action: 'CREATED' | 'UPDATED' | 'CANCELLED';
  entity: AuditEntity;
  entityId: string;
  summary: string;
  changes: Array<{ field: string; from: AuditValue; to: AuditValue }>;
  createdAt: string;
}

export interface AuditLogPage {
  entries: AuditLogEntry[];
  nextCursor: string | null;
}

export interface ApiErrorResponse {
  message: string;
  issues?: Record<string, string[]>;
}
