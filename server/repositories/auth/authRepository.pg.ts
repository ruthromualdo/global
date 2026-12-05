import type { QueryResult, QueryResultRow } from 'pg';
import type { Participant } from '../../../src/types';
import {
  parseJsonField,
  type PgClientLike,
  type PgPoolLike,
  toBool,
  toSafeNumber,
  withPgTransaction,
} from '../../db/pgHelpers';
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

export interface PgAuthRepositoryOptions {
  /**
   * Schema PostgreSQL opcional (uso exclusivo em testes isolados).
   * Quando definido, aplica `SET LOCAL search_path` dentro de transação sem vazar ao pool.
   */
  schemaName?: string;
}

export interface PgQueryablePool extends PgPoolLike {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<R>>;
}

const VALID_SCHEMA_REGEX = /^[a-z_][a-z0-9_]*$/;

function validateOptionalSchema(schemaName?: string): string | undefined {
  if (!schemaName) return undefined;
  if (!VALID_SCHEMA_REGEX.test(schemaName)) {
    throw new Error(`INVALID_PG_SCHEMA_NAME: "${schemaName}"`);
  }
  return schemaName;
}

function mapPgParticipantRow(row: Record<string, unknown>): Participant {
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: normalizeUserRole(row.role),
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: toSafeNumber(row.points, 0),
    rankingPosition: toSafeNumber(row.ranking_position, 0),
    completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
    visitedStartupsIds: parseJsonField<string[]>(row.visited_startups_json, []),
    registeredAt: String(row.registered_at),
    status: row.status as Participant['status'],
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason
      ? String(row.disqualification_reason)
      : null,
    privacyPreferences: {
      showNicknameInPublicRanking: toBool(row.show_nickname_in_public_ranking, true),
      allowActivityNotifications: toBool(row.allow_activity_notifications, true),
      shareStartupInterests: toBool(row.share_startup_interests, false),
    },
    imagePublicityConsent: toBool(row.image_publicity_consent, false),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at
      ? String(row.image_publicity_consent_updated_at)
      : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version
      ? String(row.image_publicity_consent_version)
      : null,
    privacyNoticeAccepted: toBool(row.privacy_notice_accepted, false),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at
      ? String(row.privacy_notice_accepted_at)
      : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null,
  };
}

function toPgAuthUserRecord(row: Record<string, unknown>): AuthUserRecord {
  const participant = mapPgParticipantRow(row);
  return {
    id: participant.id,
    email: participant.email,
    name: participant.name,
    role: participant.role || 'PARTICIPANT',
    status: String(row.status || ''),
    passwordHash: String(row.password_hash || ''),
    participant,
  };
}

/**
 * Implementação PostgreSQL pura do repositório de autenticação, sessões e RBAC.
 * - Usa placeholders `$1..$N`, `BOOLEAN` (`TRUE`/`FALSE`), `BIGINT` via `toSafeNumber` e `JSONB` via `parseJsonField`.
 * - Operações compostas usam `withPgTransaction` com liberação obrigatória de conexão em `finally`.
 */
