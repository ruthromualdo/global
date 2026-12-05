import crypto from 'node:crypto';
import type { Pool } from 'pg';
import type { Participant, QRCode } from '../../../src/types';
import {
  isPgUniqueViolation,
  parseJsonField,
  type PgClientLike,
  toBool,
  toSafeNumber,
  withPgTransaction,
} from '../../db/pgHelpers';
import {
  computeInitialsFromName,
  CURRENT_IMAGE_CONSENT_TEXT,
  CURRENT_IMAGE_CONSENT_VERSION,
  EMAIL_VALIDATION_REGEX,
  MIN_PASSWORD_LENGTH,
  normalizeAndValidateBrazilianPhone,
  validatePrivacyNoticeAcceptance,
} from '../../domain/participantValidation';
import {
  type AuthenticatedSession,
  hashPassword,
  normalizeUserRole,
  verifyPassword,
} from '../../security/authCrypto';
import { createPgAuthRepository } from '../auth/authRepository.pg';
import { createPgCatalogAdminRepository } from '../catalogAdmin/catalogAdminRepository.pg';
import { createPgEvidenceValidationRepository } from '../evidenceValidation/evidenceValidationRepository.pg';
import { createPgMissionEngineRepository } from '../missionEngine/missionEngineRepository.pg';
import { createPgRankingHomologationRepository } from '../rankingHomologation/rankingHomologationRepository.pg';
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

export interface PgParticipantsBootstrapRepositoryOptions {
  schemaName?: string;
}

type Queryable = Pick<PgClientLike, 'query'>;

