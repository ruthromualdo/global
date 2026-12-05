import type { Request, RequestHandler } from 'express';
import { db } from '../db/database';
import {
  type AuthRepository,
  type CreateSessionParams,
  type CreateSessionResult,
  getAuthRepository,
} from '../repositories/auth/authRepository';
import {
  type AuthenticatedSession,
  DEFAULT_SESSION_TTL_MS,
  generateRawSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeUserRole,
  type UserRole,
  verifyPassword,
} from './authCrypto';
import {
  type AuthMiddlewares,
  createAuthMiddlewares as createPureAuthMiddlewares,
  extractBearerToken,
  type RequestWithAuth,
  resolveSessionWithRepo,
} from './authMiddlewares';

export {
  type AuthenticatedSession,
  type AuthMiddlewares,
  DEFAULT_SESSION_TTL_MS,
  extractBearerToken,
  hashPassword,
  hashSessionToken,
  normalizeUserRole,
  type RequestWithAuth,
  type UserRole,
  verifyPassword,
};

/**
 * Helper síncrono legado (SQLite) mantido para compatibilidade com fluxos ainda não migrados
 * (ex.: registerParticipantInDb). Novos fluxos devem utilizar `createSession`.
 */
export function createSessionInDb(params: {
  userId: string;
  email: string;
  role: UserRole;
}): CreateSessionResult {
  const rawToken = generateRawSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + DEFAULT_SESSION_TTL_MS;

  // Limpa sessões expiradas
  db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);

  db.prepare(`
    INSERT INTO auth_sessions (token_hash, user_id, user_email, role, created_at, expires_at, revoked)
    VALUES (?, ?, ?, ?, ?, ?, 0)
  `).run(tokenHash, params.userId, params.email, params.role, now, expiresAt);

  return { token: rawToken, expiresAt };
}

/**
 * Helper síncrono legado (SQLite). Novos fluxos devem utilizar `revokeSessionToken`.
 */
export function revokeSessionTokenInDb(rawToken: string): boolean {
  const tokenHash = hashSessionToken(rawToken);
  const result = db
    .prepare('UPDATE auth_sessions SET revoked = 1 WHERE token_hash = ?')
    .run(tokenHash);
  return Number(result.changes) > 0;
}

/**
 * Valida o token no banco SQLite (modo síncrono legado para rotas ainda não migradas).
 * Novos fluxos e middlewares RBAC utilizam `resolveSessionFromRequestAsync`.
 */
export function resolveSessionFromRequest(req: Request): AuthenticatedSession | null {
  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();

  const row = db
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
    db.prepare('UPDATE auth_sessions SET revoked = 1 WHERE token_hash = ?').run(tokenHash);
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
}

/**
 * Versão assíncrona agnóstica de driver (`DB_DRIVER=sqlite|postgres`) para criação de sessão.
 */
export async function createSession(
  params: CreateSessionParams,
  repo: AuthRepository = getAuthRepository()
): Promise<CreateSessionResult> {
  return repo.createSession(params);
}

/**
 * Versão assíncrona agnóstica de driver (`DB_DRIVER=sqlite|postgres`) para revogação de sessão.
 */
export async function revokeSessionToken(
  rawToken: string,
  repo: AuthRepository = getAuthRepository()
): Promise<boolean> {
  return repo.revokeSessionByRawToken(rawToken);
}

/**
 * Resolve e valida o token Bearer usando o repositório configurado via `DB_DRIVER`.
 * Nunca confia em dados de perfil enviados pelo cliente.
 */
export async function resolveSessionFromRequestAsync(
  req: Request,
  repo: AuthRepository = getAuthRepository()
): Promise<AuthenticatedSession | null> {
  return resolveSessionWithRepo(req, repo);
}

/**
 * Fábrica de middlewares RBAC assíncronos envolvidos por `asyncHandler` (Express 4.21.2).
 * Permite injeção explícita de repositório em testes unitários e de integração.
 */
export function createAuthMiddlewares(
  resolveRepo: () => AuthRepository = () => getAuthRepository()
): AuthMiddlewares {
  return createPureAuthMiddlewares(resolveRepo);
}

const defaultMiddlewares = createAuthMiddlewares();

/**
 * Middleware: Exige usuário autenticado (PARTICIPANT, STARTUP ou ADMIN).
 */
export const requireAuth: RequestHandler = defaultMiddlewares.requireAuth;

/**
 * Middleware: Exige papel PARTICIPANT validado no servidor.
 * Retorna HTTP 401 (AUTH_REQUIRED) para não autenticados e HTTP 403 (PARTICIPANT_ROLE_REQUIRED) para outros perfis.
 */
export const requireParticipant: RequestHandler = defaultMiddlewares.requireParticipant;

/**
 * Middleware: Exige papel ADMIN validado no servidor.
 * Retorna HTTP 401 para não autenticados e HTTP 403 para não-ADMIN.
 */
export const requireAdmin: RequestHandler = defaultMiddlewares.requireAdmin;
