import type { QueryResult, QueryResultRow } from 'pg';
import type {
  EventSettings,
  GovernancePlan,
  Mission,
  Participant,
  Startup,
  UserRole,
} from '../../../src/types';
import { distributeWeightedCircuitPoints } from '../../domain/circuitScoringMath';
import { resolveEventTimersEnabled } from '../../domain/eventTimerConfig';
import { CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY } from '../missionEngine/missionEngineRepository.types';
import {
  isPgFkViolation,
  isPgUniqueViolation,
  parseJsonField,
  type PgClientLike,
  type PgPoolLike,
  toBool,
  toSafeNumber,
  withPgTransaction,
} from '../../db/pgHelpers';
import { hashPassword, normalizeUserRole } from '../../security/authCrypto';
import {
  ALLOWED_ADMIN_USER_STATUSES,
  type CatalogAdminRepository,
  computeUserInitials,
  type CreateAdminUserInput,
  type CreateStartupInput,
  EMAIL_VALIDATION_REGEX,
  MAX_MISSION_TIMER_MINUTES_CFG,
  MIN_ADMIN_USER_PASSWORD_LENGTH,
  MIN_MISSION_TIMER_MINUTES_CFG,
  normalizeAdminUserRoleValue,
  type RepoResult,
  type UpdateAdminUserInput,
  type UpdateEventSettingsInput,
  type UpdateGovernancePlanInput,
  type UpdateStartupInput,
} from './catalogAdminRepository.types';