function mapPgParticipantRow(row: Record<string, unknown>, dynamicRank?: number): Participant {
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
    rankingPosition: dynamicRank ?? toSafeNumber(row.ranking_position, 0),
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

function mapPgQRCodeRow(row: Record<string, unknown>): QRCode {
  return {
    id: String(row.id),
    code: String(row.code),
    label: String(row.label),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    missionId: String(row.mission_id),
    missionTitle: String(row.mission_title),
    points: toSafeNumber(row.points, 0),
    scansCount: toSafeNumber(row.scans_count, 0),
    active: toBool(row.active, true),
    createdAt: String(row.created_at),
  };
}

export function createPgParticipantsBootstrapRepository(
  pool: Pool,
  options: PgParticipantsBootstrapRepositoryOptions = {}
): ParticipantsBootstrapRepository {
  const schemaName = options.schemaName;
  if (schemaName && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inválido: "${schemaName}"`);
  }

  const authRepo = createPgAuthRepository(pool, { schemaName });
  const catalogRepo = createPgCatalogAdminRepository(pool, { schemaName });
  const missionRepo = createPgMissionEngineRepository(pool, { schemaName });
  const evidenceRepo = createPgEvidenceValidationRepository(pool, { schemaName });
  const rankingRepo = createPgRankingHomologationRepository(pool, { schemaName });

  async function runTx<T>(fn: (client: PgClientLike) => Promise<T>): Promise<T> {
    return withPgTransaction(pool, async (client) => {
      if (schemaName) {
        await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      }
      return fn(client);
    });
  }

  async function runRead<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
    if (!schemaName) {
      return fn(pool);
    }
    return runTx(fn);
  }

  async function listParticipantsPg(client: Queryable): Promise<Participant[]> {
    const res = await client.query<Record<string, unknown>>(
      `SELECT p.*,
              ROW_NUMBER() OVER (
                ORDER BY p.points DESC, p.completed_missions_count DESC, p.registered_at ASC
              ) AS dyn_rank
       FROM participants p
       WHERE UPPER(p.role) = 'PARTICIPANT'
       ORDER BY dyn_rank ASC`
    );
    return res.rows.map((r) => mapPgParticipantRow(r, toSafeNumber(r.dyn_rank, 1)));
  }

  async function getParticipantByIdPg(
    client: Queryable,
    userId: string
  ): Promise<Participant | null> {
    const res = await client.query<Record<string, unknown>>(
      `WITH ranked AS (
         SELECT p.*,
                ROW_NUMBER() OVER (
                  ORDER BY p.points DESC, p.completed_missions_count DESC, p.registered_at ASC
                ) AS dyn_rank
         FROM participants p
         WHERE UPPER(p.role) = 'PARTICIPANT'
       )
       SELECT r.* FROM ranked r WHERE r.id = $1
       UNION ALL
       SELECT p.*, 0 AS dyn_rank FROM participants p WHERE p.id = $1 AND UPPER(p.role) != 'PARTICIPANT'
       LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return mapPgParticipantRow(row, toSafeNumber(row.dyn_rank, 0));
  }

  return {
    driver: 'postgres',

    async getHealth(): Promise<HealthPayload> {
      const hasConfiguredAdmin = await authRepo.hasAdminAccount();
      return {
        status: 'ok',
        engine: 'PostgreSQL (pg)',
        driver: 'postgres',
        rbac: 'enabled (PARTICIPANT | ADMIN)',
        hasConfiguredAdmin,
        timestamp: new Date().toISOString(),
      };
    },

    async getBootstrap(session: AuthenticatedSession | null): Promise<Record<string, unknown>> {
      const isAdmin = session?.role === 'ADMIN';
      const isParticipantSession = session?.role === 'PARTICIPANT';

      let authenticatedParticipant: Participant | null = null;
      if (session) {
        authenticatedParticipant = await runRead((client) =>
          getParticipantByIdPg(client, session.userId)
        );
      }

      const missions = isAdmin
        ? await catalogRepo.listAllMissions()
        : authenticatedParticipant && isParticipantSession
        ? await missionRepo.getParticipantMissions(authenticatedParticipant.id)
        : await catalogRepo.listActiveMissions();

      if (authenticatedParticipant && isParticipantSession) {
        const refreshed = await runRead((client) =>
          getParticipantByIdPg(client, authenticatedParticipant!.id)
        );
        if (refreshed) authenticatedParticipant = refreshed;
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
      const startups = await catalogRepo.listStartups(isAdmin);
      const qrCodes = await runRead(async (client) => {
        const res = await client.query<Record<string, unknown>>('SELECT * FROM qr_codes');
        return res.rows.map(mapPgQRCodeRow);
      });
      const publicRanking = await rankingRepo.getPublicRanking(authenticatedParticipant?.id);
      const dailyRankings = await rankingRepo.getDailyRankings({
        currentUserId: authenticatedParticipant?.id,
      });
      const eventSettings = await catalogRepo.getEventSettings();
      const allParticipants = isAdmin ? await runRead((client) => listParticipantsPg(client)) : [];
      const validationQueue = isAdmin
        ? await evidenceRepo.listAdminValidations()
        : authenticatedParticipant && isParticipantSession
        ? await evidenceRepo.listParticipantEvidences(authenticatedParticipant.id)
        : [];
      const pointsTransactions = isAdmin ? await rankingRepo.listTransactions() : [];
      const governancePlans = isAdmin ? await catalogRepo.listGovernancePlans() : [];
      const adminMetrics = isAdmin
        ? await rankingRepo.getAdminMetrics()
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
      const homPayload = await rankingRepo.listHomologationsWithSnapshots();
      const hasConfiguredAdmin = await authRepo.hasAdminAccount();

      return {
        participant,
        allParticipants,
        startups,
        missions,
        qrCodes,
        validationQueue,
        publicRanking,
        dailyRankings,
        homologations: homPayload.homologations,
        pointsTransactions,
        eventSettings,
        governancePlans,
        adminMetrics,
        auth: {
          authenticated: Boolean(session && authenticatedParticipant),
          role: session && authenticatedParticipant ? session.role : null,
          userId: session && authenticatedParticipant ? session.userId : null,
          email: session && authenticatedParticipant ? session.email : null,
          hasConfiguredAdmin,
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
      if (!privacyCheck.ok) {
        return privacyCheck;
      }

      const phoneCheck = normalizeAndValidateBrazilianPhone(input.phone);
      if (!phoneCheck.ok) {
        return {
          ok: false,
          httpStatus: 400,
          code: phoneCheck.code,
          error: phoneCheck.error,
        };
      }

      const eventId = (input.eventId || 'default').trim() || 'default';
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
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      try {
        const user = await runTx<Participant>(async (client) => {
          const existing = await client.query<{ id: string }>(
            'SELECT id FROM participants WHERE event_id = $1 AND LOWER(email) = $2 LIMIT 1',
            [eventId, cleanEmail]
          );
          if (existing.rows[0]) {
            throw Object.assign(new Error('EMAIL_ALREADY_REGISTERED'), {
              customResult: {
                ok: false,
                httpStatus: 409,
                code: 'EMAIL_ALREADY_REGISTERED',
                error: 'Este e-mail já possui cadastro. Faça login para acessar sua conta.',
              } as ParticipantsBootstrapResult<RegisterParticipantData>,
            });
          }

          const inserted = await client.query<Record<string, unknown>>(
            `INSERT INTO participants (
               id, event_id, name, nickname, email, phone, password_hash, role, avatar,
               points, ranking_position, completed_missions_count, visited_startups_json,
               registered_at, status, show_nickname_in_public_ranking,
               allow_activity_notifications, share_startup_interests, is_current_session,
               privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7, 'PARTICIPANT', $8,
               0, 1, 0, '[]'::jsonb,
               $9, 'Ativo', TRUE,
               TRUE, FALSE, FALSE,
               TRUE, $10, $11
             ) RETURNING *`,
            [
              newId,
              eventId,
              cleanName,
              nickname,
              cleanEmail,
              phoneCheck.normalized,
              passwordHash,
              initials || 'PS',
              nowStr,
              privacyCheck.acceptedAt,
              privacyCheck.version,
            ]
          );
          return mapPgParticipantRow(inserted.rows[0]);
        });

        await missionRepo.ensureParticipantFirstMissionUnlocked(user.id);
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
            message: 'Cadastro gravado com sucesso no banco de dados PostgreSQL!',
          },
        };
      } catch (err: any) {
        if (err?.customResult) {
          return err.customResult;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EMAIL_ALREADY_REGISTERED',
            error: 'Este e-mail já possui cadastro. Faça login para acessar sua conta.',
          };
        }
        throw err;
      }
    },

    async recoverPassword(email: string): Promise<{ message: string }> {
      return {
        message: `Instruções de redefinição registradas para ${email} no servidor Express/PostgreSQL.`,
      };
    },

    async listParticipants(): Promise<Participant[]> {
      return runRead((client) => listParticipantsPg(client));
    },

    async getParticipantById(userId: string): Promise<Participant | null> {
      return runRead((client) => getParticipantByIdPg(client, userId));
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

      try {
        const data = await runTx<UpdateProfileResultData>(async (client) => {
          const curRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
            [participantId]
          );
          const currentRow = curRes.rows[0];
          if (!currentRow) {
            throw Object.assign(new Error('PARTICIPANT_NOT_FOUND'), {
              customResult: {
                ok: false,
                httpStatus: 404,
                code: 'PARTICIPANT_NOT_FOUND',
                error: 'Participante não encontrado.',
              },
            });
          }

          const current = mapPgParticipantRow(currentRow);
          const rawName = rawBody.name !== undefined ? String(rawBody.name).trim() : current.name;
          if (!rawName || rawName.length < 2) {
            throw Object.assign(new Error('INVALID_NAME'), {
              customResult: {
                ok: false,
                httpStatus: 400,
                code: 'INVALID_NAME',
                error: 'Informe um nome completo válido (mínimo 2 caracteres).',
              },
            });
          }

          const rawEmail =
            rawBody.email !== undefined
              ? String(rawBody.email).trim().toLowerCase()
              : current.email.toLowerCase();
          if (!rawEmail || !EMAIL_VALIDATION_REGEX.test(rawEmail)) {
            throw Object.assign(new Error('INVALID_EMAIL'), {
              customResult: {
                ok: false,
                httpStatus: 400,
                code: 'INVALID_EMAIL',
                error: 'Informe um endereço de e-mail válido.',
              },
            });
          }

          const eventId = String(currentRow.event_id || 'default');
          const ownerRes = await client.query<{ id: string }>(
            'SELECT id FROM participants WHERE event_id = $1 AND LOWER(email) = $2 AND id != $3 LIMIT 1',
            [eventId, rawEmail, participantId]
          );
          if (ownerRes.rows[0]) {
            throw Object.assign(new Error('EMAIL_ALREADY_IN_USE'), {
              customResult: {
                ok: false,
                httpStatus: 409,
                code: 'EMAIL_ALREADY_IN_USE',
                error: 'Este e-mail já está cadastrado para outro participante.',
              },
            });
          }

          let nextPhone: string | null = current.phone ?? null;
          if (rawBody.phone !== undefined) {
            const phoneCheck = normalizeAndValidateBrazilianPhone(rawBody.phone);
            if (!phoneCheck.ok) {
              throw Object.assign(new Error(phoneCheck.code), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: phoneCheck.code,
                  error: phoneCheck.error,
                },
              });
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
              throw Object.assign(new Error('CURRENT_PASSWORD_REQUIRED'), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: 'CURRENT_PASSWORD_REQUIRED',
                  error: 'Informe sua senha atual para definir uma nova senha.',
                },
              });
            }
            if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
              throw Object.assign(new Error('WEAK_PASSWORD'), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: 'WEAK_PASSWORD',
                  error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
                },
              });
            }
            if (newPassword !== confirmNewPassword) {
              throw Object.assign(new Error('PASSWORD_MISMATCH'), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: 'PASSWORD_MISMATCH',
                  error: 'A nova senha e a confirmação não coincidem.',
                },
              });
            }
            const storedHash = currentRow.password_hash ? String(currentRow.password_hash) : null;
            if (!verifyPassword(currentPassword, storedHash)) {
              throw Object.assign(new Error('INVALID_CURRENT_PASSWORD'), {
                customResult: {
                  ok: false,
                  httpStatus: 401,
                  code: 'INVALID_CURRENT_PASSWORD',
                  error: 'A senha atual informada está incorreta.',
                },
              });
            }
            nextPasswordHash = hashPassword(newPassword);
          }

          const nextNickname =
            rawBody.nickname !== undefined && String(rawBody.nickname).trim().length > 0
              ? String(rawBody.nickname).trim()
              : rawName.split(/\s+/)[0];
          const nextAvatar = computeInitialsFromName(rawName);

          if (nextPasswordHash) {
            await client.query(
              'UPDATE participants SET name = $1, nickname = $2, email = $3, phone = $4, avatar = $5, password_hash = $6 WHERE id = $7',
              [rawName, nextNickname, rawEmail, nextPhone, nextAvatar, nextPasswordHash, participantId]
            );
          } else {
            await client.query(
              'UPDATE participants SET name = $1, nickname = $2, email = $3, phone = $4, avatar = $5 WHERE id = $6',
              [rawName, nextNickname, rawEmail, nextPhone, nextAvatar, participantId]
            );
          }

          if (rawEmail !== current.email.toLowerCase()) {
            await client.query(
              'UPDATE auth_sessions SET user_email = $1 WHERE user_id = $2 AND revoked = FALSE',
              [rawEmail, participantId]
            );
          }

          const updated = await getParticipantByIdPg(client, participantId);
          return {
            ok: true,
            participant: updated!,
            passwordChanged: Boolean(nextPasswordHash),
            message: nextPasswordHash
              ? 'Dados cadastrais e senha atualizados com sucesso.'
              : 'Dados cadastrais atualizados com sucesso.',
          };
        });

        return { ok: true, httpStatus: 200, data };
      } catch (err: any) {
        if (err?.customResult) return err.customResult;
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EMAIL_ALREADY_IN_USE',
            error: 'Este e-mail já está cadastrado para outro participante.',
          };
        }
        throw err;
      }
    },

    async getImageConsent(
      userId: string
    ): Promise<ParticipantsBootstrapResult<ImageConsentPayload>> {
      const current = await runRead((client) => getParticipantByIdPg(client, userId));
      if (!current) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão inválida ou usuário não encontrado.',
        };
      }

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

      const updatedAt = new Date().toISOString();
      const updated = await runTx<boolean>(async (client) => {
        const res = await client.query(
          `UPDATE participants
           SET image_publicity_consent = $1,
               image_publicity_consent_updated_at = $2,
               image_publicity_consent_version = $3
           WHERE id = $4`,
          [authorized, updatedAt, CURRENT_IMAGE_CONSENT_VERSION, userId]
        );
        return (res.rowCount || 0) > 0;
      });

      if (!updated) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão inválida ou usuário não encontrado.',
        };
      }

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

      const list = await runTx<Participant[]>(async (client) => {
        await client.query('UPDATE participants SET status = $1 WHERE id = $2', [
          status,
          participantId,
        ]);
        return listParticipantsPg(client);
      });

      return { ok: true, httpStatus: 200, data: list };
    },
  };
}
