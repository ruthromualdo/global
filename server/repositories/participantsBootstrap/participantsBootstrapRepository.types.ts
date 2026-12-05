import type { Participant } from '../../../src/types';
import type { AuthenticatedSession } from '../../security/authCrypto';

export type ParticipantsBootstrapResult<T> =
  | { ok: true; httpStatus: number; data: T }
  | { ok: false; httpStatus: number; code?: string; error: string };

export interface RegisterParticipantInput {
  name?: string;
  email?: string;
  phone?: string;
  password?: string;
  role?: string;
  privacyNoticeAccepted?: boolean;
  privacyNoticeVersion?: string;
  eventId?: string;
}

export interface RegisterParticipantData {
  token: string;
  expiresAt: number;
  user: Participant;
  message: string;
}

export interface UpdateProfileResultData {
  ok: true;
  participant: Participant;
  passwordChanged: boolean;
  message: string;
}

export interface ImageConsentPayload {
  authorized: boolean;
  updatedAt: string | null;
  version: string | null;
  currentVersion: string;
  consentText: string;
  optional: true;
  legalBasis: string;
  validationNote: string;
}

export interface UpdateImageConsentData {
  ok: true;
  authorized: boolean;
  updatedAt: string;
  version: string;
  message: string;
}

export interface HealthPayload {
  status: 'ok';
  engine: string;
  driver: 'sqlite' | 'postgres';
  rbac: string;
  hasConfiguredAdmin: boolean;
  timestamp: string;
}

export interface ParticipantsBootstrapRepository {
  readonly driver: 'sqlite' | 'postgres';

  getHealth(): Promise<HealthPayload>;
  getBootstrap(session: AuthenticatedSession | null): Promise<Record<string, unknown>>;

  registerParticipant(
    input: RegisterParticipantInput
  ): Promise<ParticipantsBootstrapResult<RegisterParticipantData>>;
  recoverPassword(email: string): Promise<{ message: string }>;

  listParticipants(): Promise<Participant[]>;
  getParticipantById(userId: string): Promise<Participant | null>;
  updateParticipantProfile(
    participantId: string,
    rawBody: Record<string, unknown>,
    options?: { allowAdminFields?: boolean }
  ): Promise<ParticipantsBootstrapResult<UpdateProfileResultData>>;

  getImageConsent(userId: string): Promise<ParticipantsBootstrapResult<ImageConsentPayload>>;
  updateImageConsent(
    userId: string,
    authorized: unknown
  ): Promise<ParticipantsBootstrapResult<UpdateImageConsentData>>;

  updateParticipantStatus(
    participantId: string,
    status: string,
    role?: string
  ): Promise<ParticipantsBootstrapResult<Participant[]>>;
}