export interface PgCatalogAdminRepositoryOptions {
  /**
   * Schema PostgreSQL opcional (uso exclusivo em testes isolados).
   * Aplica `SET LOCAL search_path` dentro de transação sem vazar para o pool.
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

function mapPgStartupRow(row: Record<string, unknown>): Startup {
  return {
    id: String(row.id),
    name: String(row.name),
    shortName: String(row.short_name),
    tagline: String(row.tagline),
    description: String(row.description),
    category: String(row.category),
    solutionPresentation: String(row.solution_presentation),
    boothNumber: String(row.booth_number),
    logoText: String(row.logo_text),
    availablePoints: toSafeNumber(row.available_points, 0),
    active: toBool(row.active, true),
    isConfigurableGuest: toBool(row.is_configurable_guest, false),
    website: row.website ? String(row.website) : undefined,
    instagramUrl: row.instagram_url ? String(row.instagram_url) : undefined,
    logoPath: row.logo_path ? String(row.logo_path) : undefined,
  };
}

const VALID_EVIDENCE_TYPES = new Set([
  'photo',
  'print',
  'video',
  'photo_or_video',
  'text',
  'file',
  'both',
]);

function mapPgMissionRow(row: Record<string, unknown>): Mission {
  const rawEvType = row.evidence_type ? String(row.evidence_type) : '';
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    category: row.category as Mission['category'],
    points: toSafeNumber(row.points, 0),
    estimatedTime: String(row.estimated_time),
    status: row.status as Mission['status'],
    period: String(row.period),
    completionCriteria: String(row.completion_criteria),
    active: toBool(row.active, true),
    qrCodeRequired: row.qr_code_required ? String(row.qr_code_required) : undefined,
    quizQuestions: row.quiz_questions_json
      ? parseJsonField<Mission['quizQuestions']>(row.quiz_questions_json, undefined)
      : undefined,
    timerMinutes:
      row.timer_minutes !== null && row.timer_minutes !== undefined
        ? toSafeNumber(row.timer_minutes, 5)
        : null,
    timerEnabled:
      row.timer_enabled === undefined || row.timer_enabled === null
        ? true
        : toBool(row.timer_enabled, true),
    sequenceOrder:
      row.sequence_order !== null && row.sequence_order !== undefined
        ? toSafeNumber(row.sequence_order, 0)
        : undefined,
    trackId: row.track_id ? String(row.track_id) : null,
    relativeWeight:
      row.relative_weight !== null && row.relative_weight !== undefined
        ? toSafeNumber(row.relative_weight, 10)
        : 10,
    unlockPoints:
      row.unlock_points !== null && row.unlock_points !== undefined
        ? toSafeNumber(row.unlock_points, 0)
        : undefined,
    completionPoints:
      row.completion_points !== null && row.completion_points !== undefined
        ? toSafeNumber(row.completion_points, 0)
        : undefined,
    maxSpeedBonus:
      row.max_speed_bonus !== null && row.max_speed_bonus !== undefined
        ? toSafeNumber(row.max_speed_bonus, 0)
        : undefined,
    requiresEvidence: toBool(row.requires_evidence, false),
    evidenceType: VALID_EVIDENCE_TYPES.has(rawEvType)
      ? (rawEvType as Mission['evidenceType'])
      : undefined,
    requiredEvidenceCount: Math.max(1, toSafeNumber(row.required_evidence_count, 1)),
    maxVideoSeconds:
      row.max_video_seconds !== null && row.max_video_seconds !== undefined
        ? toSafeNumber(row.max_video_seconds, 0)
        : null,
    allowSharedEvidence: toBool(row.allow_shared_evidence, false),
    externalLink: row.external_link ? String(row.external_link) : undefined,
    availableFrom: row.available_from ? String(row.available_from) : null,
  };
}

function mapPgEventSettingsRow(
  row: Record<string, unknown>,
  activeMissionTimerFlags?: Array<boolean | number | null | undefined>
): EventSettings {
  return {
    eventName: String(row.event_name),
    editionYear: toSafeNumber(row.edition_year, 2026),
    dates: String(row.dates),
    location: String(row.location),
    city: String(row.city),
    description: String(row.description),
    activePeriod: String(row.active_period),
    scoringRules: parseJsonField<EventSettings['scoringRules']>(row.scoring_rules_json, []),
    tieBreakerCriteria: parseJsonField<EventSettings['tieBreakerCriteria']>(
      row.tie_breaker_criteria_json,
      []
    ),
    rewardsEnabled: toBool(row.rewards_enabled, false),
    rewardsLegalNote: String(row.rewards_legal_note),
    rewardsDescription: String(row.rewards_description),
    defaultMissionTimerMinutes: toSafeNumber(row.default_mission_timer_minutes, 5),
    timersEnabled: resolveEventTimersEnabled({
      eventSettingsRow: row,
      activeMissionTimerFlags,
    }),
  };
}

function mapPgGovernancePlanRow(row: Record<string, unknown>): GovernancePlan {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    objective: String(row.objective),
    description: String(row.description),
    responsible: String(row.responsible),
    indicators: String(row.indicators),
    status: row.status as GovernancePlan['status'],
    relatedDocuments: parseJsonField<GovernancePlan['relatedDocuments']>(
      row.related_documents_json,
      []
    ),
  };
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

/**
 * Implementação PostgreSQL pura dos módulos da Etapa 3.3:
 * Startups, Catálogo de Missões (leitura/toggle com paridade completa de compactação e redistribuição dos 1.000 pts),
 * Configurações, Governança e Usuários Administrativos.
 */
export function createPgCatalogAdminRepository(
  pool: PgQueryablePool,
  options: PgCatalogAdminRepositoryOptions = {}
): CatalogAdminRepository {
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

  async function hasOfficialCircuitStartedPg(client: PgClientLike): Promise<boolean> {
    const { rows } = await client.query<{ total_activity: string | number }>(`
      SELECT (
        (SELECT COUNT(*)
         FROM participant_missions pm
         INNER JOIN missions m ON pm.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
           AND (
             pm.status IN ('Em andamento', 'Aguardando validação', 'Concluída')
             OR pm.started_at_ms IS NOT NULL
             OR pm.completed_at_ms IS NOT NULL
           )
        ) +
        (SELECT COUNT(*)
         FROM mission_completions mc
         INNER JOIN missions m ON mc.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        ) +
        (SELECT COUNT(*)
         FROM points_transactions pt
         INNER JOIN missions m ON pt.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        ) +
        (SELECT COUNT(*)
         FROM qr_scans qs
         INNER JOIN qr_codes q ON qs.qr_code_id = q.id
         INNER JOIN missions m ON q.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        )
      ) AS total_activity
    `);
    return toSafeNumber(rows[0]?.total_activity, 0) > 0;
  }

  async function hasActiveDefaultMissionTimerPg(
    client: PgClientLike,
    nowMs: number
  ): Promise<boolean> {
    const { rows } = await client.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count
       FROM participant_missions pm
       INNER JOIN missions m ON m.id = pm.mission_id
       WHERE m.active = TRUE
         AND m.sequence_order IS NOT NULL
         AND m.timer_minutes IS NULL
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > $1)`,
      [nowMs]
    );
    return toSafeNumber(rows[0]?.count, 0) > 0;
  }

  async function compactCircuitSequencesPg(client: PgClientLike): Promise<void> {
    await client.query(
      'UPDATE missions SET sequence_order = NULL WHERE active = FALSE AND sequence_order IS NOT NULL'
    );

    const activeRes = await client.query<{
      id: string;
      sequence_order: number | string;
      track_key: string;
    }>(`
      SELECT id, sequence_order, COALESCE(track_id, 'default') AS track_key
      FROM missions
      WHERE active = TRUE AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, id ASC
      FOR UPDATE
    `);

    if (activeRes.rows.length === 0) {
      return;
    }

    const byTrack = new Map<string, { id: string; sequence_order: number }[]>();
    for (const row of activeRes.rows) {
      const list = byTrack.get(row.track_key) || [];
      list.push({ id: row.id, sequence_order: toSafeNumber(row.sequence_order, 0) });
      byTrack.set(row.track_key, list);
    }

    for (const [, list] of byTrack.entries()) {
      for (let i = 0; i < list.length; i++) {
        await client.query('UPDATE missions SET sequence_order = $1 WHERE id = $2', [
          -(i + 1),
          list[i].id,
        ]);
      }
    }

    await client.query(
      'UPDATE missions SET sequence_order = -sequence_order WHERE sequence_order < 0'
    );
  }

  async function recalculateCircuitMissionPointsPg(client: PgClientLike): Promise<void> {
    const candidateRes = await client.query<{
      id: string;
      title: string;
      sequence_order: number | string;
      track_key: string;
      relative_weight: number | string;
    }>(`
      SELECT id, title, sequence_order, COALESCE(track_id, 'default') AS track_key,
             COALESCE(relative_weight, 10) AS relative_weight
      FROM missions
      WHERE active = TRUE AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, id ASC
    `);

    const candidateRows = candidateRes.rows;
    if (candidateRows.length === 0) {
      throw new Error(
        'Nenhuma missão oficial ativa encontrada no circuito para redistribuição de pontuação.'
      );
    }

    const byTrack = new Map<string, typeof candidateRows>();
    for (const row of candidateRows) {
      const trackKey = String(row.track_key || 'default');
      const list = byTrack.get(trackKey) || [];
      list.push(row);
      byTrack.set(trackKey, list);
    }

    for (const [trackKey, trackRows] of byTrack.entries()) {
      const seenOrders = new Set<number>();
      for (const row of trackRows) {
        const seq = toSafeNumber(row.sequence_order, -1);
        if (!Number.isInteger(seq) || seq < 1) {
          throw new Error(
            `Ordem sequencial inválida detectada na missão "${row.title}" (ID: ${row.id}, trilha: ${trackKey}): ${row.sequence_order}. Deve ser um número inteiro positivo.`
          );
        }
        if (seenOrders.has(seq)) {
          throw new Error(
            `Ordem sequencial duplicada detectada na trilha "${trackKey}": posição ${seq} utilizada por mais de uma missão.`
          );
        }
        seenOrders.add(seq);
      }

      for (let i = 0; i < trackRows.length; i++) {
        const row = trackRows[i];
        const seq = toSafeNumber(row.sequence_order, -1);
        const expected = i + 1;
        if (seq !== expected) {
          throw new Error(
            `A sequência da trilha "${trackKey}" não é contígua a partir de 1: esperava posição ${expected}, mas encontrou posição ${seq} na missão "${row.title}" (ID: ${row.id}).`
          );
        }
      }
    }

    const weights = candidateRows.map((row) => {
      const w = toSafeNumber(row.relative_weight, 10);
      return Number.isFinite(w) && w > 0 ? w : 10;
    });

    // Reutiliza exatamente a mesma regra matemática pura do circuito oficial (80/720/200 = 1.000 pts)
    const distributions = distributeWeightedCircuitPoints(weights);

    for (let i = 0; i < candidateRows.length; i++) {
      const row = candidateRows[i];
      const dist = distributions[i];
      await client.query(
        `
          UPDATE missions
          SET unlock_points = $1,
              completion_points = $2,
              max_speed_bonus = $3,
              points = $4
          WHERE id = $5
        `,
        [dist.unlockPoints, dist.completionPoints, dist.maxSpeedBonus, dist.points, row.id]
      );
    }
  }

  return {
    driver: 'postgres',

    async listStartups(includeInactive: boolean): Promise<Startup[]> {
      const sql = includeInactive
        ? 'SELECT * FROM startups ORDER BY id ASC'
        : 'SELECT * FROM startups WHERE active = TRUE ORDER BY id ASC';
      const { rows } = await runQuery<Record<string, unknown>>(sql, [], true);
      return rows.map(mapPgStartupRow);
    },

    async createStartup(payload: CreateStartupInput): Promise<Startup> {
      const newId = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const { rows } = await runQuery<Record<string, unknown>>(
        `
          INSERT INTO startups (
            id, event_id, name, short_name, tagline, description, category,
            solution_presentation, booth_number, logo_text, available_points,
            active, is_configurable_guest, website
          ) VALUES ($1, 'default', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          RETURNING *
        `,
        [
          newId,
          payload.name,
          payload.shortName || payload.name,
          payload.tagline || '',
          payload.description || '',
          payload.category || 'Ecossistema',
          payload.solutionPresentation || '',
          payload.boothNumber || 'Pavilhão Inovação',
          payload.logoText || 'START',
          toSafeNumber(payload.availablePoints, 500),
          payload.active === false ? false : true,
          Boolean(payload.isConfigurableGuest),
          payload.website || null,
        ]
      );
      return mapPgStartupRow(rows[0]);
    },

    async updateStartup(id: string, u: UpdateStartupInput): Promise<RepoResult<Startup[]>> {
      return runTx(async (client) => {
        const existingRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM startups WHERE id = $1 FOR UPDATE',
          [id]
        );
        const existingRow = existingRes.rows[0];
        if (!existingRow) {
          return { ok: false, httpStatus: 404, error: 'Startup não encontrada' };
        }

        const current = mapPgStartupRow(existingRow);
        await client.query(
          `
            UPDATE startups
            SET name = $1, short_name = $2, tagline = $3, description = $4,
                category = $5, solution_presentation = $6, booth_number = $7,
                logo_text = $8, available_points = $9, active = $10
            WHERE id = $11
          `,
          [
            u.name ?? current.name,
            u.shortName ?? current.shortName,
            u.tagline ?? current.tagline,
            u.description ?? current.description,
            u.category ?? current.category,
            u.solutionPresentation ?? current.solutionPresentation,
            u.boothNumber ?? current.boothNumber,
            u.logoText ?? current.logoText,
            toSafeNumber(u.availablePoints, current.availablePoints),
            Boolean(u.active ?? current.active),
            id,
          ]
        );

        const allRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM startups ORDER BY id ASC'
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgStartupRow) };
      });
    },

    async toggleStartupActive(id: string): Promise<RepoResult<Startup[]>> {
      return runTx(async (client) => {
        await client.query('UPDATE startups SET active = NOT active WHERE id = $1', [id]);
        const allRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM startups ORDER BY id ASC'
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgStartupRow) };
      });
    },

    async deleteStartup(id: string): Promise<RepoResult<Startup[]>> {
      try {
        return await runTx(async (client) => {
          const refRes = await client.query<{ total: string | number }>(
            `SELECT (
               (SELECT COUNT(*) FROM missions WHERE startup_id = $1) +
               (SELECT COUNT(*) FROM mission_completions WHERE startup_id = $1) +
               (SELECT COUNT(*) FROM qr_codes WHERE startup_id = $1)
             ) AS total`,
            [id]
          );
          if (toSafeNumber(refRes.rows[0]?.total, 0) > 0) {
            return {
              ok: false,
              httpStatus: 409,
              code: 'STARTUP_IN_USE',
              error:
                'Não é possível excluir esta startup pois existem missões, QR Codes ou registros históricos vinculados. Desative a startup em vez de excluí-la.',
            };
          }

          await client.query('DELETE FROM startups WHERE id = $1', [id]);
          const allRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM startups ORDER BY id ASC'
          );
          return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgStartupRow) };
        });
      } catch (err) {
        if (isPgFkViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'STARTUP_IN_USE',
            error:
              'Não é possível excluir esta startup pois existem missões, QR Codes ou registros históricos vinculados. Desative a startup em vez de excluí-la.',
          };
        }
        throw err;
      }
    },

    async listAllMissions(): Promise<Mission[]> {
      const { rows } = await runQuery<Record<string, unknown>>(
        `SELECT * FROM missions
         ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`,
        [],
        true
      );
      return rows.map(mapPgMissionRow);
    },

    async listActiveMissions(): Promise<Mission[]> {
      const { rows } = await runQuery<Record<string, unknown>>(
        `SELECT * FROM missions
         WHERE active = TRUE
         ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`,
        [],
        true
      );
      return rows.map(mapPgMissionRow);
    },

    async toggleMissionActive(id: string): Promise<RepoResult<Mission[]>> {
      return runTx(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [
          CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY,
        ]);

        const res = await client.query<{
          id: string;
          active: boolean;
          sequence_order: number | null;
        }>('SELECT id, active, sequence_order FROM missions WHERE id = $1 FOR UPDATE', [id]);
        const row = res.rows[0];

        if (!row) {
          return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
        }

        const isOfficial = row.sequence_order !== null && row.sequence_order !== undefined;
        if (isOfficial && (await hasOfficialCircuitStartedPg(client))) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'CIRCUIT_LOCKED',
            error:
              'O circuito oficial já foi iniciado por participantes. Não é permitido ativar ou desativar missões oficiais.',
          };
        }

        const nextActive = !toBool(row.active, false);
        const nextSeqOrder = !nextActive && isOfficial ? null : row.sequence_order;

        await client.query(
          'UPDATE missions SET active = $1, sequence_order = $2 WHERE id = $3',
          [nextActive, nextSeqOrder, id]
        );

        const officialCountRes = await client.query<{ count: string | number }>(
          'SELECT COUNT(*) AS count FROM missions WHERE active = TRUE AND sequence_order IS NOT NULL'
        );
        if (toSafeNumber(officialCountRes.rows[0]?.count, 0) > 0) {
          await compactCircuitSequencesPg(client);
          await recalculateCircuitMissionPointsPg(client);
        }

        const allRes = await client.query<Record<string, unknown>>(
          `SELECT * FROM missions
           ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgMissionRow) };
      });
    },

    async getEventSettings(): Promise<EventSettings | null> {
      const { rows } = await runQuery<Record<string, unknown>>(
        'SELECT * FROM event_settings WHERE id = 1 LIMIT 1',
        [],
        true
      );
      if (!rows[0]) return null;
      const activeTimerRes = await runQuery<{ timer_enabled: boolean | null }>(
        'SELECT timer_enabled FROM missions WHERE active = TRUE',
        [],
        true
      );
      return mapPgEventSettingsRow(
        rows[0],
        activeTimerRes.rows.map((r) => r.timer_enabled)
      );
    },

    async updateEventSettings(
      u: UpdateEventSettingsInput,
      nowMs: number = Date.now()
    ): Promise<RepoResult<EventSettings>> {
      return runTx(async (client) => {
        const res = await client.query<Record<string, unknown>>(
          'SELECT * FROM event_settings WHERE id = 1 FOR UPDATE'
        );
        const row = res.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: 'Configurações do evento não encontradas.' };
        }

        const current = mapPgEventSettingsRow(row);
        const currentDefaultTimer = toSafeNumber(row.default_mission_timer_minutes, 5);
        const defaultTimer =
          u.defaultMissionTimerMinutes !== undefined
            ? Math.max(
                MIN_MISSION_TIMER_MINUTES_CFG,
                Math.min(
                  MAX_MISSION_TIMER_MINUTES_CFG,
                  Math.trunc(toSafeNumber(u.defaultMissionTimerMinutes, currentDefaultTimer))
                )
              )
            : currentDefaultTimer;

        if (
          defaultTimer !== currentDefaultTimer &&
          (await hasActiveDefaultMissionTimerPg(client, nowMs))
        ) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'MISSION_TIMER_IN_PROGRESS',
            error:
              'Há participante(s) com cronômetro em andamento em missão oficial que utiliza o tempo padrão global. Aguarde a conclusão ou expiração antes de alterar o tempo padrão.',
          };
        }

        const updatedRes = await client.query<Record<string, unknown>>(
          `
            UPDATE event_settings
            SET event_name = $1, dates = $2, location = $3, city = $4,
                description = $5, active_period = $6, scoring_rules_json = $7::jsonb,
                tie_breaker_criteria_json = $8::jsonb, rewards_enabled = $9,
                rewards_description = $10, default_mission_timer_minutes = $11
            WHERE id = 1
            RETURNING *
          `,
          [
            u.eventName ?? current.eventName,
            u.dates ?? current.dates,
            u.location ?? current.location,
            u.city ?? current.city,
            u.description ?? current.description,
            u.activePeriod ?? current.activePeriod,
            JSON.stringify(u.scoringRules ?? current.scoringRules),
            JSON.stringify(u.tieBreakerCriteria ?? current.tieBreakerCriteria),
            Boolean(u.rewardsEnabled ?? current.rewardsEnabled),
            u.rewardsDescription ?? current.rewardsDescription,
            defaultTimer,
          ]
        );

        return { ok: true, httpStatus: 200, data: mapPgEventSettingsRow(updatedRes.rows[0]) };
      });
    },

    async listGovernancePlans(): Promise<GovernancePlan[]> {
      const { rows } = await runQuery<Record<string, unknown>>(
        'SELECT * FROM governance_plans ORDER BY code ASC',
        [],
        true
      );
      return rows.map(mapPgGovernancePlanRow);
    },

    async updateGovernancePlan(
      id: string,
      u: UpdateGovernancePlanInput
    ): Promise<RepoResult<GovernancePlan[]>> {
      return runTx(async (client) => {
        const res = await client.query<Record<string, unknown>>(
          'SELECT * FROM governance_plans WHERE id = $1 FOR UPDATE',
          [id]
        );
        const row = res.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: 'Plano de governança não encontrado' };
        }

        const current = mapPgGovernancePlanRow(row);
        await client.query(
          `
            UPDATE governance_plans
            SET name = $1, objective = $2, description = $3, responsible = $4,
                indicators = $5, status = $6, related_documents_json = $7::jsonb
            WHERE id = $8
          `,
          [
            u.name ?? current.name,
            u.objective ?? current.objective,
            u.description ?? current.description,
            u.responsible ?? current.responsible,
            u.indicators ?? current.indicators,
            u.status ?? current.status,
            JSON.stringify(u.relatedDocuments ?? current.relatedDocuments),
            id,
          ]
        );

        const allRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM governance_plans ORDER BY code ASC'
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgGovernancePlanRow) };
      });
    },

    async listAdminUsers(roleFilter: UserRole | null): Promise<Participant[]> {
      const { rows } = roleFilter
        ? await runQuery<Record<string, unknown>>(
            'SELECT * FROM participants WHERE UPPER(role) = $1 ORDER BY LOWER(name) ASC',
            [roleFilter],
            true
          )
        : await runQuery<Record<string, unknown>>(
            `SELECT * FROM participants
             ORDER BY CASE UPPER(role) WHEN 'ADMIN' THEN 1 WHEN 'STARTUP' THEN 2 ELSE 3 END, LOWER(name) ASC`,
            [],
            true
          );

      return rows.map(mapPgParticipantRow);
    },

    async createAdminUser(body: CreateAdminUserInput): Promise<RepoResult<Participant>> {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const nickname =
        typeof body.nickname === 'string' && body.nickname.trim().length > 0
          ? body.nickname.trim()
          : name.split(/\s+/)[0] || 'Usuário';
      const role = normalizeAdminUserRoleValue(body.role);
      const status =
        typeof body.status === 'string' && ALLOWED_ADMIN_USER_STATUSES.has(body.status)
          ? body.status
          : 'Ativo';
      const password = typeof body.password === 'string' ? body.password : '';
      const phone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : null;
      let startupId =
        typeof body.startupId === 'string' && body.startupId.trim().length > 0
          ? body.startupId.trim()
          : null;

      if (name.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Informe um nome válido (mínimo 2 caracteres).',
        };
      }
      if (!EMAIL_VALIDATION_REGEX.test(email)) {
        return { ok: false, httpStatus: 400, error: 'Informe um e-mail válido.' };
      }
      if (!role) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Perfil inválido. Use ADMIN, STARTUP ou PARTICIPANT.',
        };
      }
      if (password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
        return {
          ok: false,
          httpStatus: 400,
          error: `A senha inicial deve conter no mínimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`,
        };
      }

      if (role === 'STARTUP' && !startupId) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Selecione a startup vinculada para o perfil STARTUP.',
        };
      }
      if (role !== 'STARTUP') {
        startupId = null;
      }

      const id = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const avatar = computeUserInitials(name);
      const passwordHash = hashPassword(password);
      const registeredAt = new Date().toISOString().slice(0, 10);

      try {
        return await runTx<RepoResult<Participant>>(async (client) => {
          if (role === 'STARTUP' && startupId) {
            const stRes = await client.query<{ id: string }>(
              'SELECT id FROM startups WHERE id = $1 LIMIT 1',
              [startupId]
            );
            if (!stRes.rows[0]) {
              return { ok: false, httpStatus: 400, error: 'Startup selecionada não encontrada.' };
            }
          }

          const emailRes = await client.query<{ id: string }>(
            'SELECT id FROM participants WHERE LOWER(email) = $1 LIMIT 1',
            [email]
          );
          if (emailRes.rows[0]) {
            return {
              ok: false,
              httpStatus: 409,
              error: 'Já existe uma conta cadastrada com este e-mail.',
            };
          }

          const insertedRes = await client.query<Record<string, unknown>>(
            `
              INSERT INTO participants (
                id, event_id, name, nickname, email, phone, password_hash, role, startup_id, avatar,
                points, ranking_position, completed_missions_count, visited_startups_json,
                registered_at, status, show_nickname_in_public_ranking,
                allow_activity_notifications, share_startup_interests, is_current_session
              ) VALUES (
                $1, 'default', $2, $3, $4, $5, $6, $7, $8, $9,
                0, 999, 0, '[]'::jsonb,
                $10, $11, TRUE,
                TRUE, FALSE, FALSE
              )
              RETURNING *
            `,
            [id, name, nickname, email, phone, passwordHash, role, startupId, avatar, registeredAt, status]
          );

          return { ok: true, httpStatus: 201, data: mapPgParticipantRow(insertedRes.rows[0]) };
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            error: 'Já existe uma conta cadastrada com este e-mail.',
          };
        }
        throw err;
      }
    },

    async updateAdminUser(
      id: string,
      actorUserId: string | undefined,
      body: UpdateAdminUserInput
    ): Promise<RepoResult<Participant>> {
      try {
        return await runTx<RepoResult<Participant>>(async (client) => {
          const existingRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
            [id]
          );
          const existing = existingRes.rows[0];
          if (!existing) {
            return { ok: false, httpStatus: 404, error: 'Usuário não encontrado.' };
          }

          const currentRole = normalizeAdminUserRoleValue(existing.role) || 'PARTICIPANT';
          const nextRole =
            body.role !== undefined ? normalizeAdminUserRoleValue(body.role) : currentRole;
          if (!nextRole) {
            return {
              ok: false,
              httpStatus: 400,
              error: 'Perfil inválido. Use ADMIN, STARTUP ou PARTICIPANT.',
            };
          }

          const nextStatus =
            body.status !== undefined
              ? ALLOWED_ADMIN_USER_STATUSES.has(body.status)
                ? body.status
                : null
              : String(existing.status || 'Ativo');
          if (!nextStatus) {
            return { ok: false, httpStatus: 400, error: 'Status inválido.' };
          }

          const isSelf = actorUserId === id;
          if (isSelf && (nextRole !== 'ADMIN' || nextStatus !== 'Ativo')) {
            return {
              ok: false,
              httpStatus: 400,
              error:
                'Você não pode remover seu próprio perfil de administrador nem desativar sua conta.',
            };
          }

          if (currentRole === 'ADMIN' && (nextRole !== 'ADMIN' || nextStatus !== 'Ativo')) {
            const adminCntRes = await client.query<{ cnt: string | number }>(
              "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != $1",
              [id]
            );
            if (toSafeNumber(adminCntRes.rows[0]?.cnt, 0) === 0) {
              return {
                ok: false,
                httpStatus: 400,
                error:
                  'Não é possível alterar ou desativar o único administrador ativo do sistema.',
              };
            }
          }

          const nextName =
            body.name !== undefined ? String(body.name).trim() : String(existing.name || '');
          const nextNickname =
            body.nickname !== undefined && String(body.nickname).trim().length > 0
              ? String(body.nickname).trim()
              : String(existing.nickname || nextName.split(/\s+/)[0] || 'Usuário');
          const nextEmail =
            body.email !== undefined
              ? String(body.email).trim().toLowerCase()
              : String(existing.email || '').toLowerCase();
          const nextPhone =
            body.phone !== undefined
              ? body.phone && String(body.phone).trim()
                ? String(body.phone).trim()
                : null
              : existing.phone
              ? String(existing.phone)
              : null;

          if (nextName.length < 2) {
            return {
              ok: false,
              httpStatus: 400,
              error: 'Informe um nome válido (mínimo 2 caracteres).',
            };
          }
          if (!EMAIL_VALIDATION_REGEX.test(nextEmail)) {
            return { ok: false, httpStatus: 400, error: 'Informe um e-mail válido.' };
          }

          const dupRes = await client.query<{ id: string }>(
            'SELECT id FROM participants WHERE LOWER(email) = $1 AND id != $2 LIMIT 1',
            [nextEmail, id]
          );
          if (dupRes.rows[0]) {
            return {
              ok: false,
              httpStatus: 409,
              error: 'Já existe outro usuário cadastrado com este e-mail.',
            };
          }

          let nextStartupId =
            body.startupId !== undefined
              ? body.startupId && String(body.startupId).trim().length > 0
                ? String(body.startupId).trim()
                : null
              : existing.startup_id
              ? String(existing.startup_id)
              : null;

          if (nextRole === 'STARTUP') {
            if (!nextStartupId) {
              return {
                ok: false,
                httpStatus: 400,
                error: 'Selecione a startup vinculada para o perfil STARTUP.',
              };
            }
            const stRes = await client.query<{ id: string }>(
              'SELECT id FROM startups WHERE id = $1 LIMIT 1',
              [nextStartupId]
            );
            if (!stRes.rows[0]) {
              return { ok: false, httpStatus: 400, error: 'Startup selecionada não encontrada.' };
            }
          } else {
            nextStartupId = null;
          }

          let nextPasswordHash = String(existing.password_hash || '');
          let passwordChanged = false;
          if (typeof body.password === 'string' && body.password.length > 0) {
            if (body.password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
              return {
                ok: false,
                httpStatus: 400,
                error: `A nova senha deve conter no mínimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`,
              };
            }
            nextPasswordHash = hashPassword(body.password);
            passwordChanged = true;
          }

          const nextAvatar = computeUserInitials(nextName);
          const updatedRes = await client.query<Record<string, unknown>>(
            `
              UPDATE participants
              SET name = $1, nickname = $2, email = $3, phone = $4, role = $5,
                  startup_id = $6, status = $7, avatar = $8, password_hash = $9
              WHERE id = $10
              RETURNING *
            `,
            [
              nextName,
              nextNickname,
              nextEmail,
              nextPhone,
              nextRole,
              nextStartupId,
              nextStatus,
              nextAvatar,
              nextPasswordHash,
              id,
            ]
          );

          if (passwordChanged || nextRole !== currentRole || nextStatus !== 'Ativo') {
            await client.query('DELETE FROM auth_sessions WHERE user_id = $1', [id]);
          }

          return { ok: true, httpStatus: 200, data: mapPgParticipantRow(updatedRes.rows[0]) };
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            error: 'Já existe outro usuário cadastrado com este e-mail.',
          };
        }
        throw err;
      }
    },

    async deleteAdminUser(
      id: string,
      actorUserId: string | undefined
    ): Promise<RepoResult<{ deleted: true; id: string }>> {
      if (actorUserId === id) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Você não pode excluir a própria conta logada.',
        };
      }

      try {
        return await runTx<RepoResult<{ deleted: true; id: string }>>(async (client) => {
          const existingRes = await client.query<{ id: string; role: string }>(
            'SELECT id, role FROM participants WHERE id = $1 FOR UPDATE',
            [id]
          );
          const existing = existingRes.rows[0];
          if (!existing) {
            return { ok: false, httpStatus: 404, error: 'Usuário não encontrado.' };
          }

          if (String(existing.role).toUpperCase() === 'ADMIN') {
            const adminCntRes = await client.query<{ cnt: string | number }>(
              "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != $1",
              [id]
            );
            if (toSafeNumber(adminCntRes.rows[0]?.cnt, 0) === 0) {
              return {
                ok: false,
                httpStatus: 400,
                error: 'Não é possível excluir o único administrador ativo do sistema.',
              };
            }
          }

          await client.query('DELETE FROM auth_sessions WHERE user_id = $1', [id]);
          await client.query('DELETE FROM participants WHERE id = $1', [id]);
          return { ok: true, httpStatus: 200, data: { deleted: true, id } };
        });
      } catch (err) {
        if (isPgFkViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'USER_HAS_AUDIT_HISTORY',
            error:
              'Não é possível excluir este usuário pois existem históricos auditáveis vinculados (evidências, leituras de QR Code ou transações de pontos). Inative a conta em vez de excluí-la.',
          };
        }
        throw err;
      }
    },
  };
}
