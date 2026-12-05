import type {
  EventSettings,
  GovernancePlan,
  Mission,
  Participant,
  Startup,
  UserRole,
} from '../../../src/types';

export const ALLOWED_ADMIN_USER_ROLES: ReadonlySet<string> = new Set([
  'PARTICIPANT',
  'STARTUP',
  'ADMIN',
]);

export const ALLOWED_ADMIN_USER_STATUSES: ReadonlySet<string> = new Set([
  'Ativo',
  'Pendente',
  'Inativo',
  'Desclassificado',
]);

export const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_ADMIN_USER_PASSWORD_LENGTH = 8;
export const MIN_MISSION_TIMER_MINUTES_CFG = 1;
export const MAX_MISSION_TIMER_MINUTES_CFG = 30;

export function normalizeAdminUserRoleValue(raw: unknown): UserRole | null {
  const upper = String(raw || '').trim().toUpperCase();
  return ALLOWED_ADMIN_USER_ROLES.has(upper) ? (upper as UserRole) : null;
}

export function computeUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface CreateStartupInput {
  name: string;
  shortName?: string;
  tagline?: string;
  description?: string;
  category?: string;
  solutionPresentation?: string;
  boothNumber?: string;
  logoText?: string;
  availablePoints?: number;
  active?: boolean;
  isConfigurableGuest?: boolean;
  website?: string | null;
}

export interface UpdateStartupInput {
  name?: string;
  shortName?: string;
  tagline?: string;
  description?: string;
  category?: string;
  solutionPresentation?: string;
  boothNumber?: string;
  logoText?: string;
  availablePoints?: number;
  active?: boolean;
}

export type RepoResult<T> =
  | { ok: true; httpStatus: number; data: T }
  | { ok: false; httpStatus: number; error: string; code?: string };

export interface UpdateEventSettingsInput {
  eventName?: string;
  dates?: string;
  location?: string;
  city?: string;
  description?: string;
  activePeriod?: string;
  scoringRules?: EventSettings['scoringRules'];
  tieBreakerCriteria?: EventSettings['tieBreakerCriteria'];
  rewardsEnabled?: boolean;
  rewardsDescription?: string;
  defaultMissionTimerMinutes?: number;
}

export interface UpdateGovernancePlanInput {
  name?: string;
  objective?: string;
  description?: string;
  responsible?: string;
  indicators?: string;
  status?: GovernancePlan['status'];
  relatedDocuments?: GovernancePlan['relatedDocuments'];
}

export interface CreateAdminUserInput {
  name?: string;
  nickname?: string;
  email?: string;
  phone?: string | null;
  role?: string;
  startupId?: string | null;
  status?: string;
  password?: string;
}

export interface UpdateAdminUserInput {
  name?: string;
  nickname?: string;
  email?: string;
  phone?: string | null;
  role?: string;
  startupId?: string | null;
  status?: string;
  password?: string;
}

export interface CatalogAdminRepository {
  readonly driver: 'sqlite' | 'postgres';

  // Startups
  listStartups(includeInactive: boolean): Promise<Startup[]>;
  createStartup(input: CreateStartupInput): Promise<Startup>;
  updateStartup(id: string, input: UpdateStartupInput): Promise<RepoResult<Startup[]>>;
  toggleStartupActive(id: string): Promise<RepoResult<Startup[]>>;
  deleteStartup(id: string): Promise<RepoResult<Startup[]>>;

  // Catálogo de Missões (listagem e ativação/inativação)
  listAllMissions(): Promise<Mission[]>;
  listActiveMissions(): Promise<Mission[]>;
  toggleMissionActive(id: string): Promise<RepoResult<Mission[]>>;

  // Configurações do Evento
  getEventSettings(): Promise<EventSettings | null>;
  updateEventSettings(
    input: UpdateEventSettingsInput,
    nowMs?: number
  ): Promise<RepoResult<EventSettings>>;

  // Governança
  listGovernancePlans(): Promise<GovernancePlan[]>;
  updateGovernancePlan(
    id: string,
    input: UpdateGovernancePlanInput
  ): Promise<RepoResult<GovernancePlan[]>>;

  // Usuários Administrativos
  listAdminUsers(roleFilter: UserRole | null): Promise<Participant[]>;
  createAdminUser(input: CreateAdminUserInput): Promise<RepoResult<Participant>>;
  updateAdminUser(
    id: string,
    actorUserId: string | undefined,
    input: UpdateAdminUserInput
  ): Promise<RepoResult<Participant>>;
  deleteAdminUser(
    id: string,
    actorUserId: string | undefined
  ): Promise<RepoResult<{ deleted: true; id: string }>>;
}
