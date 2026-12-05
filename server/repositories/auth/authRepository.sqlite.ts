import type { DatabaseSync } from 'node:sqlite';
import { db, mapParticipantRow } from '../../db/database';
import {
  DEFAULT_SESSION_TTL_MS,
  generateRawSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeUserRole,
} from '../../security/authCrypto';
import {
  type AuthRepository,
  type AuthUserRecord,
  type CreateSessionParams,
  type CreateSessionResult,
  MIN_PASSWORD_LENGTH,
  type ResetParticipantPasswordParams,
  type ResetParticipantPasswordResult,
} from './authRepository.types';

function toAuthUserRecord(row: Record<string, unknown>): AuthUserRecord {
  const participant = mapParticipantRow(row);
  return {
    id: participant.id,
    email: participant.email,
    name: participant.name,
    role: normalizeUserRole(row.role),
    status: String(row.status || ''),
    passwordHash: String(row.password_hash || ''),
    participant,
  };
}

/**
 * Implementação SQLite do repositório de autenticação, sessões e RBAC.
 * Preserva integralmente o comportamento original do `node:sqlite`.
 */
export function createSqliteAuthRepository(targetDb: DatabaseSync = db): AuthRepository {
  return {
    driver: 'sqlite',

    async createSession(params: CreateSessionParams): Promise<CreateSessionResult> {
      const rawToken = generateRawSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const now = params.nowMs ?? Date.now();
      const ttl = params.ttlMs ?? DEFAULT_SESSION_TTL_MS;
      const expiresAt = now + ttl;

      targetDb.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
      targetDb
        .prepare(`
          INSERT INTO auth_sessions (token_hash, user_id, user_email, role, created_at, expires_at, revoked)
          VALUES (?, ?, ?, ?, ?, ?, 0)
        `)
        .run(tokenHash, params.userId, params.email, params.role, now, expiresAt);

      return { token: rawToken, expiresAt };
    },

    async resolveSessionByRawToken(rawToken: string, nowMs?: number) {
      if (!rawToken) return null;

      const tokenHash = hashSessionToken(rawToken);
      const now = nowMs ?? Date.now();

      const row = targetDb
        .prepare(`
          SELECT
            s.token_hash,
            s.user_id,
            s.expires_at,
            s.revoked,
            p.email,
            p.name,
            p.role,
            p.status
          FROM auth_sessions s
          INNER JOIN participants p ON p.id = s.user_id
          WHERE s.token_hash = ?
          LIMIT 1
        `)
        .get(tokenHash) as Record<string, unknown> | undefined;

      if (!row) return null;
      if (Boolean(row.revoked)) return null;
      if (Number(row.expires_at) <= now) {
        targetDb
          .prepare('UPDATE auth_sessions SET revoked = 1 WHERE token_hash = ?')
          .run(tokenHash);
        return null;
      }
      if (String(row.status) === 'Inativo') return null;

      return {
        tokenHash: String(row.token_hash),
        userId: String(row.user_id),
        email: String(row.email),
        name: String(row.name),
        role: normalizeUserRole(row.role),
        expiresAt: Number(row.expires_at),
      };
    },

    async revokeSessionByRawToken(rawToken: string): Promise<boolean> {
      if (!rawToken) return false;
      const tokenHash = hashSessionToken(rawToken);
      const result = targetDb
        .prepare('UPDATE auth_sessions SET revoked = 1 WHERE token_hash = ?')
        .run(tokenHash);
      return Number(result.changes) > 0;
    },

    async revokeAllSessionsForUser(userId: string): Promise<number> {
      const result = targetDb
        .prepare('UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?')
        .run(userId);
      return Number(result.changes || 0);
    },

    async clearLegacyCurrentSessionFlag(): Promise<void> {
      targetDb.prepare('UPDATE participants SET is_current_session = 0').run();
    },

    async findUserForAuthByEmail(cleanEmail: string): Promise<AuthUserRecord | null> {
      const normalized = cleanEmail.trim().toLowerCase();
      if (!normalized) return null;

      const row = targetDb
        .prepare('SELECT * FROM participants WHERE LOWER(email) = ? LIMIT 1')
        .get(normalized) as Record<string, unknown> | undefined;

      return row ? toAuthUserRecord(row) : null;
    },

    async findUserForAuthById(userId: string): Promise<AuthUserRecord | null> {
      const row = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(userId) as Record<string, unknown> | undefined;

      return row ? toAuthUserRecord(row) : null;
    },

    async hasAdminAccount(): Promise<boolean> {
      const row = targetDb
        .prepare("SELECT COUNT(*) as total FROM participants WHERE UPPER(role) = 'ADMIN'")
        .get() as { total: number } | undefined;
      return Number(row?.total || 0) > 0;
    },

    async countOtherActiveAdmins(excludeUserId: string): Promise<number> {
      const row = targetDb
        .prepare(
          "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != ?"
        )
        .get(excludeUserId) as { cnt: number } | undefined;
      return Number(row?.cnt || 0);
    },

    async resetParticipantPassword(
      params: ResetParticipantPasswordParams
    ): Promise<ResetParticipantPasswordResult> {
      const minLen = params.minPasswordLength ?? MIN_PASSWORD_LENGTH;
      const newPassword = typeof params.newPassword === 'string' ? params.newPassword : '';
      const confirmPassword =
        typeof params.confirmPassword === 'string' ? params.confirmPassword : '';

      if (!newPassword || newPassword.length < minLen) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'WEAK_PASSWORD',
          error: `A nova senha deve conter pelo menos ${minLen} caracteres.`,
        };
      }

      if (newPassword !== confirmPassword) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'PASSWORD_MISMATCH',
          error: 'A nova senha e a confirmação não coincidem.',
        };
      }

      const targetRow = targetDb
        .prepare('SELECT id, role FROM participants WHERE id = ? LIMIT 1')
        .get(params.participantId) as { id: string; role: string } | undefined;

      if (!targetRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'PARTICIPANT_NOT_FOUND',
          error: 'Participante não encontrado.',
        };
      }

      if (String(targetRow.role || '').toUpperCase() !== 'PARTICIPANT') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'ADMIN_PASSWORD_RESET_FORBIDDEN',
          error:
            'Operação negada: não é permitido redefinir senha de contas administrativas por este endpoint.',
        };
      }

      const nextPasswordHash = hashPassword(newPassword);
      const updatedAt = new Date().toISOString();
      let sessionsRevoked = 0;

      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        const updateRes = targetDb
          .prepare(
            "UPDATE participants SET password_hash = ? WHERE id = ? AND UPPER(role) = 'PARTICIPANT'"
          )
          .run(nextPasswordHash, targetRow.id);

        if (Number(updateRes.changes) !== 1) {
          throw new Error('PARTICIPANT_PASSWORD_UPDATE_FAILED');
        }

        const revokeRes = targetDb
          .prepare('UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?')
          .run(targetRow.id);
        sessionsRevoked = Number(revokeRes.changes || 0);

        targetDb.exec('COMMIT;');
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }

      console.log(
        `[AdminAudit] Redefinição administrativa de senha executada: adminId=${params.adminId} targetParticipantId=${targetRow.id} sessionsRevoked=${sessionsRevoked} timestamp=${updatedAt}`
      );

      return {
        ok: true,
        httpStatus: 200,
        participantId: targetRow.id,
        sessionsRevoked,
        updatedAt,
        message: 'Senha do participante redefinida com sucesso e sessões anteriores revogadas.',
      };
    },
  };
}
