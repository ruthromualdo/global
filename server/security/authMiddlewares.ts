import type { Request, RequestHandler } from 'express';
import { asyncHandler } from '../http/asyncHandler';
import type { AuthRepository } from '../repositories/auth/authRepository.types';
import type { AuthenticatedSession } from './authCrypto';

export interface RequestWithAuth extends Request {
  authSession?: AuthenticatedSession;
}

export interface AuthMiddlewares {
  requireAuth: RequestHandler;
  requireParticipant: RequestHandler;
  requireAdmin: RequestHandler;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Resolve e valida o token Bearer usando o repositório fornecido.
 * Nunca confia em dados de perfil enviados pelo cliente.
 */
export async function resolveSessionWithRepo(
  req: Request,
  repo: AuthRepository
): Promise<AuthenticatedSession | null> {
  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;
  return repo.resolveSessionByRawToken(rawToken);
}

/**
 * Fábrica pura de middlewares RBAC assíncronos envolvidos por `asyncHandler` (Express 4.21.2).
 * Não importa SQLite nem `database.ts`, permitindo inicialização Express isolada em PostgreSQL.
 */
export function createAuthMiddlewares(
  resolveRepo: () => AuthRepository
): AuthMiddlewares {
  const requireAuth = asyncHandler<RequestWithAuth>(async (req, res, next) => {
    const session = await resolveSessionWithRepo(req, resolveRepo());
    if (!session) {
      res.status(401).json({
        error: 'Não autenticado. Faça login para acessar este recurso.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }
    req.authSession = session;
    next();
  });

  const requireParticipant = asyncHandler<RequestWithAuth>(async (req, res, next) => {
    const session = await resolveSessionWithRepo(req, resolveRepo());
    if (!session) {
      res.status(401).json({
        error: 'Não autenticado. Faça login como participante para acessar este recurso.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }
    if (session.role !== 'PARTICIPANT') {
      res.status(403).json({
        error: 'Acesso negado (HTTP 403): operação exclusiva de participantes autenticados.',
        code: 'PARTICIPANT_ROLE_REQUIRED',
      });
      return;
    }
    req.authSession = session;
    next();
  });

  const requireAdmin = asyncHandler<RequestWithAuth>(async (req, res, next) => {
    const session = await resolveSessionWithRepo(req, resolveRepo());
    if (!session) {
      res.status(401).json({
        error: 'Acesso restrito. Autenticação administrativa obrigatória.',
        code: 'ADMIN_AUTH_REQUIRED',
      });
      return;
    }
    if (session.role !== 'ADMIN') {
      res.status(403).json({
        error:
          'Acesso negado (HTTP 403): sua conta possui perfil PARTICIPANT e não tem permissão para executar operações administrativas.',
        code: 'FORBIDDEN_ADMIN_ONLY',
      });
      return;
    }
    req.authSession = session;
    next();
  });

  return { requireAuth, requireParticipant, requireAdmin };
}