export function createPgAuthRepository(
  pool: PgQueryablePool,
  options: PgAuthRepositoryOptions = {}
): AuthRepository {
  const schemaName = validateOptionalSchema(options.schemaName);

  async function runTx<T>(
    fn: (client: PgClientLike) => Promise<T>,
    txOptions?: { readOnly?: boolean }
  ): Promise<T> {
    return withPgTransaction(
      pool,
      async (client) => {
        if (schemaName) {
          await client.query(`SET LOCAL search_path TO "${schemaName}"`);
        }
        return fn(client);
      },
      txOptions
    );
  }

  async function runQuery<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
    readOnly = false
  ): Promise<QueryResult<R>> {
    if (schemaName) {
      return runTx((client) => client.query<R>(sql, values), { readOnly });
    }
    return pool.query<R>(sql, values);
  }

  return {
    driver: 'postgres',

    async createSession(params: CreateSessionParams): Promise<CreateSessionResult> {
      const rawToken = generateRawSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const now = params.nowMs ?? Date.now();
      const ttl = params.ttlMs ?? DEFAULT_SESSION_TTL_MS;
      const expiresAt = now + ttl;

      await runTx(async (client) => {
        await client.query('DELETE FROM auth_sessions WHERE expires_at <= $1', [now]);
        await client.query(
          `
            INSERT INTO auth_sessions (
              token_hash, user_id, user_email, role, created_at, expires_at, revoked
            ) VALUES ($1, $2, $3, $4, $5, $6, FALSE)
          `,
          [tokenHash, params.userId, params.email, params.role, now, expiresAt]
        );
      });

      return { token: rawToken, expiresAt };
    },

    async resolveSessionByRawToken(rawToken: string, nowMs?: number) {
      if (!rawToken) return null;

      const tokenHash = hashSessionToken(rawToken);
      const now = nowMs ?? Date.now();

      const { rows } = await runQuery<Record<string, unknown>>(
        `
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
          WHERE s.token_hash = $1
          LIMIT 1
        `,
        [tokenHash],
        true
      );

      const row = rows[0];
      if (!row) return null;
      if (toBool(row.revoked, false)) return null;

      const expiresAt = toSafeNumber(row.expires_at, 0);
      if (expiresAt <= now) {
        await runQuery('UPDATE auth_sessions SET revoked = TRUE WHERE token_hash = $1', [
          tokenHash,
        ]);
        return null;
      }

      if (String(row.status) === 'Inativo') return null;

      return {
        tokenHash: String(row.token_hash),
        userId: String(row.user_id),
        email: String(row.email),
        name: String(row.name),
        role: normalizeUserRole(row.role),
        expiresAt,
      };
    },

    async revokeSessionByRawToken(rawToken: string): Promise<boolean> {
      if (!rawToken) return false;
      const tokenHash = hashSessionToken(rawToken);
      const result = await runQuery(
        'UPDATE auth_sessions SET revoked = TRUE WHERE token_hash = $1',
        [tokenHash]
      );
      return toSafeNumber(result.rowCount, 0) > 0;
    },

    async revokeAllSessionsForUser(userId: string): Promise<number> {
      const result = await runQuery(
        'UPDATE auth_sessions SET revoked = TRUE WHERE user_id = $1',
        [userId]
      );
      return toSafeNumber(result.rowCount, 0);
    },

    async clearLegacyCurrentSessionFlag(): Promise<void> {
      await runQuery(
        'UPDATE participants SET is_current_session = FALSE WHERE is_current_session = TRUE'
      );
    },

    async findUserForAuthByEmail(cleanEmail: string): Promise<AuthUserRecord | null> {
      const normalized = cleanEmail.trim().toLowerCase();
      if (!normalized) return null;

      const { rows } = await runQuery<Record<string, unknown>>(
        'SELECT * FROM participants WHERE LOWER(email) = $1 LIMIT 1',
        [normalized],
        true
      );
      return rows[0] ? toPgAuthUserRecord(rows[0]) : null;
    },

    async findUserForAuthById(userId: string): Promise<AuthUserRecord | null> {
      const { rows } = await runQuery<Record<string, unknown>>(
        'SELECT * FROM participants WHERE id = $1 LIMIT 1',
        [userId],
        true
      );
      return rows[0] ? toPgAuthUserRecord(rows[0]) : null;
    },

    async hasAdminAccount(): Promise<boolean> {
      const { rows } = await runQuery<{ total: string | number }>(
        "SELECT COUNT(*) AS total FROM participants WHERE UPPER(role) = 'ADMIN'",
        [],
        true
      );
      return toSafeNumber(rows[0]?.total, 0) > 0;
    },

    async countOtherActiveAdmins(excludeUserId: string): Promise<number> {
      const { rows } = await runQuery<{ cnt: string | number }>(
        "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != $1",
        [excludeUserId],
        true
      );
      return toSafeNumber(rows[0]?.cnt, 0);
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

      const nextPasswordHash = hashPassword(newPassword);
      const updatedAt = new Date().toISOString();

      const txResult = await runTx<ResetParticipantPasswordResult>(async (client) => {
        const targetRes = await client.query<{ id: string; role: string }>(
          'SELECT id, role FROM participants WHERE id = $1 FOR UPDATE',
          [params.participantId]
        );
        const targetRow = targetRes.rows[0];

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

        const updateRes = await client.query(
          "UPDATE participants SET password_hash = $1 WHERE id = $2 AND UPPER(role) = 'PARTICIPANT'",
          [nextPasswordHash, targetRow.id]
        );

        if (toSafeNumber(updateRes.rowCount, 0) !== 1) {
          throw new Error('PARTICIPANT_PASSWORD_UPDATE_FAILED');
        }

        const revokeRes = await client.query(
          'UPDATE auth_sessions SET revoked = TRUE WHERE user_id = $1',
          [targetRow.id]
        );
        const sessionsRevoked = toSafeNumber(revokeRes.rowCount, 0);

        return {
          ok: true,
          httpStatus: 200,
          participantId: targetRow.id,
          sessionsRevoked,
          updatedAt,
          message: 'Senha do participante redefinida com sucesso e sessões anteriores revogadas.',
        };
      });

      if (txResult.ok) {
        console.log(
          `[AdminAudit] Redefinição administrativa de senha executada: adminId=${params.adminId} targetParticipantId=${txResult.participantId} sessionsRevoked=${txResult.sessionsRevoked} timestamp=${txResult.updatedAt}`
        );
      }

      return txResult;
    },
  };
}
