import { createContext } from 'react';
import type {
  PasswordLoginResponse,
  OrganizationSelection,
  Organization,
  AuthRegisterResponse,
  GoogleLoginResponse,
  User,
} from '../types/api.js';

export interface AuthContextType {
  user: User | null;
  organization: Organization | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  selection: OrganizationSelection | null;
  canSwitchOrganization: boolean;
  sessionVersion: number;
  /** Motivo de o usuário ter voltado ao login sem pedir (sessão expirada). */
  sessionNotice: string | null;
  /** A sessão salva não pôde ser conferida por falta de conexão. */
  isOffline: boolean;
  retrySession: () => Promise<void>;
  selectOrganization: (id: string) => Promise<void>;
  beginOrganizationSwitch: () => Promise<void>;
  cancelSelection: () => void;
  login: (credentials: { email: string; password: string }) => Promise<PasswordLoginResponse>;
  loginWithGoogle: (credential: string, password?: string) => Promise<GoogleLoginResponse>;
  register: (data: {
    organizationName: string;
    name: string;
    email: string;
    password: string;
    googleCredential?: string;
  }) => Promise<AuthRegisterResponse>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);
