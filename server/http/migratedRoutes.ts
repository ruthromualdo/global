import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import fs from 'node:fs';
import {
  EVIDENCE_STORAGE_DIR,
  resolveSafeEvidenceFilePath,
} from '../db/evidenceStorage';
import { asyncHandler } from './asyncHandler';
import type { AuthRepository } from '../repositories/auth/authRepository.types';
import {
  type CatalogAdminRepository,
  normalizeAdminUserRoleValue,
} from '../repositories/catalogAdmin/catalogAdminRepository.types';
import type { EvidenceValidationRepository } from '../repositories/evidenceValidation/evidenceValidationRepository.types';
import type { MissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository.types';
import type { ParticipantsBootstrapRepository } from '../repositories/participantsBootstrap/participantsBootstrapRepository.types';
import type { RankingHomologationRepository } from '../repositories/rankingHomologation/rankingHomologationRepository.types';
import { verifyPassword } from '../security/authCrypto';
import {
  type AuthMiddlewares,
  extractBearerToken,
  type RequestWithAuth,
  resolveSessionWithRepo,
} from '../security/authMiddlewares';

export interface MigratedRoutesDeps {
  getAuthRepo: () => AuthRepository;
  getCatalogAdminRepo: () => CatalogAdminRepository;
  getMissionEngineRepo: () => MissionEngineRepository;
  getEvidenceValidationRepo?: () => EvidenceValidationRepository;
  getRankingHomologationRepo?: () => RankingHomologationRepository;
  getParticipantsBootstrapRepo?: () => ParticipantsBootstrapRepository;
  authMiddlewares: AuthMiddlewares;
  loginRateLimiter?: RequestHandler;
  adminLoginRateLimiter?: RequestHandler;
  registerRateLimiter?: RequestHandler;
  recoverPasswordRateLimiter?: RequestHandler;
  evidenceUploadRateLimiter?: RequestHandler;
  evidenceStorageDir?: string;
  /**
   * Hook opcional executado apenas quando DB_DRIVER === 'sqlite' após login válido,
   * para manter a atualização síncrona de ranking no modo legado SQLite.
   */
  onSqliteLoginRefresh?: (userId: string) => Promise<void> | void;
}

const passthroughMiddleware: RequestHandler = (_req, _res, next) => next();

/**
 * Registra no Express todas as 29 rotas HTTP já migradas para arquitetura dual-driver
 * (Etapas 3.2, 3.3 e 3.4A/B/C), sem qualquer dependência direta de SQLite ou `database.ts`.
 */
export function registerMigratedRoutes(app: Express, deps: MigratedRoutesDeps): void {
  const {
    getAuthRepo,
    getCatalogAdminRepo,
    getMissionEngineRepo,
    getEvidenceValidationRepo,
    getRankingHomologationRepo,
    getParticipantsBootstrapRepo,
    authMiddlewares: { requireAuth, requireAdmin, requireParticipant },
    loginRateLimiter = passthroughMiddleware,
    adminLoginRateLimiter = passthroughMiddleware,
    registerRateLimiter = passthroughMiddleware,
    recoverPasswordRateLimiter = passthroughMiddleware,
    evidenceUploadRateLimiter = passthroughMiddleware,
    evidenceStorageDir = EVIDENCE_STORAGE_DIR,
    onSqliteLoginRefresh,
  } = deps;

  // ==========================================================================
  // ETAPA 3.2 — AUTENTICAÇÃO, SESSÕES, RBAC E RESET DE SENHA
  // ==========================================================================

  app.get(
    '/api/auth/session',
    asyncHandler(async (req, res) => {
      const authRepo = getAuthRepo();
      const session = await resolveSessionWithRepo(req, authRepo);
      if (!session) {
        res.status(401).json({
          authenticated: false,
          hasConfiguredAdmin: await authRepo.hasAdminAccount(),
          error: 'Sessão inválida, expirada ou não autenticada.',
        });
        return;
      }

      const userRecord = await authRepo.findUserForAuthById(session.userId);
      if (!userRecord) {
        res.status(401).json({
          authenticated: false,
          hasConfiguredAdmin: await authRepo.hasAdminAccount(),
          error: 'Sessão inválida, expirada ou não autenticada.',
        });
        return;
      }

      res.json({
        authenticated: true,
        session,
        user: userRecord.participant,
        hasConfiguredAdmin: await authRepo.hasAdminAccount(),
      });
    })
  );

  app.post(
    '/api/auth/login',
    loginRateLimiter,
    asyncHandler(async (req, res) => {
      const { email, password } = (req.body || {}) as { email?: string; password?: string };
      const cleanEmail = (email || '').trim().toLowerCase();

      if (!cleanEmail || !password) {
        res.status(401).json({
          error: 'E-mail ou senha inválidos.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      const authRepo = getAuthRepo();
      const userRecord = await authRepo.findUserForAuthByEmail(cleanEmail);

      if (!userRecord || userRecord.status === 'Inativo') {
        res.status(401).json({
          error: 'E-mail ou senha inválidos.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      const storedHash = userRecord.passwordHash;
      if (!storedHash || !storedHash.startsWith('scrypt$') || !verifyPassword(password, storedHash)) {
        res.status(401).json({
          error: 'E-mail ou senha inválidos.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      let user = userRecord.participant;
      if (onSqliteLoginRefresh) {
        await onSqliteLoginRefresh(userRecord.id);
        const refreshed = await authRepo.findUserForAuthById(userRecord.id);
        if (refreshed) {
          user = refreshed.participant;
        }
      }

      const sessionToken = await authRepo.createSession({
        userId: user.id,
        email: user.email,
        role: user.role || 'PARTICIPANT',
      });

      res.json({
        token: sessionToken.token,
        expiresAt: sessionToken.expiresAt,
        user,
        message: `Sessão autenticada para ${user.name} (${user.role}).`,
      });
    })
  );

  app.post(
    '/api/auth/admin/login',
    adminLoginRateLimiter,
    asyncHandler(async (req, res) => {
      const { email, password } = (req.body || {}) as { email?: string; password?: string };
      const cleanEmail = (email || '').trim().toLowerCase();

      if (!cleanEmail || !password) {
        res.status(400).json({
          error: 'Informe o e-mail e a senha administrativa.',
        });
        return;
      }

      const authRepo = getAuthRepo();
      const userRecord = await authRepo.findUserForAuthByEmail(cleanEmail);

      if (!userRecord) {
        res.status(401).json({
          error: 'Credenciais administrativas inválidas.',
        });
        return;
      }

      if (userRecord.role !== 'ADMIN') {
        res.status(403).json({
          error:
            'Acesso negado (HTTP 403): esta conta possui perfil PARTICIPANT e não tem autorização para acessar o Painel Administrativo.',
          code: 'FORBIDDEN_PARTICIPANT_ACCOUNT',
        });
        return;
      }

      if (!verifyPassword(password, userRecord.passwordHash)) {
        res.status(401).json({
          error: 'Credenciais administrativas inválidas.',
        });
        return;
      }

      const adminUser = userRecord.participant;
      const sessionToken = await authRepo.createSession({
        userId: adminUser.id,
        email: adminUser.email,
        role: 'ADMIN',
      });

      res.json({
        token: sessionToken.token,
        expiresAt: sessionToken.expiresAt,
        user: adminUser,
        message: `Autenticação administrativa confirmada para ${adminUser.name}.`,
      });
    })
  );

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req, res) => {
      const authRepo = getAuthRepo();
      const rawToken = extractBearerToken(req);
      if (rawToken) {
        await authRepo.revokeSessionByRawToken(rawToken);
      }
      await authRepo.clearLegacyCurrentSessionFlag();
      res.json({
        success: true,
        message: 'Sessão encerrada e token invalidado no servidor.',
      });
    })
  );

  app.post(
    '/api/participants/:id/reset-password',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const body = (req.body || {}) as { newPassword?: unknown; confirmPassword?: unknown };
      const adminId = req.authSession!.userId;

      const authRepo = getAuthRepo();
      const result = await authRepo.resetParticipantPassword({
        adminId,
        participantId: id,
        newPassword: body.newPassword,
        confirmPassword: body.confirmPassword,
      });

      if (!result.ok) {
        res.status(result.httpStatus).json({
          ok: false,
          error: result.error,
          code: result.code,
        });
        return;
      }

      res.status(200).json({
        ok: true,
        participantId: result.participantId,
        sessionsRevoked: result.sessionsRevoked,
        updatedAt: result.updatedAt,
        message: result.message,
      });
    })
  );

  // ==========================================================================
  // ETAPA 3.3 — STARTUPS, CATÁLOGO, CONFIGURAÇÕES, GOVERNANÇA E ADMIN USERS
  // ==========================================================================

  app.get(
    '/api/startups',
    asyncHandler(async (req, res) => {
      const session = await resolveSessionWithRepo(req, getAuthRepo());
      const isAdmin = session?.role === 'ADMIN';
      const catalogRepo = getCatalogAdminRepo();
      res.json(await catalogRepo.listStartups(isAdmin));
    })
  );

  app.post(
    '/api/startups',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const created = await catalogRepo.createStartup(req.body);
      res.status(201).json(created);
    })
  );

  app.put(
    '/api/startups/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateStartup(id, req.body);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.patch(
    '/api/startups/:id/toggle',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.toggleStartupActive(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }
      res.json(result.data);
    })
  );

  app.delete(
    '/api/startups/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.deleteStartup(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/missions',
    asyncHandler(async (req, res) => {
      const session = await resolveSessionWithRepo(req, getAuthRepo());
      const catalogRepo = getCatalogAdminRepo();

      if (session?.role === 'ADMIN') {
        res.json(await catalogRepo.listAllMissions());
        return;
      }
      if (session?.role === 'PARTICIPANT') {
        const missionRepo = getMissionEngineRepo();
        res.json(await missionRepo.getParticipantMissions(session.userId));
        return;
      }
      res.json(await catalogRepo.listActiveMissions());
    })
  );

  // ==========================================================================
  // ETAPA 3.4A/B/C — CRUD MISSÕES, CRONÔMETROS, PROGRESSO, CONCLUSÃO E PONTOS
  // ==========================================================================

  app.post(
    '/api/missions',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.createMission(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.status(result.httpStatus).json(result.data);
    })
  );

  app.put(
    '/api/missions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.updateMission(id, req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.post(
    '/api/missions/:id/start',
    requireParticipant,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const participantId = req.authSession!.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.startMissionForParticipant(participantId, id);

      if (!result.ok) {
        res.status(result.httpStatus).json({
          success: false,
          errorCode: result.errorCode,
          error: result.error,
        });
        return;
      }

      res.json(result.data);
    })
  );

  app.get(
    '/api/missions/:id/timer',
    requireParticipant,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const participantId = req.authSession!.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.getMissionTimer(participantId, id);

      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }

      res.json(result.data);
    })
  );

  app.patch(
    '/api/missions/:id/status',
    requireParticipant,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const { status } = (req.body || {}) as { status?: string };
      const participantId = req.authSession!.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.updateParticipantMissionStatus(participantId, id, status);

      if (!result.ok) {
        res.status(result.httpStatus).json({
          success: false,
          errorCode: result.code,
          code: result.code,
          error: result.error,
        });
        return;
      }

      res.json(result.data);
    })
  );

  app.post(
    '/api/missions/:id/complete',
    requireParticipant,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const participantId = req.authSession!.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.completeSequentialMission({
        participantId,
        missionId: id,
        sourceType: 'Missão',
        enforceNoEvidenceRequired: true,
      });

      if (!result.ok) {
        res.status(result.httpStatus).json({
          success: false,
          status: result.status,
          ...(result.code ? { code: result.code } : {}),
          ...(result.availableFrom ? { availableFrom: result.availableFrom } : {}),
          alreadyCompleted: result.alreadyCompleted || false,
          error: result.message,
          message: result.message,
        });
        return;
      }

      res.json({
        success: true,
        status: 'VALIDATED',
        missionId: result.missionId,
        completionPointsAwarded: result.completionPointsAwarded,
        speedBonusAwarded: result.speedBonusAwarded,
        unlockPointsAwarded: result.unlockPointsAwarded,
        pointsAwarded: result.pointsAwarded,
        nextMissionUnlocked: result.nextMissionUnlocked,
        message: result.message,
      });
    })
  );

  app.patch(
    '/api/missions/:id/toggle',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.toggleMissionActive(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.delete(
    '/api/missions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.deleteMission(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  // ==========================================================================
  // ETAPA 3.3 & 3.4A — ADMIN USERS, SETTINGS, TIMERS E GOVERNANCE
  // ==========================================================================

  app.get(
    '/api/admin/users',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const roleFilter = req.query.role ? normalizeAdminUserRoleValue(req.query.role) : null;
      if (req.query.role && !roleFilter) {
        res.status(400).json({ error: 'Filtro de perfil inválido.', code: 'INVALID_ROLE_FILTER' });
        return;
      }
      const catalogRepo = getCatalogAdminRepo();
      res.json(await catalogRepo.listAdminUsers(roleFilter));
    })
  );

  app.post(
    '/api/admin/users',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.createAdminUser(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.status(result.httpStatus).json(result.data);
    })
  );

  app.put(
    '/api/admin/users/:id',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateAdminUser(id, req.authSession?.userId, req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.delete(
    '/api/admin/users/:id',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.deleteAdminUser(id, req.authSession?.userId);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/settings',
    asyncHandler(async (_req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const settings = await catalogRepo.getEventSettings();
      if (!settings) {
        res.status(404).json({ error: 'Configurações do evento não encontradas.' });
        return;
      }
      res.json(settings);
    })
  );

  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateEventSettings(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/timers',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const missionRepo = getMissionEngineRepo();
      res.json(await missionRepo.getAdminTimers());
    })
  );

  app.put(
    '/api/admin/timers',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.updateAdminTimers(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/governance',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      res.json(await catalogRepo.listGovernancePlans());
    })
  );

  app.put(
    '/api/admin/governance/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateGovernancePlan(id, req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }
      res.json(result.data);
    })
  );

  // ==========================================================================
  // ETAPA 3.5 — EVIDÊNCIAS, VALIDAÇÕES, REVISÕES E ESTORNOS (DUAL-DRIVER)
  // ==========================================================================
  if (getEvidenceValidationRepo) {
    const evidenceRawBodyMiddleware = express.raw({
      type: 'application/octet-stream',
      limit: '26mb',
    });

    const evidenceBatchMultipartMiddleware = express.raw({
      type: 'multipart/form-data',
      limit: '20mb',
    });

    const sendProtectedEvidenceFile = (
      res: express.Response,
      record: { storedName: string; displayFileName: string; mimeType: string }
    ) => {
      try {
        const filePath = resolveSafeEvidenceFilePath(record.storedName, evidenceStorageDir);
        if (!fs.existsSync(filePath)) {
          res.status(404).json({
            error: 'Arquivo físico de evidência não encontrado no servidor.',
            code: 'EVIDENCE_FILE_MISSING',
          });
          return;
        }

        const mimeType = record.mimeType || 'application/octet-stream';
        const rawDisplayName =
          String(record.displayFileName || 'evidencia')
            .replace(/[\r\n\x00-\x1f\x7f]+/g, '_')
            .trim() || 'evidencia';
        const asciiFallback =
          rawDisplayName
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\x20-\x7e]/g, '_')
            .replace(/["\\;]/g, '_')
            .trim() || 'evidencia';
        const encodedUtf8 = encodeURIComponent(rawDisplayName).replace(
          /['()*]/g,
          (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
        );
        const isPdf = mimeType === 'application/pdf';

        res.setHeader('Content-Type', mimeType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Disposition',
          `${isPdf ? 'attachment' : 'inline'}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
        );
        res.sendFile(filePath);
      } catch {
        res.status(400).json({
          error: 'Referência de arquivo inválida.',
          code: 'INVALID_EVIDENCE_REFERENCE',
        });
      }
    };

    app.post(
      '/api/evidences/upload',
      evidenceUploadRateLimiter,
      (req, res, next) => {
        evidenceRawBodyMiddleware(req, res, (err?: any) => {
          if (err) {
            if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
              res.status(413).json({
                error: 'O arquivo excede o limite máximo permitido.',
                code: 'FILE_TOO_LARGE',
              });
              return;
            }
            res.status(400).json({
              error: 'Falha ao processar o arquivo enviado.',
              code: 'INVALID_UPLOAD_PAYLOAD',
            });
            return;
          }
          next();
        });
      },
      requireParticipant,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const session = req.authSession!;
        const headerParticipantId = String(req.headers['x-participant-id'] || '').trim();
        if (headerParticipantId && headerParticipantId !== session.userId) {
          res.status(403).json({
            error: 'Operação negada: não é permitido enviar evidências em nome de outro participante.',
            code: 'FORBIDDEN_PARTICIPANT_MISMATCH',
          });
          return;
        }

        const missionId = String(req.headers['x-mission-id'] || '').trim();
        const rawFileNameHeader = String(req.headers['x-file-name'] || 'evidencia');
        let decodedFileName = rawFileNameHeader;
        try {
          decodedFileName = decodeURIComponent(rawFileNameHeader);
        } catch {
          decodedFileName = rawFileNameHeader;
        }
        const declaredMimeType = String(req.headers['x-file-mime'] || '').trim();
        const rawDescHeader = String(req.headers['x-evidence-description'] || '');
        let decodedDesc = rawDescHeader;
        try {
          decodedDesc = decodeURIComponent(rawDescHeader);
        } catch {
          decodedDesc = rawDescHeader;
        }

        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const repo = getEvidenceValidationRepo();
        const result = await repo.submitEvidenceUpload({
          participantId: session.userId,
          participantName: session.name,
          missionId,
          buffer,
          originalName: decodedFileName,
          declaredMimeType,
          description: decodedDesc,
          storageDir: evidenceStorageDir,
        });

        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
            ...(result.availableFrom ? { availableFrom: result.availableFrom } : {}),
          });
          return;
        }

        res.status(201).json({
          ok: true,
          validation: result.data,
          message:
            'Evidência registrada com sucesso. Pontuação contabilizada e próxima missão liberada (evidência sujeita à conferência final).',
        });
      })
    );

    app.post(
      '/api/evidences/upload-batch',
      evidenceUploadRateLimiter,
      (req, res, next) => {
        evidenceBatchMultipartMiddleware(req, res, (err?: any) => {
          if (err) {
            if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
              res.status(413).json({
                error: 'O conjunto de arquivos excede o limite máximo permitido (5 MB por imagem).',
                code: 'FILE_TOO_LARGE',
              });
              return;
            }
            res.status(400).json({
              error: 'Falha ao processar os arquivos enviados.',
              code: 'INVALID_UPLOAD_PAYLOAD',
            });
            return;
          }
          next();
        });
      },
      requireParticipant,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const session = req.authSession!;
        const headerParticipantId = String(req.headers['x-participant-id'] || '').trim();
        if (headerParticipantId && headerParticipantId !== session.userId) {
          res.status(403).json({
            error: 'Operação negada: não é permitido enviar evidências em nome de outro participante.',
            code: 'FORBIDDEN_PARTICIPANT_MISMATCH',
          });
          return;
        }

        const contentType = String(req.headers['content-type'] || '');
        if (!contentType.toLowerCase().includes('multipart/form-data') || !Buffer.isBuffer(req.body)) {
          res.status(400).json({
            error: 'Envio inválido: utilize multipart/form-data com as imagens exigidas.',
            code: 'INVALID_MULTIPART_PAYLOAD',
          });
          return;
        }

        let formData: FormData;
        try {
          const parseReq = new Request('http://localhost/api/evidences/upload-batch', {
            method: 'POST',
            headers: { 'content-type': contentType },
            body: new Uint8Array(req.body),
          });
          formData = await parseReq.formData();
        } catch {
          res.status(400).json({
            error: 'Não foi possível ler os arquivos do formulário multipart.',
            code: 'INVALID_MULTIPART_PAYLOAD',
          });
          return;
        }

        const missionId = String(
          formData.get('missionId') || req.headers['x-mission-id'] || ''
        ).trim();
        const description = String(formData.get('description') || '').trim();

        const rawEntries = [
          ...formData.getAll('files'),
          ...formData.getAll('files[]'),
          ...formData.getAll('file'),
        ];
        const parsedFiles: Array<{
          buffer: Buffer;
          originalName: string;
          declaredMimeType: string;
        }> = [];

        for (const entry of rawEntries) {
          if (entry && typeof entry !== 'string' && typeof (entry as Blob).arrayBuffer === 'function') {
            const fileObj = entry as File;
            const arrBuf = await fileObj.arrayBuffer();
            parsedFiles.push({
              buffer: Buffer.from(arrBuf),
              originalName: fileObj.name || `imagem-${parsedFiles.length + 1}.jpg`,
              declaredMimeType: fileObj.type || 'application/octet-stream',
            });
          }
        }

        const repo = getEvidenceValidationRepo();
        const result = await repo.submitEvidenceBatch({
          participantId: session.userId,
          participantName: session.name,
          missionId,
          files: parsedFiles,
          description,
          storageDir: evidenceStorageDir,
        });

        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
            ...(result.availableFrom ? { availableFrom: result.availableFrom } : {}),
          });
          return;
        }

        res.status(201).json({
          ok: true,
          validation: result.data,
          message:
            'As evidências foram registradas com sucesso em uma única conclusão. Pontuação contabilizada e missão concluída (sujeita à conferência final).',
        });
      })
    );

    app.get(
      '/api/evidences/me',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const repo = getEvidenceValidationRepo();
        res.json(await repo.listParticipantEvidences(req.authSession!.userId));
      })
    );

    app.get(
      '/api/evidences/:id/file',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const session = req.authSession!;
        const id = String(req.params.id);
        const repo = getEvidenceValidationRepo();
        const record = await repo.getEvidenceFileForDownload(id);

        if (!record) {
          res.status(404).json({
            error: 'Arquivo de evidência não encontrado.',
            code: 'EVIDENCE_FILE_NOT_FOUND',
          });
          return;
        }

        const isOwner = record.participantId === session.userId;
        const isAdminUser = session.role === 'ADMIN';
        if (!isOwner && !isAdminUser) {
          res.status(403).json({
            error: 'Acesso negado: você só pode consultar suas próprias evidências.',
            code: 'FORBIDDEN_EVIDENCE_ACCESS',
          });
          return;
        }

        sendProtectedEvidenceFile(res, record);
      })
    );

    app.get(
      '/api/evidences/:id/files/:fileId',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const session = req.authSession!;
        const id = String(req.params.id);
        const fileId = String(req.params.fileId);
        const repo = getEvidenceValidationRepo();
        const record = await repo.getEvidenceBatchFileForDownload(id, fileId);

        if (!record) {
          res.status(404).json({
            error: 'Arquivo de evidência não encontrado.',
            code: 'EVIDENCE_FILE_NOT_FOUND',
          });
          return;
        }

        const isOwner = record.participantId === session.userId;
        const isAdminUser = session.role === 'ADMIN';
        if (!isOwner && !isAdminUser) {
          res.status(403).json({
            error: 'Acesso negado: você só pode consultar suas próprias evidências.',
            code: 'FORBIDDEN_EVIDENCE_ACCESS',
          });
          return;
        }

        sendProtectedEvidenceFile(res, record);
      })
    );

    app.get(
      '/api/validations',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        const repo = getEvidenceValidationRepo();
        res.json(await repo.listAdminValidations());
      })
    );

    app.post(
      '/api/validations',
      requireParticipant,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const session = req.authSession!;
        const p = (req.body || {}) as Record<string, unknown>;

        if (
          p.participantId !== undefined &&
          p.participantId !== null &&
          String(p.participantId).trim() !== '' &&
          String(p.participantId) !== session.userId
        ) {
          res.status(403).json({
            error: 'Operação negada: não é permitido enviar validações em nome de outro participante.',
            code: 'FORBIDDEN_PARTICIPANT_MISMATCH',
          });
          return;
        }

        const repo = getEvidenceValidationRepo();
        const result = await repo.submitTextValidation({
          participantId: session.userId,
          participantName: session.name,
          missionId: String(p.missionId || '').trim(),
          evidenceDescription: p.evidenceDescription ? String(p.evidenceDescription) : undefined,
          evidenceCode: p.evidenceCode ? String(p.evidenceCode) : undefined,
        });

        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
            ...(result.status ? { status: result.status } : {}),
            ...(result.availableFrom ? { availableFrom: result.availableFrom } : {}),
          });
          return;
        }

        res.status(201).json(result.data);
      })
    );

    app.patch(
      '/api/validations/:id/review',
      requireAdmin,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const id = String(req.params.id);
        const { decision, rejectionReason } = (req.body || {}) as {
          decision?: 'Aprovada' | 'Rejeitada';
          rejectionReason?: string;
        };
        const adminReviewer = req.authSession?.email || req.authSession?.userId || 'admin';
        const repo = getEvidenceValidationRepo();
        const result = await repo.reviewValidation({
          validationId: id,
          decision: String(decision || ''),
          rejectionReason: rejectionReason ?? null,
          adminReviewer,
        });

        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }

        res.json(result.data);
      })
    );
  }

  // ==========================================================================
  // ETAPA 3.6 — RANKING GERAL/DIÁRIO, AJUSTES, DESCLASSIFICAÇÃO, HOMOLOGAÇÕES E MÉTRICAS
  // ==========================================================================
  if (getRankingHomologationRepo) {
    app.get(
      '/api/ranking/public',
      asyncHandler(async (req, res) => {
        const session = await resolveSessionWithRepo(req, getAuthRepo());
        const repo = getRankingHomologationRepo();
        res.json(await repo.getPublicRanking(session?.userId));
      })
    );

    app.get(
      '/api/ranking/transactions',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.listTransactions());
      })
    );

    app.get(
      '/api/ranking/reservation/:participantId',
      requireAdmin,
      asyncHandler(async (req, res) => {
        const participantId = String(req.params.participantId);
        const repo = getRankingHomologationRepo();
        const result = await repo.getParticipantReservation(participantId);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.json(result.data);
      })
    );

    app.post(
      '/api/ranking/adjust',
      requireAdmin,
      asyncHandler(async (req, res) => {
        const { participantId, pointsDelta, reason } = (req.body || {}) as {
          participantId?: string;
          pointsDelta?: number;
          reason?: string;
        };
        const repo = getRankingHomologationRepo();
        const result = await repo.adjustParticipantPoints({
          participantId: String(participantId || ''),
          pointsDelta: Number(pointsDelta || 0),
          reason,
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
            ...(result.extra || {}),
          });
          return;
        }
        res.json(result.data);
      })
    );

    app.post(
      '/api/admin/participants/:id/disqualify',
      requireAdmin,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const id = String(req.params.id);
        const { reason, confirmed } = (req.body || {}) as {
          reason?: string;
          confirmed?: boolean;
        };
        const adminActor = req.authSession?.email || req.authSession?.userId || 'admin';
        const repo = getRankingHomologationRepo();
        const result = await repo.disqualifyParticipant({
          participantId: id,
          reason,
          confirmed,
          adminActor,
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.json(result.data);
      })
    );

    app.get(
      '/api/homologations',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.listHomologationsWithSnapshots());
      })
    );

    app.post(
      '/api/admin/homologations',
      requireAdmin,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const { scope, eventDate, participantId, conferenceCompleted } = (req.body || {}) as {
          scope?: 'GERAL' | 'DIARIO';
          eventDate?: string | null;
          participantId?: string;
          conferenceCompleted?: boolean;
        };
        const adminActor = req.authSession?.email || req.authSession?.userId || 'admin';
        const repo = getRankingHomologationRepo();
        const result = await repo.createHomologation({
          scope: String(scope || ''),
          eventDate: eventDate ?? null,
          participantId,
          conferenceCompleted,
          adminActor,
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
            ...(result.extra || {}),
          });
          return;
        }
        res.status(result.httpStatus).json(result.data);
      })
    );

    app.get(
      '/api/ranking/daily',
      asyncHandler(async (req, res) => {
        const session = await resolveSessionWithRepo(req, getAuthRepo());
        const repo = getRankingHomologationRepo();
        res.json(await repo.getDailyRankings({ currentUserId: session?.userId }));
      })
    );

    app.get(
      '/api/admin/daily-awards',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.getDailyRankings());
      })
    );

    app.get(
      '/api/admin/metrics',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.getAdminMetrics());
      })
    );
  }

  // ==========================================================================
  // ETAPA 3.7 — HEALTH, BOOTSTRAP, CADASTRO E PERFIL/GESTÃO DE PARTICIPANTES
  // ==========================================================================
  if (getParticipantsBootstrapRepo) {
    app.get(
      '/api/health',
      asyncHandler(async (_req, res) => {
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.getHealth());
      })
    );

    app.get(
      '/api/bootstrap',
      asyncHandler(async (req, res) => {
        const session = await resolveSessionWithRepo(req, getAuthRepo());
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.getBootstrap(session));
      })
    );

    app.post(
      '/api/auth/register',
      registerRateLimiter,
      asyncHandler(async (req, res) => {
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.registerParticipant((req.body || {}) as Record<string, unknown>);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.status(result.httpStatus).json(result.data);
      })
    );

    app.post(
      '/api/auth/recover-password',
      recoverPasswordRateLimiter,
      asyncHandler(async (req, res) => {
        const { email } = (req.body || {}) as { email?: string };
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.recoverPassword(String(email || '')));
      })
    );

    app.get(
      '/api/participants',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.listParticipants());
      })
    );

    app.get(
      '/api/participants/me',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const repo = getParticipantsBootstrapRepo();
        const current = await repo.getParticipantById(req.authSession!.userId);
        if (!current) {
          res.status(401).json({
            error: 'Sessão inválida ou usuário não encontrado.',
            code: 'AUTH_REQUIRED',
          });
          return;
        }
        res.json(current);
      })
    );

    app.put(
      '/api/participants/me',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const session = req.authSession!;
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.updateParticipantProfile(
          session.userId,
          (req.body || {}) as Record<string, unknown>,
          { allowAdminFields: session.role === 'ADMIN' }
        );
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.json(result.data);
      })
    );

    app.get(
      '/api/participants/me/image-consent',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.getImageConsent(req.authSession!.userId);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.json(result.data);
      })
    );

    app.put(
      '/api/participants/me/image-consent',
      requireAuth,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const { authorized } = (req.body || {}) as { authorized?: unknown };
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.updateImageConsent(req.authSession!.userId, authorized);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.json(result.data);
      })
    );

    app.patch(
      '/api/participants/:id/role',
      requireAdmin,
      asyncHandler(async (_req, res) => {
        res.status(403).json({
          error:
            'Operação bloqueada: promoção de contas a ADMIN só pode ser realizada via script seguro de provisionamento no servidor.',
          code: 'ROLE_MUTATION_RESTRICTED',
        });
      })
    );

    app.patch(
      '/api/participants/:id/status',
      requireAdmin,
      asyncHandler(async (req, res) => {
        const id = String(req.params.id);
        const { status, role } = (req.body || {}) as { status?: string; role?: string };
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.updateParticipantStatus(id, String(status || ''), role);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...(result.code ? { code: result.code } : {}),
          });
          return;
        }
        res.json(result.data);
      })
    );
  }
}

/**
 * Garante resposta JSON 404 para rotas `/api/*` inexistentes (nunca HTML).
 */
export const apiNotFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Endpoint da API não encontrado.', code: 'API_NOT_FOUND' });
};

/**
 * Middleware global de tratamento de erros (JSON padronizado, sem exposição de stack trace, SQL ou credenciais).
 */
export const globalApiErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const status =
    typeof err?.status === 'number' && err.status >= 400 && err.status < 600
      ? err.status
      : typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;

  const code =
    err?.code === 'CORS_ORIGIN_FORBIDDEN'
      ? 'CORS_ORIGIN_FORBIDDEN'
      : err?.type === 'entity.too.large' || status === 413
      ? 'FILE_TOO_LARGE'
      : err?.type === 'entity.parse.failed'
      ? 'INVALID_JSON_PAYLOAD'
      : status >= 500
      ? 'INTERNAL_SERVER_ERROR'
      : String(err?.code || 'REQUEST_ERROR');

  const safeMessage =
    code === 'CORS_ORIGIN_FORBIDDEN'
      ? 'Origem não autorizada pela política de CORS.'
      : code === 'FILE_TOO_LARGE'
      ? 'O arquivo ou payload excede o limite máximo permitido.'
      : code === 'INVALID_JSON_PAYLOAD'
      ? 'Corpo da requisição JSON inválido.'
      : status >= 500
      ? 'Erro interno no servidor. Tente novamente em instantes.'
      : String(err?.message || 'Não foi possível processar a requisição.');

  if (status >= 500) {
    console.error(`[API Error] status=${status} code=${code} message=${err?.message || 'unknown'}`);
  }

  res.status(status).json({
    error: safeMessage,
    code,
  });
};
