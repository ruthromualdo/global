import crypto from 'node:crypto';
import type { Participant } from '../../../src/types';
import {
  db,
  ensureParticipantFirstMissionUnlockedInDb,
  getAdminMetricsFromDb,
  getDailyRankingsFromDb,
  getEvidenceFilesForCompletions,
  getPublicRankingFromDb,
  mapEventSettingsRow,
  mapGovernancePlanRow,
  mapHomologationRow,
  mapMissionRow,
  mapParticipantRow,
  mapQRCodeRow,
  mapStartupRow,
  mapTransactionRow,
  mapValidationRow,
  recalculateRankingsInDb,
} from '../../db/database';
import {
  computeInitialsFromName,
  CURRENT_IMAGE_CONSENT_TEXT,
  CURRENT_IMAGE_CONSENT_VERSION,
  EMAIL_VALIDATION_REGEX,
  MIN_PASSWORD_LENGTH,
  normalizeAndValidateBrazilianPhone,
  validatePrivacyNoticeAcceptance,
} from '../../domain/participantValidation';
import { type AuthenticatedSession, hashPassword, verifyPassword } from '../../security/authCrypto';
import { createSqliteAuthRepository } from '../auth/authRepository.sqlite';
import { createSqliteEvidenceValidationRepository } from '../evidenceValidation/evidenceValidationRepository.sqlite';
import { createSqliteMissionEngineRepository } from '../missionEngine/missionEngineRepository.sqlite';
import type {
  HealthPayload,
  ImageConsentPayload,
  ParticipantsBootstrapRepository,
  ParticipantsBootstrapResult,
  RegisterParticipantData,
  RegisterParticipantInput,
  UpdateImageConsentData,
  UpdateProfileResultData,
} from './participantsBootstrapRepository.types';

