import type { Participant } from '../../../src/types';
import type { AuthenticatedSession, UserRole } from '../../security/authCrypto';

export const MIN_PASSWORD_LENGTH = 8;

export interface AuthUserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: string;
  passwordHash: string;
  participant: Participant;
}

export interface CreateSessionParams {
  userId: string;
  email: string;
  role: UserRole;
  ttlMs?: number;
  nowMs?: number;
}

export interface CreateSessionResult {
  token: string;
  expiresAt: number;
}

export interface ResetParticipantPasswordParams {
  adminId: string;
  participantId: string;
  newPassword: unknown;
  confirmPassword: unknown;
  minPasswordLength?: number;
}

export type ResetParticipantPasswordResult =
  | {
      ok: true;
      httpStatus: 200;
      participantId: string;
      sessionsRevoked: number;
      updatedAt: string;
      message: string;
    }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      error: string;
    };

export interface AuthRepository {
  readonly driver: 'sqlite' | 'postgres';
  createSession(params: CreateSessionParams): Promise<CreateSessionResult>;
  resolveSessionByRawToken(
    rawToken: string,
    nowMs?: number
  ): Promise<AuthenticatedSession | null>;
  revokeSessionByRawToken(rawToken: string): Promise<boolean>;
  revokeAllSessionsForUser(userId: string): Promise<number>;
  clearLegacyCurrentSessionFlag(): Promise<void>;
  findUserForAuthByEmail(cleanEmail: string): Promise<AuthUserRecord | null>;
  findUserForAuthById(userId: string): Promise<AuthUserRecord | null>;
  hasAdminAccount(): Promise<boolean>;
  countOtherActiveAdmins(excludeUserId: string): Promise<number>;
  resetParticipantPassword(
    params: ResetParticipantPasswordParams
  ): Promise<ResetParticipantPasswordResult>;
}