export function createSqliteParticipantsBootstrapRepository(
  targetDb: typeof db = db
): ParticipantsBootstrapRepository {
  const authRepo = createSqliteAuthRepository();
  const missionRepo = createSqliteMissionEngineRepository(targetDb);
  const evidenceRepo = createSqliteEvidenceValidationRepository({ targetDb });

  return {
    driver: 'sqlite',

    async getHealth(): Promise<HealthPayload> {
      return {
        status: 'ok',
        engine: 'node:sqlite (SQLite3)',
        driver: 'sqlite',
        rbac: 'enabled (PARTICIPANT | ADMIN)',
        hasConfiguredAdmin: await authRepo.hasAdminAccount(),
        timestamp: new Date().toISOString(),
      };
    },

    async getBootstrap(session: AuthenticatedSession | null): Promise<Record<string, unknown>> {
      const isAdmin = session?.role === 'ADMIN';
      const isParticipantSession = session?.role === 'PARTICIPANT';

      let authenticatedParticipant: Participant | null = null;
      if (session) {
        const bySession = targetDb
          .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
          .get(session.userId) as Record<string, unknown> | undefined;
        if (bySession) {
          authenticatedParticipant = mapParticipantRow(bySession);
        }
      }

      const missions = isAdmin
        ? (
            targetDb
              .prepare(
                'SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
              )
              .all() as Record<string, unknown>[]
          ).map(mapMissionRow)
        : authenticatedParticipant && isParticipantSession
        ? await missionRepo.getParticipantMissions(authenticatedParticipant.id)
        : (
            targetDb
              .prepare(
                'SELECT * FROM missions WHERE active = 1 ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
              )
              .all() as Record<string, unknown>[]
          ).map(mapMissionRow);

      if (authenticatedParticipant && isParticipantSession) {
        const refreshed = targetDb
          .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
          .get(authenticatedParticipant.id) as Record<string, unknown> | undefined;
        if (refreshed) authenticatedParticipant = mapParticipantRow(refreshed);
      }

      const guestParticipant = {
        id: '',
        name: '',
        nickname: '',
        email: '',
        phone: '',
        role: 'PARTICIPANT' as const,
        avatar: '',
        points: 0,
        rankingPosition: 0,
        completedMissionsCount: 0,
        visitedStartupsIds: [] as string[],
        registeredAt: '',
        status: 'Ativo' as const,
        privacy: {
          showNicknameInPublicRanking: true,
          allowActivityNotifications: false,
          shareStartupInterests: false,
        },
      };

      const participant = authenticatedParticipant || guestParticipant;
      const startups = (
        (isAdmin
          ? targetDb.prepare('SELECT * FROM startups').all()
          : targetDb.prepare('SELECT * FROM startups WHERE active = 1').all()) as Record<
          string,
          unknown
        >[]
      ).map(mapStartupRow);

      const qrCodes = (
        targetDb.prepare('SELECT * FROM qr_codes').all() as Record<string, unknown>[]
      ).map(mapQRCodeRow);

      const publicRanking = getPublicRankingFromDb(authenticatedParticipant?.id);
      const dailyRankings = getDailyRankingsFromDb(targetDb, {
        currentUserId: authenticatedParticipant?.id,
      });

      const settingsRow = targetDb
        .prepare('SELECT * FROM event_settings WHERE id = 1')
        .get() as Record<string, unknown>;
      const activeTimerRows = targetDb
        .prepare('SELECT timer_enabled FROM missions WHERE active = 1')
        .all() as Array<{ timer_enabled?: number | null }>;
      const eventSettings = mapEventSettingsRow(
        settingsRow,
        activeTimerRows.map((r) => r.timer_enabled)
      );

      const allParticipants = isAdmin
        ? (
            targetDb
              .prepare(
                "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
              )
              .all() as Record<string, unknown>[]
          ).map(mapParticipantRow)
        : [];

      const validationQueue = isAdmin
        ? await evidenceRepo.listAdminValidations()
        : authenticatedParticipant && isParticipantSession
        ? (() => {
            const participantRows = targetDb
              .prepare('SELECT * FROM mission_completions WHERE participant_id = ? ORDER BY rowid DESC')
              .all(authenticatedParticipant.id) as Record<string, unknown>[];
            const filesMap = getEvidenceFilesForCompletions(
              participantRows.map((r) => String(r.id)),
              targetDb
            );
            return participantRows.map((r) => mapValidationRow(r, filesMap.get(String(r.id))));
          })()
        : [];

      const pointsTransactions = isAdmin
        ? (
            targetDb.prepare('SELECT * FROM points_transactions ORDER BY rowid DESC').all() as Record<
              string,
              unknown
            >[]
          ).map(mapTransactionRow)
        : [];

      const governancePlans = isAdmin
        ? (
            targetDb.prepare('SELECT * FROM governance_plans ORDER BY code ASC').all() as Record<
              string,
              unknown
            >[]
          ).map(mapGovernancePlanRow)
        : [];

      const adminMetrics = isAdmin
        ? getAdminMetricsFromDb(targetDb)
        : {
            registeredParticipants: publicRanking.length,
            activeParticipants: 0,
            inactiveParticipants: publicRanking.length,
            startedMissions: 0,
            completedMissions: 0,
            expiredMissions: 0,
            missionCompletionRate: 0,
            averageCompletionSeconds: null,
            totalSpeedBonusAwarded: 0,
            qrCodesScanned: 0,
            registeredStartups: startups.length,
            totalPointsDistributed: 0,
            participationRate: 0,
            engagementByDay: [],
            participationByStartup: [],
            missionPerformance: [],
          };

      const homologations = (
        targetDb
          .prepare('SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC')
          .all() as Record<string, unknown>[]
      ).map(mapHomologationRow);

      return {
        participant,
        allParticipants,
        startups,
        missions,
        qrCodes,
        validationQueue,
        publicRanking,
        dailyRankings,
        homologations,
        pointsTransactions,
        eventSettings,
        governancePlans,
        adminMetrics,
        auth: {
          authenticated: Boolean(session && authenticatedParticipant),
          role: session && authenticatedParticipant ? session.role : null,
          userId: session && authenticatedParticipant ? session.userId : null,
          email: session && authenticatedParticipant ? session.email : null,
          hasConfiguredAdmin: await authRepo.hasAdminAccount(),
        },
      };
    },

    async registerParticipant(
      input: RegisterParticipantInput
    ): Promise<ParticipantsBootstrapResult<RegisterParticipantData>> {
      if (input.role && String(input.role).toUpperCase() === 'ADMIN') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PRIVILEGE_ESCALATION_BLOCKED',
          error:
            'Operação bloqueada (HTTP 403): não é permitido atribuir papel ADMIN pelo cadastro de participantes.',
        };
      }

      const privacyCheck = validatePrivacyNoticeAcceptance({
        privacyNoticeAccepted: input.privacyNoticeAccepted,
        privacyNoticeVersion: input.privacyNoticeVersion,
      });
      if (!privacyCheck.ok) return privacyCheck;

      const phoneCheck = normalizeAndValidateBrazilianPhone(input.phone);
      if (!phoneCheck.ok) {
        return { ok: false, httpStatus: 400, code: phoneCheck.code, error: phoneCheck.error };
      }

      const cleanName = (input.name || 'Participante Summit').trim();
      const cleanEmail = (input.email || `visitante.${Date.now()}@summit2026.br`)
        .trim()
        .toLowerCase();
      const nickname = cleanName.split(/\s+/)[0];
      const initials = computeInitialsFromName(cleanName);
      const passwordHash = input.password
        ? hashPassword(input.password)
        : hashPassword(crypto.randomUUID());
      const newId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowStr = new Date().toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        const existing = targetDb
          .prepare('SELECT id FROM participants WHERE LOWER(email) = ? LIMIT 1')
          .get(cleanEmail) as { id: string } | undefined;

        if (existing) {
          targetDb.exec('ROLLBACK;');
          return {
            ok: false,
            httpStatus: 409,
            code: 'EMAIL_ALREADY_REGISTERED',
            error: 'Este e-mail já possui cadastro. Faça login para acessar sua conta.',
          };
        }

        targetDb
          .prepare("UPDATE participants SET is_current_session = 0 WHERE UPPER(role) = 'PARTICIPANT'")
          .run();
        targetDb
          .prepare(`
            INSERT INTO participants (
              id, name, nickname, email, phone, password_hash, role, avatar, points, ranking_position,
              completed_missions_count, visited_startups_json,
              registered_at, status, show_nickname_in_public_ranking,
              allow_activity_notifications, share_startup_interests, is_current_session,
              privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
            ) VALUES (?, ?, ?, ?, ?, ?, 'PARTICIPANT', ?, 0, 1, 0, '[]', ?, 'Ativo', 1, 1, 0, 1, 1, ?, ?)
          `)
          .run(
            newId,
            cleanName,
            nickname,
            cleanEmail,
            phoneCheck.normalized,
            passwordHash,
            initials || 'PS',
            nowStr,
            privacyCheck.acceptedAt,
            privacyCheck.version
          );

        ensureParticipantFirstMissionUnlockedInDb(newId);
        recalculateRankingsInDb();
        targetDb.exec('COMMIT;');
      } catch (err: any) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // já revertida
        }
        if (String(err?.message || '').includes('UNIQUE constraint failed')) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EMAIL_ALREADY_REGISTERED',
            error: 'Este e-mail já possui cadastro. Faça login para acessar sua conta.',
          };
        }
        throw err;
      }

      const createdRow = targetDb
        .prepare('SELECT * FROM participants WHERE id = ?')
        .get(newId) as Record<string, unknown>;
      const user = mapParticipantRow(createdRow);
      const sessionToken = await authRepo.createSession({
        userId: user.id,
        email: user.email,
        role: 'PARTICIPANT',
      });

      return {
        ok: true,
        httpStatus: 201,
        data: {
          token: sessionToken.token,
          expiresAt: sessionToken.expiresAt,
          user,
          message: 'Cadastro gravado com sucesso no banco de dados SQLite!',
        },
      };
    },

    async recoverPassword(email: string): Promise<{ message: string }> {
      return {
        message: `Instruções de redefinição registradas para ${email} no servidor Express/SQLite.`,
      };
    },

    async listParticipants(): Promise<Participant[]> {
      recalculateRankingsInDb();
      const rows = targetDb
        .prepare(
          "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
        )
        .all() as Record<string, unknown>[];
      return rows.map(mapParticipantRow);
    },

    async getParticipantById(userId: string): Promise<Participant | null> {
      recalculateRankingsInDb();
      const row = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(userId) as Record<string, unknown> | undefined;
      return row ? mapParticipantRow(row) : null;
    },

    async updateParticipantProfile(
      participantId: string,
      rawBody: Record<string, unknown>,
      options?: { allowAdminFields?: boolean }
    ): Promise<ParticipantsBootstrapResult<UpdateProfileResultData>> {
      if (
        (rawBody.id !== undefined && String(rawBody.id) !== participantId) ||
        (rawBody.participantId !== undefined && String(rawBody.participantId) !== participantId)
      ) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'FORBIDDEN_OTHER_PARTICIPANT',
          error:
            'Operação bloqueada (HTTP 403): você só pode atualizar os seus próprios dados cadastrais.',
        };
      }

      if (
        !options?.allowAdminFields &&
        (rawBody.role !== undefined ||
          rawBody.isAdmin !== undefined ||
          rawBody.permissions !== undefined ||
          rawBody.points !== undefined ||
          rawBody.completedMissionsCount !== undefined ||
          rawBody.completed_missions_count !== undefined ||
          rawBody.rankingPosition !== undefined ||
          rawBody.ranking_position !== undefined ||
          rawBody.status !== undefined ||
          rawBody.visitedStartupsIds !== undefined)
      ) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PROTECTED_FIELD_MUTATION_BLOCKED',
          error:
            'Operação bloqueada (HTTP 403): não é permitido alterar papel, permissões, pontuação ou progresso por esta rota.',
        };
      }

      const currentRow = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(participantId) as Record<string, unknown> | undefined;
      if (!currentRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'PARTICIPANT_NOT_FOUND',
          error: 'Participante não encontrado.',
        };
      }

      const current = mapParticipantRow(currentRow);
      const rawName = rawBody.name !== undefined ? String(rawBody.name).trim() : current.name;
      if (!rawName || rawName.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_NAME',
          error: 'Informe um nome completo válido (mínimo 2 caracteres).',
        };
      }

      const rawEmail =
        rawBody.email !== undefined
          ? String(rawBody.email).trim().toLowerCase()
          : current.email.toLowerCase();
      if (!rawEmail || !EMAIL_VALIDATION_REGEX.test(rawEmail)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_EMAIL',
          error: 'Informe um endereço de e-mail válido.',
        };
      }

      const emailOwner = targetDb
        .prepare('SELECT id FROM participants WHERE LOWER(email) = ? AND id != ? LIMIT 1')
        .get(rawEmail, participantId) as { id: string } | undefined;
      if (emailOwner) {
        return {
          ok: false,
          httpStatus: 409,
          code: 'EMAIL_ALREADY_IN_USE',
          error: 'Este e-mail já está cadastrado para outro participante.',
        };
      }

      let nextPhone: string | null = current.phone ?? null;
      if (rawBody.phone !== undefined) {
        const phoneCheck = normalizeAndValidateBrazilianPhone(rawBody.phone);
        if (!phoneCheck.ok) {
          return { ok: false, httpStatus: 400, code: phoneCheck.code, error: phoneCheck.error };
        }
        nextPhone = phoneCheck.normalized;
      }

      const currentPassword =
        typeof rawBody.currentPassword === 'string' ? rawBody.currentPassword : '';
      const newPassword = typeof rawBody.newPassword === 'string' ? rawBody.newPassword : '';
      const confirmNewPassword =
        typeof rawBody.confirmNewPassword === 'string' ? rawBody.confirmNewPassword : '';
      const wantsPasswordChange = Boolean(currentPassword || newPassword || confirmNewPassword);
      let nextPasswordHash: string | null = null;

      if (wantsPasswordChange) {
        if (!currentPassword) {
          return {
            ok: false,
            httpStatus: 400,
            code: 'CURRENT_PASSWORD_REQUIRED',
            error: 'Informe sua senha atual para definir uma nova senha.',
          };
        }
        if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
          return {
            ok: false,
            httpStatus: 400,
            code: 'WEAK_PASSWORD',
            error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
          };
        }
        if (newPassword !== confirmNewPassword) {
          return {
            ok: false,
            httpStatus: 400,
            code: 'PASSWORD_MISMATCH',
            error: 'A nova senha e a confirmação não coincidem.',
          };
        }
        const storedHash = currentRow.password_hash ? String(currentRow.password_hash) : null;
        if (!verifyPassword(currentPassword, storedHash)) {
          return {
            ok: false,
            httpStatus: 401,
            code: 'INVALID_CURRENT_PASSWORD',
            error: 'A senha atual informada está incorreta.',
          };
        }
        nextPasswordHash = hashPassword(newPassword);
      }

      const nextNickname =
        rawBody.nickname !== undefined && String(rawBody.nickname).trim().length > 0
          ? String(rawBody.nickname).trim()
          : rawName.split(/\s+/)[0];
      const nextAvatar = computeInitialsFromName(rawName);

      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        if (nextPasswordHash) {
          targetDb
            .prepare(
              'UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ?, password_hash = ? WHERE id = ?'
            )
            .run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, nextPasswordHash, participantId);
        } else {
          targetDb
            .prepare(
              'UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ? WHERE id = ?'
            )
            .run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, participantId);
        }
        if (rawEmail !== current.email.toLowerCase()) {
          targetDb
            .prepare('UPDATE auth_sessions SET user_email = ? WHERE user_id = ? AND revoked = 0')
            .run(rawEmail, participantId);
        }
        targetDb.exec('COMMIT;');
      } catch (err) {
        targetDb.exec('ROLLBACK;');
        throw err;
      }

      recalculateRankingsInDb();
      const updatedRow = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(participantId) as Record<string, unknown>;

      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          participant: mapParticipantRow(updatedRow),
          passwordChanged: Boolean(nextPasswordHash),
          message: nextPasswordHash
            ? 'Dados cadastrais e senha atualizados com sucesso.'
            : 'Dados cadastrais atualizados com sucesso.',
        },
      };
    },

    async getImageConsent(
      userId: string
    ): Promise<ParticipantsBootstrapResult<ImageConsentPayload>> {
      const row = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(userId) as Record<string, unknown> | undefined;
      if (!row) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão inválida ou usuário não encontrado.',
        };
      }
      const current = mapParticipantRow(row);
      return {
        ok: true,
        httpStatus: 200,
        data: {
          authorized: Boolean(current.imagePublicityConsent),
          updatedAt: current.imagePublicityConsentUpdatedAt ?? null,
          version: current.imagePublicityConsentVersion ?? null,
          currentVersion: CURRENT_IMAGE_CONSENT_VERSION,
          consentText: CURRENT_IMAGE_CONSENT_TEXT,
          optional: true,
          legalBasis: 'Consentimento livre, informado e revogável (LGPD, Art. 7º, I)',
          validationNote:
            'O envio de evidências para validação de missões independe desta autorização e permanece privado.',
        },
      };
    },

    async updateImageConsent(
      userId: string,
      authorized: unknown
    ): Promise<ParticipantsBootstrapResult<UpdateImageConsentData>> {
      if (typeof authorized !== 'boolean') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_CONSENT_VALUE',
          error: 'Informe o campo booleano "authorized" (true ou false).',
        };
      }
      const row = targetDb
        .prepare('SELECT id FROM participants WHERE id = ? LIMIT 1')
        .get(userId);
      if (!row) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão inválida ou usuário não encontrado.',
        };
      }
      const updatedAt = new Date().toISOString();
      targetDb
        .prepare(
          `UPDATE participants
           SET image_publicity_consent = ?,
               image_publicity_consent_updated_at = ?,
               image_publicity_consent_version = ?
           WHERE id = ?`
        )
        .run(authorized ? 1 : 0, updatedAt, CURRENT_IMAGE_CONSENT_VERSION, userId);

      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          authorized,
          updatedAt,
          version: CURRENT_IMAGE_CONSENT_VERSION,
          message: authorized
            ? 'Autorização opcional para divulgação pública de imagem registrada com sucesso.'
            : 'Autorização para divulgação pública de imagem revogada. A revogação não impede sua participação nem o envio de evidências.',
        },
      };
    },

    async updateParticipantStatus(
      participantId: string,
      status: string,
      role?: string
    ): Promise<ParticipantsBootstrapResult<Participant[]>> {
      if (role !== undefined) {
        return {
          ok: false,
          httpStatus: 403,
          error: 'Não é permitido alterar o papel (role) de usuários por este endpoint.',
        };
      }
      targetDb.prepare('UPDATE participants SET status = ? WHERE id = ?').run(status, participantId);
      const rows = targetDb
        .prepare(
          "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
        )
        .all() as Record<string, unknown>[];
      return { ok: true, httpStatus: 200, data: rows.map(mapParticipantRow) };
    },
  };
}
