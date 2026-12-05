import type { QueryResult, QueryResultRow } from 'pg';
import type { Mission, Participant } from '../../../src/types';
import { distributeWeightedCircuitPoints } from '../../domain/circuitScoringMath';
import {
  isEffectiveMissionTimerEnabled,
  resolveEventTimersEnabled,
} from '../../domain/eventTimerConfig';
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
import { normalizeUserRole } from '../../security/authCrypto';
import {
  type AdminTimersPayload,
  checkMissionBeforeAvailableFrom,
  CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY,
  type CompleteExtraMissionInput,
  type CompleteExtraMissionResult,
  type CompleteSequentialMissionInput,
  type CompleteSequentialMissionResult,
  type CreateMissionInput,
  type CreditPointsInput,
  type CreditPointsResult,
  MAX_PARTICIPANT_POINTS_LIMIT,
  MISSION_TIMER_DEFAULT_MINUTES,
  MISSION_TIMER_MAX_MINUTES,
  MISSION_TIMER_MIN_MINUTES,
  type MissionEngineRepository,
  type MissionEngineResult,
  type MissionEvidenceType,
  type MissionTimerPayload,
  type ParticipantMissionView,
  type ParticipantPointsReservationSummary,
  type StartMissionResult,
  type UpdateAdminTimersInput,
  type UpdateAdminTimersResponse,
  type UpdateMissionInput,
  VALID_MISSION_EVIDENCE_TYPES,
} from './missionEngineRepository.types';

export interface PgMissionEngineRepositoryOptions {
  /**
   * Schema PostgreSQL opcional (uso exclusivo em testes isolados).
   * Aplica `SET LOCAL search_path` dentro da transação sem vazar para o pool.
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
        ? toSafeNumber(row.timer_minutes, MISSION_TIMER_DEFAULT_MINUTES)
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
    evidenceType: VALID_MISSION_EVIDENCE_TYPES.includes(rawEvType as MissionEvidenceType)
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

/**
 * Implementação PostgreSQL pura da Etapa 3.4 (3.4A + 3.4B + 3.4C):
 * CRUD administrativo de missões (POST/PUT/DELETE) e timers administrativos (GET/PUT).
 *
 * Garantias:
 * - Usa exclusivamente `withPgTransaction` e um único `PoolClient` em toda a transação.
 * - Serializa mutações estruturais do circuito via `pg_advisory_xact_lock`.
 * - Reutiliza `distributeWeightedCircuitPoints` de `server/domain/circuitScoringMath.ts`.
 * - Trata FK `23503` (`ON DELETE RESTRICT`) como HTTP 409 (`MISSION_HAS_AUDIT_HISTORY`).
 */
export function createPgMissionEngineRepository(
  pool: PgQueryablePool,
  options: PgMissionEngineRepositoryOptions = {}
): MissionEngineRepository {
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

  async function acquireCircuitStructuralLock(client: PgClientLike): Promise<void> {
    await client.query('SELECT pg_advisory_xact_lock($1)', [CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY]);
  }

  /**
   * Lock compartilhado de circuito: permite execução concorrente entre participantes distintos,
   * mas serializa com mutações estruturais exclusivas (`pg_advisory_xact_lock`) sem deadlocks.
   */
  async function acquireCircuitSharedLock(client: PgClientLike): Promise<void> {
    await client.query('SELECT pg_advisory_xact_lock_shared($1)', [
      CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY,
    ]);
  }

  async function computeDynamicRankingPositionPg(
    client: PgClientLike,
    points: number,
    completedCount: number,
    registeredAt: string
  ): Promise<number> {
    const res = await client.query<{ ahead: string | number }>(
      `SELECT COUNT(*) AS ahead
       FROM participants
       WHERE UPPER(role) = 'PARTICIPANT'
         AND (
           points > $1
           OR (points = $1 AND completed_missions_count > $2)
           OR (points = $1 AND completed_missions_count = $2 AND registered_at < $3)
         )`,
      [points, completedCount, registeredAt]
    );
    return toSafeNumber(res.rows[0]?.ahead, 0) + 1;
  }

  async function isTransactionReversedBySimulationPg(
    client: PgClientLike,
    participantId: string,
    transactionId: string
  ): Promise<boolean> {
    const res = await client.query<{ id: string }>(
      'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
      [`REVERSAL_SIMULATION:${participantId}:${transactionId}`]
    );
    return Boolean(res.rows[0]);
  }

  async function findActiveTransactionByEventKeysPg(
    client: PgClientLike,
    participantId: string,
    eventKeys: string[]
  ): Promise<{ id: string; points_delta: number; event_key: string } | undefined> {
    for (const key of eventKeys) {
      const res = await client.query<{
        id: string;
        points_delta: number | string;
        event_key: string;
      }>('SELECT id, points_delta, event_key FROM points_transactions WHERE event_key = $1 LIMIT 1', [
        key,
      ]);
      const tx = res.rows[0];
      if (tx && !(await isTransactionReversedBySimulationPg(client, participantId, tx.id))) {
        return {
          id: tx.id,
          points_delta: toSafeNumber(tx.points_delta, 0),
          event_key: tx.event_key,
        };
      }
    }
    return undefined;
  }

  async function resolveNextIdempotentEventKeyPg(
    client: PgClientLike,
    participantId: string,
    baseEventKey: string,
    postReversalEventKey: string = `${baseEventKey}:POST_SIM_REV`
  ): Promise<string> {
    const res = await client.query<{ id: string }>(
      'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
      [baseEventKey]
    );
    const existingBase = res.rows[0];
    if (
      existingBase &&
      (await isTransactionReversedBySimulationPg(client, participantId, existingBase.id))
    ) {
      return postReversalEventKey;
    }
    return baseEventKey;
  }

  async function isEventTimersEnabledPg(client: PgClientLike): Promise<boolean> {
    const sRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM event_settings WHERE id = 1 LIMIT 1'
    );
    return resolveEventTimersEnabled({ eventSettingsRow: sRes.rows[0] });
  }

  async function getMissionConfiguredDurationSecondsPg(
    client: PgClientLike,
    missionId: string
  ): Promise<number> {
    if (!(await isEventTimersEnabledPg(client))) {
      return 0;
    }
    const mRes = await client.query<{
      timer_minutes: number | string | null;
      timer_enabled: boolean | null;
    }>('SELECT timer_minutes, timer_enabled FROM missions WHERE id = $1 LIMIT 1', [missionId]);
    const missionRow = mRes.rows[0];

    if (missionRow && missionRow.timer_enabled !== null && !toBool(missionRow.timer_enabled, true)) {
      return 0;
    }

    if (missionRow && missionRow.timer_minutes !== null && missionRow.timer_minutes !== undefined) {
      const min = Math.max(
        MISSION_TIMER_MIN_MINUTES,
        Math.min(
          MISSION_TIMER_MAX_MINUTES,
          Math.trunc(toSafeNumber(missionRow.timer_minutes, MISSION_TIMER_DEFAULT_MINUTES))
        )
      );
      return min * 60;
    }

    const sRes = await client.query<{ default_mission_timer_minutes: number | string | null }>(
      'SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1'
    );
    const rawGlobal = sRes.rows[0]?.default_mission_timer_minutes;
    const globalMin =
      rawGlobal !== null && rawGlobal !== undefined
        ? Math.max(
            MISSION_TIMER_MIN_MINUTES,
            Math.min(
              MISSION_TIMER_MAX_MINUTES,
              Math.trunc(toSafeNumber(rawGlobal, MISSION_TIMER_DEFAULT_MINUTES))
            )
          )
        : MISSION_TIMER_DEFAULT_MINUTES;

    return globalMin * 60;
  }

  async function ensureFirstMissionUnlockedPg(
    client: PgClientLike,
    participantId: string,
    nowMs: number = Date.now()
  ): Promise<void> {
    const partRes = await client.query<{ id: string }>(
      "SELECT id FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' LIMIT 1",
      [participantId]
    );
    if (!partRes.rows[0]) return;

    const seqRes = await client.query<{ id: string; sequence_order: number | string }>(`
      SELECT id, sequence_order
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = TRUE
      ORDER BY COALESCE(track_id, 'default') ASC, sequence_order ASC, id ASC
    `);
    if (seqRes.rows.length === 0) return;

    for (const mRow of seqRes.rows) {
      const mId = String(mRow.id);
      const seqOrder = toSafeNumber(mRow.sequence_order, 0);
      if (seqOrder === 1) {
        await client.query(
          `
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES ($1, $2, $3, 1, 'Disponível', $4, 0, 0, 0, 0)
            ON CONFLICT (participant_id, mission_id) DO UPDATE SET
              status = CASE
                WHEN participant_missions.status IN ('Concluída', 'Em andamento', 'Aguardando validação')
                  THEN participant_missions.status
                ELSE 'Disponível'
              END,
              unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, EXCLUDED.unlocked_at_ms)
          `,
          [`pm-${participantId}-${mId}`, participantId, mId, nowMs]
        );
      } else {
        await client.query(
          `
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES ($1, $2, $3, $4, 'Bloqueada', NULL, 0, 0, 0, 0)
            ON CONFLICT (participant_id, mission_id) DO NOTHING
          `,
          [`pm-${participantId}-${mId}`, participantId, mId, seqOrder]
        );
      }
    }
  }

  async function calculateReservedPointsPg(
    client: PgClientLike,
    participantId: string
  ): Promise<ParticipantPointsReservationSummary> {
    const partRes = await client.query<{ id: string; points: number | string }>(
      'SELECT id, points FROM participants WHERE id = $1 LIMIT 1',
      [participantId]
    );
    const currentPoints = partRes.rows[0] ? toSafeNumber(partRes.rows[0].points, 0) : 0;

    const seqRes = await client.query<{
      id: string;
      title: string;
      sequence_order: number | string;
      unlock_points: number | string;
      completion_points: number | string;
      max_speed_bonus: number | string;
    }>(`
      SELECT id, title, sequence_order, unlock_points, completion_points, max_speed_bonus
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = TRUE
      ORDER BY sequence_order ASC, id ASC
    `);

    const pmRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM participant_missions WHERE participant_id = $1',
      [participantId]
    );
    const pmByMissionId = new Map<string, Record<string, unknown>>();
    for (const pm of pmRes.rows) {
      pmByMissionId.set(String(pm.mission_id), pm);
    }

    let totalReservedPoints = 0;
    const missionBreakdown: ParticipantPointsReservationSummary['missionBreakdown'] = [];

    for (const m of seqRes.rows) {
      const pm = pmByMissionId.get(m.id);
      const seq = toSafeNumber(m.sequence_order, 0);

      const unlockTx = await findActiveTransactionByEventKeysPg(client, participantId, [
        `UNLOCK:${participantId}:${m.id}`,
        `UNLOCK:${participantId}:${m.id}:POST_SIM_REV`,
      ]);
      const revRes = await client.query<{ id: string }>(
        'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
        [`REVERSAL:${participantId}:${m.id}`]
      );
      const reversalTx = revRes.rows[0];
      const validatedUnlockTx = await findActiveTransactionByEventKeysPg(client, participantId, [
        `UNLOCK_VALIDATED:${participantId}:${m.id}`,
        `UNLOCK_VALIDATED:${participantId}:${m.id}:POST_SIM_REV`,
      ]);
      const completeTx = await findActiveTransactionByEventKeysPg(client, participantId, [
        `COMPLETE:${participantId}:${m.id}`,
        `COMPLETE:${participantId}:${m.id}:POST_SIM_REV`,
      ]);

      const hasEffectiveUnlockPoints =
        (Boolean(unlockTx) && !Boolean(reversalTx)) ||
        Boolean(validatedUnlockTx) ||
        (pm !== undefined && toSafeNumber(pm.unlock_points_awarded, 0) > 0);

      const isCompleted =
        Boolean(completeTx) ||
        (pm !== undefined &&
          (String(pm.status) === 'Concluída' || toSafeNumber(pm.completion_points_awarded, 0) > 0));

      const remainingUnlock = hasEffectiveUnlockPoints ? 0 : toSafeNumber(m.unlock_points, 0);
      const remainingCompletion = isCompleted ? 0 : toSafeNumber(m.completion_points, 0);
      const maxBonus = toSafeNumber(m.max_speed_bonus, 0);
      const awardedBonus = pm ? toSafeNumber(pm.speed_bonus_awarded, 0) : 0;
      const remainingSpeedBonus = isCompleted ? 0 : Math.max(0, maxBonus - awardedBonus);

      const totalMissionReserved = remainingUnlock + remainingCompletion + remainingSpeedBonus;
      totalReservedPoints += totalMissionReserved;

      let computedStatus = 'Bloqueada';
      const isAvailableOrUnlocked =
        seq === 1 || (pm !== undefined && String(pm.status) !== 'Bloqueada');
      if (isCompleted) {
        computedStatus = 'Concluída';
      } else if (isAvailableOrUnlocked) {
        computedStatus = pm ? String(pm.status) : 'Disponível';
      }

      missionBreakdown.push({
        missionId: m.id,
        sequenceOrder: seq,
        title: m.title,
        status: computedStatus,
        remainingUnlock,
        remainingCompletion,
        remainingSpeedBonus,
        totalMissionReserved,
      });
    }

    const freeMargin = Math.max(
      0,
      MAX_PARTICIPANT_POINTS_LIMIT - currentPoints - totalReservedPoints
    );

    return {
      participantId,
      currentPoints,
      maxPoints: MAX_PARTICIPANT_POINTS_LIMIT,
      totalReservedPoints,
      freeMargin,
      missionBreakdown,
    };
  }

  /**
   * Credita pontos dentro de uma transação já aberta (recebendo o mesmo `PoolClient`).
   * Adquire `SELECT ... FOR UPDATE` na linha do participante e NUNCA executa
   * atualização global de ranking dentro da transação crítica.
   */
  async function creditPointsInTxPg(
    client: PgClientLike,
    params: CreditPointsInput
  ): Promise<CreditPointsResult | null> {
    const partRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
      [params.participantId]
    );
    const row = partRes.rows[0];
    if (!row) return null;

    const participant = mapPgParticipantRow(row);
    if (
      participant.status === 'Desclassificado' &&
      params.sourceType !== 'Ajuste Administrativo'
    ) {
      return {
        participant,
        effectiveDelta: 0,
        alreadyProcessed: false,
        disqualified: true,
      };
    }

    if (params.eventKey) {
      const exRes = await client.query<{ id: string }>(
        'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
        [params.eventKey]
      );
      if (exRes.rows[0]) {
        return {
          participant,
          effectiveDelta: 0,
          alreadyProcessed: true,
        };
      }
    }

    const previousBalance = Math.max(0, Math.min(MAX_PARTICIPANT_POINTS_LIMIT, participant.points));
    let effectiveDelta = 0;
    if (params.pointsDelta >= 0) {
      const remainingCap = Math.max(0, MAX_PARTICIPANT_POINTS_LIMIT - previousBalance);
      effectiveDelta = Math.min(params.pointsDelta, remainingCap);
    } else {
      effectiveDelta = Math.max(params.pointsDelta, -previousBalance);
    }

    const newBalance = previousBalance + effectiveDelta;
    const newMissionCount = params.incrementMissionCount
      ? participant.completedMissionsCount + 1
      : participant.completedMissionsCount;

    const visitedStartups =
      params.visitedStartupId && !participant.visitedStartupsIds.includes(params.visitedStartupId)
        ? [...participant.visitedStartupsIds, params.visitedStartupId]
        : participant.visitedStartupsIds;

    const nowMs = params.nowMs ?? Date.now();
    const nowStr = new Date(nowMs).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const updatedRes = await client.query<Record<string, unknown>>(
      `
        UPDATE participants
        SET points = $1,
            completed_missions_count = $2,
            visited_startups_json = $3::jsonb
        WHERE id = $4
        RETURNING *
      `,
      [newBalance, newMissionCount, JSON.stringify(visitedStartups), participant.id]
    );

    const txId = `tx-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
    await client.query(
      `
        INSERT INTO points_transactions (
          id, event_id, participant_id, participant_name, source_type, source_title,
          points_delta, previous_balance, new_balance, created_at, created_at_ms,
          event_key, mission_id, source_completion_id
        ) VALUES ($1, 'default', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      `,
      [
        txId,
        participant.id,
        participant.name,
        params.sourceType,
        params.sourceTitle,
        effectiveDelta,
        previousBalance,
        newBalance,
        nowStr,
        nowMs,
        params.eventKey || null,
        params.missionId || null,
        params.sourceCompletionId || null,
      ]
    );

    const updatedRow = updatedRes.rows[0];
    const dynRank = await computeDynamicRankingPositionPg(
      client,
      newBalance,
      newMissionCount,
      String(updatedRow.registered_at)
    );

    return {
      participant: mapPgParticipantRow(updatedRow, dynRank),
      effectiveDelta,
      alreadyProcessed: false,
    };
  }

  async function buildParticipantMissionsPg(
    client: PgClientLike,
    participantId: string,
    nowMs: number
  ): Promise<ParticipantMissionView[]> {
    const partRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM participants WHERE id = $1 LIMIT 1',
      [participantId]
    );
    const partRow = partRes.rows[0];
    if (!partRow) return [];

    const participant = mapPgParticipantRow(partRow);
    if (participant.role === 'PARTICIPANT') {
      await ensureFirstMissionUnlockedPg(client, participant.id, nowMs);
    }

    const baseRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM missions WHERE sequence_order IS NOT NULL AND active = TRUE ORDER BY sequence_order ASC, id ASC'
    );
    const pmRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM participant_missions WHERE participant_id = $1 ORDER BY sequence_order ASC',
      [participant.id]
    );

    const pmByMissionId = new Map<string, Record<string, unknown>>();
    for (const r of pmRes.rows) {
      pmByMissionId.set(String(r.mission_id), r);
    }

    const completedTrackSeqs = new Set<string>();
    for (const mRow of baseRes.rows) {
      const mId = String(mRow.id);
      const trackKey = String(mRow.track_id || 'default');
      const seq = toSafeNumber(mRow.sequence_order, 0);
      const pm = pmByMissionId.get(mId);
      const completeTx = await findActiveTransactionByEventKeysPg(client, participant.id, [
        `COMPLETE:${participant.id}:${mId}`,
        `COMPLETE:${participant.id}:${mId}:POST_SIM_REV`,
      ]);
      if ((pm && String(pm.status) === 'Concluída') || completeTx) {
        completedTrackSeqs.add(`${trackKey}:${seq}`);
      }
    }

    const officialMapped: ParticipantMissionView[] = [];
    for (const mRow of baseRes.rows) {
      const m = mapPgMissionRow(mRow);
      const trackKey = String(mRow.track_id || 'default');
      const seq = toSafeNumber(mRow.sequence_order, 0);
      const pm = pmByMissionId.get(m.id);
      const isCompleted = completedTrackSeqs.has(`${trackKey}:${seq}`);

      let computedStatus: Mission['status'] = 'Disponível';
      if (isCompleted) {
        computedStatus = 'Concluída';
      } else if (seq > 1 && !completedTrackSeqs.has(`${trackKey}:${seq - 1}`)) {
        computedStatus = 'Bloqueada';
      } else if (checkMissionBeforeAvailableFrom(mRow.available_from, nowMs).blocked) {
        computedStatus = 'Bloqueada';
      } else {
        const pmStatus = pm ? String(pm.status) : 'Disponível';
        if (pmStatus === 'Aguardando validação') {
          computedStatus = 'Aguardando validação';
        } else if (pmStatus === 'Em andamento') {
          computedStatus = 'Em andamento';
        } else {
          computedStatus = 'Disponível';
        }
      }

      const isTimerEnabled = isEffectiveMissionTimerEnabled(
        m.timerEnabled,
        await isEventTimersEnabledPg(client)
      );
      const durationSeconds = !isTimerEnabled
        ? 0
        : pm?.duration_seconds !== null && pm?.duration_seconds !== undefined
        ? toSafeNumber(pm.duration_seconds, 0)
        : await getMissionConfiguredDurationSecondsPg(client, m.id);
      const startedAtMs =
        isTimerEnabled && pm?.started_at_ms !== null && pm?.started_at_ms !== undefined
          ? toSafeNumber(pm.started_at_ms, 0)
          : null;
      const submittedAtMs =
        pm?.submitted_at_ms !== null && pm?.submitted_at_ms !== undefined
          ? toSafeNumber(pm.submitted_at_ms, 0)
          : null;
      const targetEndAtMs = !isTimerEnabled
        ? null
        : pm?.target_end_at_ms !== null && pm?.target_end_at_ms !== undefined
        ? toSafeNumber(pm.target_end_at_ms, 0)
        : startedAtMs
        ? startedAtMs + durationSeconds * 1000
        : null;
      const completedAtMs =
        pm?.completed_at_ms !== null && pm?.completed_at_ms !== undefined
          ? toSafeNumber(pm.completed_at_ms, 0)
          : null;
      const speedBonusAwarded = isTimerEnabled ? toSafeNumber(pm?.speed_bonus_awarded, 0) : 0;

      const rawMaxBonus = toSafeNumber(mRow.max_speed_bonus, 0);
      const missionMaxBonus =
        isTimerEnabled && Number.isInteger(rawMaxBonus) && rawMaxBonus >= 0 ? rawMaxBonus : 0;

      let elapsedSeconds = 0;
      let remainingSeconds = durationSeconds;
      let isExpired = false;
      let potentialSpeedBonus = missionMaxBonus;

      if (!isTimerEnabled) {
        elapsedSeconds = 0;
        remainingSeconds = 0;
        isExpired = false;
        potentialSpeedBonus = 0;
      } else if (isCompleted) {
        if (startedAtMs && (submittedAtMs || completedAtMs)) {
          const refEndMs = submittedAtMs ?? completedAtMs!;
          elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1000));
          remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
        } else {
          elapsedSeconds = toSafeNumber(pm?.elapsed_seconds, 0);
          remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
        }
        isExpired = remainingSeconds <= 0;
        potentialSpeedBonus = 0;
      } else if (computedStatus === 'Aguardando validação' && startedAtMs && submittedAtMs) {
        elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1000));
        remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
        isExpired = remainingSeconds <= 0;
        potentialSpeedBonus =
          isExpired || durationSeconds <= 0
            ? 0
            : Math.max(
                0,
                Math.min(
                  missionMaxBonus,
                  Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
                )
              );
      } else if (startedAtMs && targetEndAtMs) {
        elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1000));
        remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1000));
        isExpired = remainingSeconds <= 0;
        potentialSpeedBonus =
          isExpired || durationSeconds <= 0
            ? 0
            : Math.max(
                0,
                Math.min(
                  missionMaxBonus,
                  Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
                )
              );
      }

      officialMapped.push({
        ...m,
        status: computedStatus,
        durationSeconds,
        startedAtMs,
        submittedAtMs,
        targetEndAtMs,
        completedAtMs,
        elapsedSeconds,
        remainingSeconds,
        isExpired,
        potentialSpeedBonus,
        speedBonusAwarded,
        serverTimeMs: nowMs,
      });
    }

    const extraRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM missions WHERE sequence_order IS NULL AND active = TRUE AND requires_evidence = TRUE ORDER BY id ASC'
    );

    const extraMapped: ParticipantMissionView[] = [];
    for (const mRow of extraRes.rows) {
      const m = mapPgMissionRow(mRow);
      const pm = pmByMissionId.get(m.id);
      const subRes = await client.query<{ status: string }>(
        'SELECT status FROM mission_completions WHERE participant_id = $1 AND mission_id = $2 ORDER BY id DESC LIMIT 1',
        [participant.id, m.id]
      );
      const subRow = subRes.rows[0];
      let computedStatus: Mission['status'] = 'Disponível';
      if ((pm && String(pm.status) === 'Concluída') || subRow?.status === 'Aprovada') {
        computedStatus = 'Concluída';
      } else if (subRow?.status === 'Pendente') {
        computedStatus = 'Aguardando validação';
      }

      extraMapped.push({
        ...m,
        status: computedStatus,
        serverTimeMs: nowMs,
      });
    }

    return [...officialMapped, ...extraMapped];
  }

  async function startMissionInTxPg(
    client: PgClientLike,
    participantId: string,
    missionId: string,
    nowMs: number
  ): Promise<StartMissionResult> {
    // Ordem estrita de locks: shared(CIRCUIT) -> participants(id) FOR UPDATE
    await acquireCircuitSharedLock(client);

    const partRes = await client.query<{ id: string; status: string }>(
      'SELECT id, status FROM participants WHERE id = $1 FOR UPDATE',
      [participantId]
    );
    const partRow = partRes.rows[0];
    if (partRow && String(partRow.status) === 'Desclassificado') {
      return {
        ok: false,
        httpStatus: 403,
        errorCode: 'PARTICIPANT_DISQUALIFIED',
        error:
          'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
      };
    }

    await ensureFirstMissionUnlockedPg(client, participantId, nowMs);

    const mRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM missions WHERE id = $1 LIMIT 1',
      [missionId]
    );
    const missionRow = mRes.rows[0];

    if (
      !missionRow ||
      !toBool(missionRow.active, false) ||
      missionRow.sequence_order === null ||
      missionRow.sequence_order === undefined
    ) {
      return {
        ok: false,
        httpStatus: 404,
        errorCode: 'MISSION_NOT_FOUND',
        error: 'Missão não encontrada ou inativa.',
      };
    }

    const seqOrder = toSafeNumber(missionRow.sequence_order, 0);
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';

    if (seqOrder > 1) {
      const prevRes = await client.query<{ id: string; title: string }>(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND active = TRUE LIMIT 1",
        [missionTrackKey, seqOrder - 1]
      );
      const prevMission = prevRes.rows[0];
      if (prevMission) {
        const prevCompleteTx = await findActiveTransactionByEventKeysPg(client, participantId, [
          `COMPLETE:${participantId}:${prevMission.id}`,
          `COMPLETE:${participantId}:${prevMission.id}:POST_SIM_REV`,
        ]);
        const prevPmRes = await client.query<{ status: string }>(
          'SELECT status FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1',
          [participantId, prevMission.id]
        );
        const prevPm = prevPmRes.rows[0];
        const isPrevCompleted =
          Boolean(prevCompleteTx) || (prevPm && String(prevPm.status) === 'Concluída');
        if (!isPrevCompleted) {
          return {
            ok: false,
            httpStatus: 403,
            errorCode: 'MISSION_LOCKED',
            error: `Missão bloqueada: conclua e aguarde a aprovação da Missão 0${seqOrder - 1} ("${prevMission.title}") para desbloquear esta missão.`,
          };
        }
      }
    }

    const availabilityCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
    if (availabilityCheck.blocked) {
      return {
        ok: false,
        httpStatus: 403,
        errorCode: 'MISSION_NOT_AVAILABLE_YET',
        error: `Esta missão estará disponível somente a partir do horário autorizado (${availabilityCheck.availableFromIso}).`,
      };
    }

    const eventTimersEnabled = await isEventTimersEnabledPg(client);
    const isTimerEnabled = isEffectiveMissionTimerEnabled(
      missionRow.timer_enabled as boolean | number | null | undefined,
      eventTimersEnabled
    );
    if (!isTimerEnabled) {
      const curPmRes = await client.query<Record<string, unknown>>(
        'SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 FOR UPDATE',
        [participantId, missionId]
      );
      const currentPm = curPmRes.rows[0];

      if (currentPm && String(currentPm.status) === 'Concluída') {
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'ALREADY_COMPLETED',
          error: 'Esta missão já foi concluída anteriormente.',
        };
      }

      if (currentPm && String(currentPm.status) === 'Aguardando validação') {
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'AWAITING_VALIDATION',
          error: 'Sua evidência já foi enviada e está aguardando análise administrativa.',
        };
      }

      if (!currentPm) {
        const pmId = `pm-${participantId}-${missionId}`;
        await client.query(
          `
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              started_at_ms, speed_bonus_awarded
            ) VALUES ($1, $2, $3, $4, 'Em andamento', NULL, 0)
            ON CONFLICT (participant_id, mission_id) DO NOTHING
          `,
          [pmId, participantId, missionId, seqOrder]
        );
      }

      await client.query(
        `
          UPDATE participant_missions
          SET status = 'Em andamento',
              started_at_ms = NULL
          WHERE participant_id = $1
            AND mission_id = $2
            AND status IN ('Disponível', 'Em andamento')
        `,
        [participantId, missionId]
      );

      return {
        ok: true,
        httpStatus: 200,
        data: {
          success: true,
          missionId,
          status: 'Em andamento',
          startedAtMs: null,
          durationSeconds: 0,
          targetEndAtMs: null,
          elapsedSeconds: 0,
          remainingSeconds: 0,
          isExpired: false,
          potentialSpeedBonus: 0,
          serverTimeMs: nowMs,
        },
      };
    }

    const otherRes = await client.query<{
      mission_id: string;
      target_end_at_ms: string | number | null;
      title: string;
    }>(
      `
        SELECT pm.mission_id, pm.target_end_at_ms, m.title
        FROM participant_missions pm
        INNER JOIN missions m ON m.id = pm.mission_id
        WHERE pm.participant_id = $1
          AND pm.status = 'Em andamento'
          AND pm.started_at_ms IS NOT NULL
          AND pm.mission_id != $2
          AND m.active = TRUE
        LIMIT 1
      `,
      [participantId, missionId]
    );
    const otherActivePm = otherRes.rows[0];
    if (otherActivePm) {
      const otherTargetEnd =
        otherActivePm.target_end_at_ms !== null && otherActivePm.target_end_at_ms !== undefined
          ? toSafeNumber(otherActivePm.target_end_at_ms, 0)
          : null;
      const otherIsStillRunning = otherTargetEnd === null || nowMs < otherTargetEnd;
      if (otherIsStillRunning) {
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'ACTIVE_TIMER_CONFLICT',
          error: `Você já possui uma missão em andamento ("${otherActivePm.title}"). Envie a evidência dela antes de iniciar outra missão.`,
        };
      }
    }

    const curPmRes = await client.query<Record<string, unknown>>(
      'SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 FOR UPDATE',
      [participantId, missionId]
    );
    const currentPm = curPmRes.rows[0];

    if (currentPm && String(currentPm.status) === 'Concluída') {
      return {
        ok: false,
        httpStatus: 409,
        errorCode: 'ALREADY_COMPLETED',
        error: 'Esta missão já foi concluída anteriormente.',
      };
    }

    if (currentPm && String(currentPm.status) === 'Aguardando validação') {
      return {
        ok: false,
        httpStatus: 409,
        errorCode: 'AWAITING_VALIDATION',
        error: 'Sua evidência já foi enviada e está aguardando análise administrativa.',
      };
    }

    const rawBonus = missionRow.max_speed_bonus;
    if (
      rawBonus === null ||
      rawBonus === undefined ||
      !Number.isInteger(Number(rawBonus)) ||
      Number(rawBonus) < 0
    ) {
      return {
        ok: false,
        httpStatus: 500,
        errorCode: 'INVALID_CIRCUIT_SCORING',
        error: `Erro contábil: a missão oficial "${missionRow.title}" não possui max_speed_bonus dinâmico válido no banco.`,
      };
    }
    const missionMaxBonus = toSafeNumber(rawBonus, 0);

    const durationSeconds =
      currentPm?.duration_seconds !== null && currentPm?.duration_seconds !== undefined
        ? toSafeNumber(currentPm.duration_seconds, 0)
        : await getMissionConfiguredDurationSecondsPg(client, missionId);
    const targetEndAtMs =
      currentPm?.target_end_at_ms !== null && currentPm?.target_end_at_ms !== undefined
        ? toSafeNumber(currentPm.target_end_at_ms, 0)
        : nowMs + durationSeconds * 1000;

    const updRes = await client.query<Record<string, unknown>>(
      `
        UPDATE participant_missions
        SET status = 'Em andamento',
            started_at_ms = COALESCE(started_at_ms, $1),
            duration_seconds = COALESCE(duration_seconds, $2),
            target_end_at_ms = COALESCE(target_end_at_ms, $3)
        WHERE participant_id = $4 AND mission_id = $5
        RETURNING *
      `,
      [nowMs, durationSeconds, targetEndAtMs, participantId, missionId]
    );
    const updatedPm = updRes.rows[0];

    const effectiveStartedAtMs = toSafeNumber(updatedPm?.started_at_ms, nowMs);
    const effectiveDurationSeconds = toSafeNumber(updatedPm?.duration_seconds, durationSeconds);
    const effectiveTargetEndAtMs = toSafeNumber(updatedPm?.target_end_at_ms, targetEndAtMs);
    const elapsedSeconds = Math.max(0, Math.round((nowMs - effectiveStartedAtMs) / 1000));
    const remainingSeconds = Math.max(0, Math.ceil((effectiveTargetEndAtMs - nowMs) / 1000));
    const isExpired = remainingSeconds <= 0;

    const potentialSpeedBonus =
      isExpired || effectiveDurationSeconds <= 0
        ? 0
        : Math.max(
            0,
            Math.min(
              missionMaxBonus,
              Math.round(missionMaxBonus * (remainingSeconds / effectiveDurationSeconds))
            )
          );

    return {
      ok: true,
      httpStatus: 200,
      data: {
        success: true,
        missionId,
        status: 'Em andamento',
        startedAtMs: effectiveStartedAtMs,
        durationSeconds: effectiveDurationSeconds,
        targetEndAtMs: effectiveTargetEndAtMs,
        serverTimeMs: nowMs,
        elapsedSeconds,
        remainingSeconds,
        potentialSpeedBonus,
        isExpired,
        message: `Missão "${missionRow.title}" iniciada! Tempo de execução: ${Math.round(effectiveDurationSeconds / 60)} min.`,
      },
    };
  }

  async function listAllMissionsPg(client: PgClientLike): Promise<Mission[]> {
    const { rows } = await client.query<Record<string, unknown>>(
      `SELECT * FROM missions
       ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`
    );
    return rows.map(mapPgMissionRow);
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

  async function hasActiveTimerForMissionPg(
    client: PgClientLike,
    missionId: string,
    nowMs: number
  ): Promise<boolean> {
    const { rows } = await client.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count
       FROM participant_missions pm
       WHERE pm.mission_id = $1
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > $2)`,
      [missionId, nowMs]
    );
    return toSafeNumber(rows[0]?.count, 0) > 0;
  }

  async function hasActiveTimerForDefaultMissionsPg(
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

  async function readAdminTimersPg(client: PgClientLike): Promise<AdminTimersPayload> {
    const settingsRes = await client.query<{ default_mission_timer_minutes?: number | string }>(
      'SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1'
    );
    const defaultTimerMinutes = toSafeNumber(
      settingsRes.rows[0]?.default_mission_timer_minutes,
      MISSION_TIMER_DEFAULT_MINUTES
    );

    const missionsRes = await client.query<{
      id: string;
      title: string;
      sequence_order: number | string | null;
      timer_minutes: number | string | null;
    }>(`
      SELECT id, title, sequence_order, timer_minutes
      FROM missions
      WHERE active = TRUE
      ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC
    `);

    return {
      defaultTimerMinutes,
      minMinutes: MISSION_TIMER_MIN_MINUTES,
      maxMinutes: MISSION_TIMER_MAX_MINUTES,
      missions: missionsRes.rows.map((m) => {
        const seqOrder =
          m.sequence_order !== null && m.sequence_order !== undefined
            ? toSafeNumber(m.sequence_order, 0)
            : null;
        const timerMin =
          m.timer_minutes !== null && m.timer_minutes !== undefined
            ? toSafeNumber(m.timer_minutes, defaultTimerMinutes)
            : null;
        return {
          id: m.id,
          title: m.title,
          sequenceOrder: seqOrder,
          timerMinutes: timerMin,
          effectiveTimerMinutes: timerMin !== null ? timerMin : defaultTimerMinutes,
          source: timerMin !== null ? ('individual' as const) : ('global' as const),
        };
      }),
    };
  }

  return {
    driver: 'postgres',

    async createMission(p: CreateMissionInput): Promise<MissionEngineResult<Mission>> {
      const isOfficial =
        p.missionType === 'official' ||
        (p.missionType !== 'extra' &&
          p.sequenceOrder !== null &&
          p.sequenceOrder !== undefined &&
          p.sequenceOrder !== '');

      return runTx<MissionEngineResult<Mission>>(async (client) => {
        await acquireCircuitStructuralLock(client);

        let sequenceOrder: number | null = null;
        if (isOfficial) {
          if (await hasOfficialCircuitStartedPg(client)) {
            return {
              ok: false,
              httpStatus: 409,
              error:
                'O circuito oficial já foi iniciado por participantes. A criação de novas missões oficiais está bloqueada.',
              code: 'CIRCUIT_LOCKED',
            };
          }

          const parsedSeq = Number(p.sequenceOrder);
          if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
            return {
              ok: false,
              httpStatus: 400,
              error:
                'A ordem sequencial é obrigatória e deve ser um número inteiro positivo para missões do circuito oficial.',
              code: 'INVALID_SEQUENCE_ORDER',
            };
          }

          const trackKeyForInsert = p.trackId ? String(p.trackId).trim() : null;
          const existingSeqRes = await client.query<{ id: string; title: string }>(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 LIMIT 1",
            [trackKeyForInsert || 'default', parsedSeq]
          );
          const existingSeq = existingSeqRes.rows[0];
          if (existingSeq) {
            return {
              ok: false,
              httpStatus: 409,
              error: `A posição ${parsedSeq} já está ocupada pela missão "${existingSeq.title}". Escolha outra ordem sequencial.`,
              code: 'SEQUENCE_ORDER_DUPLICATE',
            };
          }

          sequenceOrder = parsedSeq;
        }

        const parsedTimerMinutes =
          p.timerMinutes !== null && p.timerMinutes !== undefined && p.timerMinutes !== ''
            ? Math.max(
                MISSION_TIMER_MIN_MINUTES,
                Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(p.timerMinutes)))
              )
            : null;

        const parsedRelativeWeight =
          p.relativeWeight !== null && p.relativeWeight !== undefined && p.relativeWeight !== ''
            ? Math.max(1, Math.trunc(Number(p.relativeWeight)))
            : 10;
        const parsedMaxVideoSeconds =
          p.maxVideoSeconds !== null && p.maxVideoSeconds !== undefined && p.maxVideoSeconds !== ''
            ? Math.max(1, Math.min(300, Math.trunc(Number(p.maxVideoSeconds))))
            : null;
        const trackIdValue = p.trackId ? String(p.trackId).trim() : null;
        const allowSharedEvidence = Boolean(p.allowSharedEvidence);
        const externalLink = p.externalLink ? String(p.externalLink).trim() : null;

        const points = isOfficial ? 0 : toSafeNumber(p.points, 200);
        const unlockPoints = 0;
        const completionPoints = isOfficial ? 0 : points;
        const maxSpeedBonus = 0;

        const requiresEvidence = Boolean(p.requiresEvidence);
        const rawEvidenceType = String(p.evidenceType || '').toLowerCase();
        const evidenceType: MissionEvidenceType | null = requiresEvidence
          ? VALID_MISSION_EVIDENCE_TYPES.includes(rawEvidenceType as MissionEvidenceType)
            ? (rawEvidenceType as MissionEvidenceType)
            : 'photo'
          : null;

        const newId = `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const isActive = p.active !== false;
        const timerEnabledVal = p.timerEnabled !== false;
        const availableFromVal =
          p.availableFrom && String(p.availableFrom).trim()
            ? String(p.availableFrom).trim()
            : null;

        await client.query(
          `
            INSERT INTO missions (
              id, event_id, title, description, startup_id, startup_name, category,
              points, estimated_time, status, period, completion_criteria,
              active, qr_code_required, quiz_questions_json,
              sequence_order, track_id, relative_weight, timer_minutes,
              unlock_points, completion_points, max_speed_bonus,
              requires_evidence, evidence_type, max_video_seconds,
              allow_shared_evidence, external_link, available_from, timer_enabled
            ) VALUES (
              $1, 'default', $2, $3, $4, $5, $6,
              $7, $8, $9, $10, $11,
              $12, $13, $14::jsonb,
              $15, $16, $17, $18,
              $19, $20, $21,
              $22, $23, $24,
              $25, $26, $27, $28
            )
          `,
          [
            newId,
            p.title,
            p.description,
            p.startupId,
            p.startupName,
            p.category,
            points,
            p.estimatedTime || '4 min',
            p.status || 'Disponível',
            p.period || '24 a 26/11/2026',
            p.completionCriteria || '',
            isActive,
            p.qrCodeRequired || null,
            p.quizQuestions ? JSON.stringify(p.quizQuestions) : null,
            sequenceOrder,
            trackIdValue,
            parsedRelativeWeight,
            parsedTimerMinutes,
            unlockPoints,
            completionPoints,
            maxSpeedBonus,
            requiresEvidence,
            evidenceType,
            parsedMaxVideoSeconds,
            allowSharedEvidence,
            externalLink,
            availableFromVal,
            timerEnabledVal,
          ]
        );

        if (isOfficial && isActive) {
          await compactCircuitSequencesPg(client);
          await recalculateCircuitMissionPointsPg(client);
        }

        const createdRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM missions WHERE id = $1 LIMIT 1',
          [newId]
        );
        return { ok: true, httpStatus: 201, data: mapPgMissionRow(createdRes.rows[0]) };
      });
    },

    async updateMission(
      id: string,
      u: UpdateMissionInput,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<Mission[]>> {
      return runTx<MissionEngineResult<Mission[]>>(async (client) => {
        await acquireCircuitStructuralLock(client);

        const existingRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM missions WHERE id = $1 FOR UPDATE',
          [id]
        );
        const row = existingRes.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
        }

        const current = mapPgMissionRow(row);
        const currentIsOfficial =
          current.sequenceOrder !== null && current.sequenceOrder !== undefined;
        const isStarted = await hasOfficialCircuitStartedPg(client);

        if (isStarted) {
          if (currentIsOfficial) {
            if (
              u.missionType === 'extra' ||
              (u.sequenceOrder === null && u.missionType !== 'official')
            ) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. Não é permitido rebaixar uma missão oficial para extra.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            if (
              u.sequenceOrder !== undefined &&
              u.sequenceOrder !== null &&
              Number(u.sequenceOrder) !== current.sequenceOrder
            ) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. A ordem sequencial das missões oficiais está bloqueada.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            if (u.active !== undefined && Boolean(u.active) !== Boolean(current.active)) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. Não é permitido desativar ou alterar o status ativo de missões oficiais.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            let nextOfficialTimerMinutes: number | null = current.timerMinutes ?? null;
            if (u.timerMinutes !== undefined) {
              const requestedTimerMinutes =
                u.timerMinutes === null || u.timerMinutes === ''
                  ? null
                  : Math.trunc(Number(u.timerMinutes));

              if (
                requestedTimerMinutes !== null &&
                (isNaN(requestedTimerMinutes) ||
                  requestedTimerMinutes < MISSION_TIMER_MIN_MINUTES ||
                  requestedTimerMinutes > MISSION_TIMER_MAX_MINUTES)
              ) {
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo do cronômetro deve ser um número inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou vazio para herdar o padrão global).`,
                };
              }

              if (requestedTimerMinutes !== (current.timerMinutes ?? null)) {
                if (await hasActiveTimerForMissionPg(client, id, nowMs)) {
                  return {
                    ok: false,
                    httpStatus: 409,
                    error:
                      'Há participante(s) com o cronômetro desta missão em andamento neste momento. Aguarde a conclusão ou expiração antes de alterar o tempo.',
                    code: 'MISSION_TIMER_IN_PROGRESS',
                  };
                }
                nextOfficialTimerMinutes = requestedTimerMinutes;
              }
            }

            if (
              u.completionCriteria !== undefined &&
              String(u.completionCriteria).trim() !== String(current.completionCriteria).trim()
            ) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. Os critérios de conclusão das missões oficiais estão bloqueados.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            if (
              (u.requiresEvidence !== undefined &&
                Boolean(u.requiresEvidence) !== Boolean(current.requiresEvidence)) ||
              (u.evidenceType !== undefined &&
                (u.evidenceType || undefined) !== (current.evidenceType || undefined))
            ) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. A configuração de evidência das missões oficiais está bloqueada.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            if (u.points !== undefined && Number(u.points) !== current.points) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. A pontuação das missões oficiais é gerenciada dinamicamente pelo sistema.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            await client.query(
              'UPDATE missions SET title = $1, description = $2, timer_minutes = $3 WHERE id = $4',
              [
                u.title ?? current.title,
                u.description ?? current.description,
                nextOfficialTimerMinutes,
                id,
              ]
            );

            return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
          } else {
            const wantsOfficial =
              u.missionType === 'official' ||
              (u.sequenceOrder !== undefined &&
                u.sequenceOrder !== null &&
                u.sequenceOrder !== '');
            if (wantsOfficial) {
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. Não é permitido promover missões extras para o circuito oficial.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            const parsedTimerMinutes =
              u.timerMinutes !== undefined
                ? u.timerMinutes !== null && u.timerMinutes !== ''
                  ? Math.max(
                      MISSION_TIMER_MIN_MINUTES,
                      Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(u.timerMinutes)))
                    )
                  : null
                : (current.timerMinutes ?? null);

            const nextExtraRequiresEvidence =
              u.requiresEvidence !== undefined
                ? Boolean(u.requiresEvidence)
                : Boolean(current.requiresEvidence);
            const rawExtraEvType = String(u.evidenceType ?? current.evidenceType ?? '').toLowerCase();
            const nextExtraEvidenceType: MissionEvidenceType | null = nextExtraRequiresEvidence
              ? rawExtraEvType === 'photo' || rawExtraEvType === 'file' || rawExtraEvType === 'both'
                ? rawExtraEvType
                : 'photo'
              : null;

            await client.query(
              `
                UPDATE missions
                SET title = $1, description = $2, startup_id = $3, startup_name = $4,
                    category = $5, points = $6, estimated_time = $7, status = $8,
                    period = $9, completion_criteria = $10, active = $11,
                    sequence_order = NULL, timer_minutes = $12,
                    requires_evidence = $13, evidence_type = $14
                WHERE id = $15
              `,
              [
                u.title ?? current.title,
                u.description ?? current.description,
                u.startupId ?? current.startupId,
                u.startupName ?? current.startupName,
                u.category ?? current.category,
                toSafeNumber(u.points, current.points),
                u.estimatedTime ?? current.estimatedTime,
                u.status ?? current.status,
                u.period ?? current.period,
                u.completionCriteria ?? current.completionCriteria,
                Boolean(u.active ?? current.active),
                parsedTimerMinutes,
                nextExtraRequiresEvidence,
                nextExtraEvidenceType,
                id,
              ]
            );

            return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
          }
        }

        // Circuito ainda não iniciou: gestão estrutural completa
        let newSequenceOrder: number | null = current.sequenceOrder ?? null;
        if (u.missionType === 'extra') {
          newSequenceOrder = null;
        } else if (
          u.missionType === 'official' ||
          (u.sequenceOrder !== undefined && u.sequenceOrder !== null && u.sequenceOrder !== '')
        ) {
          const parsedSeq = Number(u.sequenceOrder);
          if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
            return {
              ok: false,
              httpStatus: 400,
              error:
                'A ordem sequencial deve ser um número inteiro positivo para missões do circuito oficial.',
              code: 'INVALID_SEQUENCE_ORDER',
            };
          }
          const nextTrackKey =
            u.trackId !== undefined
              ? String(u.trackId || 'default')
              : String(current.trackId || 'default');
          const dupRes = await client.query<{ id: string; title: string }>(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND id != $3 LIMIT 1",
            [nextTrackKey, parsedSeq, id]
          );
          const duplicate = dupRes.rows[0];
          if (duplicate) {
            return {
              ok: false,
              httpStatus: 409,
              error: `A posição ${parsedSeq} já está ocupada pela missão "${duplicate.title}". Escolha outra ordem sequencial.`,
              code: 'SEQUENCE_ORDER_DUPLICATE',
            };
          }
          newSequenceOrder = parsedSeq;
        }

        const parsedTimerMinutes =
          u.timerMinutes !== undefined
            ? u.timerMinutes !== null && u.timerMinutes !== ''
              ? Math.max(
                  MISSION_TIMER_MIN_MINUTES,
                  Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(u.timerMinutes)))
                )
              : null
            : (current.timerMinutes ?? null);

        const parsedRelativeWeight =
          u.relativeWeight !== undefined && u.relativeWeight !== null && u.relativeWeight !== ''
            ? Math.max(1, Math.trunc(Number(u.relativeWeight)))
            : (current.relativeWeight ?? 10);
        const parsedMaxVideoSeconds =
          u.maxVideoSeconds !== undefined
            ? u.maxVideoSeconds !== null && u.maxVideoSeconds !== ''
              ? Math.max(1, Math.min(300, Math.trunc(Number(u.maxVideoSeconds))))
              : null
            : (current.maxVideoSeconds ?? null);
        const nextTrackId =
          u.trackId !== undefined
            ? u.trackId
              ? String(u.trackId).trim()
              : null
            : (current.trackId ?? null);

        const willBeActive = Boolean(u.active ?? current.active);
        if (!willBeActive && newSequenceOrder !== null) {
          newSequenceOrder = null;
        }

        const nextRequiresEvidence =
          u.requiresEvidence !== undefined
            ? Boolean(u.requiresEvidence)
            : Boolean(current.requiresEvidence);
        const rawNextEvType = String(u.evidenceType ?? current.evidenceType ?? '').toLowerCase();
        const nextEvidenceType: MissionEvidenceType | null = nextRequiresEvidence
          ? VALID_MISSION_EVIDENCE_TYPES.includes(rawNextEvType as MissionEvidenceType)
            ? (rawNextEvType as MissionEvidenceType)
            : 'photo'
          : null;

        const nextAvailableFrom =
          u.availableFrom !== undefined
            ? u.availableFrom && String(u.availableFrom).trim()
              ? String(u.availableFrom).trim()
              : null
            : (current.availableFrom ?? null);

        const nextTimerEnabled =
          u.timerEnabled !== undefined
            ? u.timerEnabled !== false
            : current.timerEnabled !== false;

        await client.query(
          `
            UPDATE missions
            SET title = $1, description = $2, startup_id = $3, startup_name = $4,
                category = $5, points = $6, estimated_time = $7, status = $8,
                period = $9, completion_criteria = $10, active = $11,
                sequence_order = $12, track_id = $13, relative_weight = $14, timer_minutes = $15,
                requires_evidence = $16, evidence_type = $17, max_video_seconds = $18,
                available_from = $19, timer_enabled = $20
            WHERE id = $21
          `,
          [
            u.title ?? current.title,
            u.description ?? current.description,
            u.startupId ?? current.startupId,
            u.startupName ?? current.startupName,
            u.category ?? current.category,
            toSafeNumber(u.points, current.points),
            u.estimatedTime ?? current.estimatedTime,
            u.status ?? current.status,
            u.period ?? current.period,
            u.completionCriteria ?? current.completionCriteria,
            willBeActive,
            newSequenceOrder,
            nextTrackId,
            parsedRelativeWeight,
            parsedTimerMinutes,
            nextRequiresEvidence,
            nextEvidenceType,
            parsedMaxVideoSeconds,
            nextAvailableFrom,
            nextTimerEnabled,
            id,
          ]
        );

        const officialCountRes = await client.query<{ count: string | number }>(
          'SELECT COUNT(*) AS count FROM missions WHERE active = TRUE AND sequence_order IS NOT NULL'
        );
        if (toSafeNumber(officialCountRes.rows[0]?.count, 0) > 0) {
          await compactCircuitSequencesPg(client);
          await recalculateCircuitMissionPointsPg(client);
        }

        return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
      });
    },

    async deleteMission(id: string): Promise<MissionEngineResult<Mission[]>> {
      try {
        return await runTx<MissionEngineResult<Mission[]>>(async (client) => {
          await acquireCircuitStructuralLock(client);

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
              error:
                'O circuito oficial já foi iniciado por participantes. A exclusão de missões oficiais está bloqueada.',
              code: 'CIRCUIT_LOCKED',
            };
          }

          await client.query('DELETE FROM missions WHERE id = $1', [id]);

          if (isOfficial) {
            await compactCircuitSequencesPg(client);
            const officialCountRes = await client.query<{ count: string | number }>(
              'SELECT COUNT(*) AS count FROM missions WHERE active = TRUE AND sequence_order IS NOT NULL'
            );
            if (toSafeNumber(officialCountRes.rows[0]?.count, 0) > 0) {
              await recalculateCircuitMissionPointsPg(client);
            }
          }

          return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
        });
      } catch (err) {
        if (isPgFkViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'MISSION_HAS_AUDIT_HISTORY',
            error:
              'Não é possível excluir esta missão pois existem registros históricos auditáveis vinculados (evidências ou transações). Desative a missão em vez de excluí-la.',
          };
        }
        throw err;
      }
    },

    async getAdminTimers(): Promise<AdminTimersPayload> {
      return runTx((client) => readAdminTimersPg(client), { readOnly: true });
    },

    async updateAdminTimers(
      body: UpdateAdminTimersInput,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<UpdateAdminTimersResponse>> {
      return runTx<MissionEngineResult<UpdateAdminTimersResponse>>(async (client) => {
        await acquireCircuitStructuralLock(client);

        // Fase 1: Validar TODAS as alterações e locks antes de qualquer UPDATE (atomicidade total)
        let pendingDefaultMin: number | null = null;
        if (body.defaultTimerMinutes !== undefined) {
          const defMin = Math.trunc(Number(body.defaultTimerMinutes));
          if (
            isNaN(defMin) ||
            defMin < MISSION_TIMER_MIN_MINUTES ||
            defMin > MISSION_TIMER_MAX_MINUTES
          ) {
            return {
              ok: false,
              httpStatus: 400,
              error: `O tempo padrão deve ser um número inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos.`,
            };
          }

          const settingsRes = await client.query<{
            default_mission_timer_minutes?: number | string;
          }>('SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 FOR UPDATE');
          const currentDef = toSafeNumber(
            settingsRes.rows[0]?.default_mission_timer_minutes,
            MISSION_TIMER_DEFAULT_MINUTES
          );

          if (defMin !== currentDef && (await hasActiveTimerForDefaultMissionsPg(client, nowMs))) {
            return {
              ok: false,
              httpStatus: 409,
              error:
                'Há participante(s) com cronômetro em andamento em missão oficial que utiliza o tempo padrão global. Aguarde a conclusão ou expiração antes de alterar o tempo padrão.',
              code: 'MISSION_TIMER_IN_PROGRESS',
            };
          }

          pendingDefaultMin = defMin;
        }

        const pendingMissionUpdates: Array<{ id: string; timerMinutes: number | null }> = [];
        if (body.missionTimers && typeof body.missionTimers === 'object') {
          for (const [mId, val] of Object.entries(body.missionTimers)) {
            const mRes = await client.query<{
              id: string;
              title: string;
              sequence_order: number | string | null;
              timer_minutes: number | string | null;
            }>(
              'SELECT id, title, sequence_order, timer_minutes FROM missions WHERE id = $1 FOR UPDATE',
              [mId]
            );
            const mMission = mRes.rows[0];
            if (!mMission) continue;

            const isOfficial =
              mMission.sequence_order !== null && mMission.sequence_order !== undefined;
            const currentVal =
              mMission.timer_minutes !== null && mMission.timer_minutes !== undefined
                ? toSafeNumber(mMission.timer_minutes, MISSION_TIMER_DEFAULT_MINUTES)
                : null;
            const targetVal =
              val === null || val === undefined || String(val) === ''
                ? null
                : Math.trunc(Number(val));

            if (
              isOfficial &&
              targetVal !== currentVal &&
              (await hasActiveTimerForMissionPg(client, mId, nowMs))
            ) {
              return {
                ok: false,
                httpStatus: 409,
                error: `Há participante(s) com o cronômetro da missão "${mMission.title}" em andamento neste momento. Aguarde a conclusão ou expiração antes de alterar este tempo.`,
                code: 'MISSION_TIMER_IN_PROGRESS',
              };
            }

            if (targetVal !== null) {
              if (
                isNaN(targetVal) ||
                targetVal < MISSION_TIMER_MIN_MINUTES ||
                targetVal > MISSION_TIMER_MAX_MINUTES
              ) {
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo individual da missão ${mId} deve estar entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou nulo para herdar o padrão global).`,
                };
              }
            }

            pendingMissionUpdates.push({ id: mId, timerMinutes: targetVal });
          }
        }

        // Fase 2: Aplicar todas as atualizações de forma atômica após validação completa
        if (pendingDefaultMin !== null) {
          await client.query(
            'UPDATE event_settings SET default_mission_timer_minutes = $1 WHERE id = 1',
            [pendingDefaultMin]
          );
        }

        for (const upd of pendingMissionUpdates) {
          if (upd.timerMinutes === null) {
            await client.query('UPDATE missions SET timer_minutes = NULL WHERE id = $1', [upd.id]);
          } else {
            await client.query('UPDATE missions SET timer_minutes = $1 WHERE id = $2', [
              upd.timerMinutes,
              upd.id,
            ]);
          }
        }

        const payload = await readAdminTimersPg(client);
        return {
          ok: true,
          httpStatus: 200,
          data: {
            success: true,
            message: 'Configurações de cronômetro atualizadas com sucesso!',
            ...payload,
          },
        };
      });
    },

    // ========================================================================
    // ETAPA 3.4B — Progresso e Cronômetros (PostgreSQL)
    // ========================================================================

    async ensureParticipantFirstMissionUnlocked(participantId: string): Promise<void> {
      await runTx(async (client) => {
        await acquireCircuitSharedLock(client);
        await client.query('SELECT id FROM participants WHERE id = $1 FOR UPDATE', [participantId]);
        await ensureFirstMissionUnlockedPg(client, participantId);
      });
    },

    async getMissionConfiguredDurationSeconds(missionId: string): Promise<number> {
      return runTx((client) => getMissionConfiguredDurationSecondsPg(client, missionId), {
        readOnly: true,
      });
    },

    async getParticipantMissions(
      participantId: string,
      nowMs: number = Date.now()
    ): Promise<ParticipantMissionView[]> {
      return runTx(async (client) => {
        await acquireCircuitSharedLock(client);
        return buildParticipantMissionsPg(client, participantId, nowMs);
      });
    },

    async startMissionForParticipant(
      participantId: string,
      missionId: string,
      nowMs: number = Date.now()
    ): Promise<StartMissionResult> {
      return runTx((client) => startMissionInTxPg(client, participantId, missionId, nowMs));
    },

    async getMissionTimer(
      participantId: string,
      missionId: string,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<MissionTimerPayload>> {
      return runTx(
        async (client) => {
          const pmRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1',
            [participantId, missionId]
          );
          const pm = pmRes.rows[0];

          const mRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM missions WHERE id = $1 LIMIT 1',
            [missionId]
          );
          const missionRow = mRes.rows[0];
          if (!missionRow) {
            return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
          }

          const isOfficial =
            missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;
          const rawMaxBonus = missionRow.max_speed_bonus;
          if (
            isOfficial &&
            (rawMaxBonus === null ||
              rawMaxBonus === undefined ||
              !Number.isInteger(Number(rawMaxBonus)) ||
              Number(rawMaxBonus) < 0)
          ) {
            return {
              ok: false,
              httpStatus: 500,
              code: 'INVALID_CIRCUIT_SCORING',
              error: `Erro contábil: a missão oficial "${missionRow.title}" não possui max_speed_bonus dinâmico válido no banco.`,
            };
          }

          const isTimerEnabled = isEffectiveMissionTimerEnabled(
            missionRow.timer_enabled as boolean | number | null | undefined,
            await isEventTimersEnabledPg(client)
          );
          const missionMaxBonus = !isTimerEnabled
            ? 0
            : isOfficial
            ? toSafeNumber(rawMaxBonus, 0)
            : Number.isInteger(Number(rawMaxBonus)) && Number(rawMaxBonus) >= 0
            ? toSafeNumber(rawMaxBonus, 0)
            : 0;

          const durationSeconds = !isTimerEnabled
            ? 0
            : pm?.duration_seconds !== null && pm?.duration_seconds !== undefined
            ? toSafeNumber(pm.duration_seconds, 0)
            : await getMissionConfiguredDurationSecondsPg(client, missionId);

          if (!isTimerEnabled || !pm || pm.started_at_ms === null || pm.started_at_ms === undefined) {
            return {
              ok: true,
              httpStatus: 200,
              data: {
                missionId,
                status: pm ? String(pm.status) : 'Disponível',
                startedAtMs: null,
                submittedAtMs:
                  pm?.submitted_at_ms !== null && pm?.submitted_at_ms !== undefined
                    ? toSafeNumber(pm.submitted_at_ms, 0)
                    : null,
                durationSeconds,
                targetEndAtMs: null,
                serverTimeMs: nowMs,
                elapsedSeconds: 0,
                remainingSeconds: durationSeconds,
                potentialSpeedBonus: missionMaxBonus,
                speedBonusAwarded: 0,
                isExpired: false,
              },
            };
          }

          const startedAtMs = toSafeNumber(pm.started_at_ms, 0);
          const submittedAtMs =
            pm.submitted_at_ms !== null && pm.submitted_at_ms !== undefined
              ? toSafeNumber(pm.submitted_at_ms, 0)
              : null;
          const targetEndAtMs =
            pm.target_end_at_ms !== null && pm.target_end_at_ms !== undefined
              ? toSafeNumber(pm.target_end_at_ms, 0)
              : startedAtMs + durationSeconds * 1000;
          const pmStatus = String(pm.status);
          const isCompleted = pmStatus === 'Concluída';
          const isAwaitingValidation = pmStatus === 'Aguardando validação';

          let elapsedSeconds = 0;
          let remainingSeconds = durationSeconds;

          if (isCompleted && (submittedAtMs || pm.completed_at_ms)) {
            const refEndMs = submittedAtMs ?? toSafeNumber(pm.completed_at_ms, nowMs);
            elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1000));
            remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
          } else if (isAwaitingValidation && submittedAtMs) {
            // Alinhamento 3.4B: congela o tempo em submitted_at_ms
            elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1000));
            remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
          } else {
            elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1000));
            remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1000));
          }

          const isExpired = remainingSeconds <= 0;
          const potentialSpeedBonus =
            isCompleted || isExpired || durationSeconds <= 0
              ? 0
              : Math.max(
                  0,
                  Math.min(
                    missionMaxBonus,
                    Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
                  )
                );

          return {
            ok: true,
            httpStatus: 200,
            data: {
              missionId,
              status: pmStatus,
              startedAtMs,
              submittedAtMs,
              durationSeconds,
              targetEndAtMs,
              serverTimeMs: nowMs,
              elapsedSeconds,
              remainingSeconds,
              potentialSpeedBonus,
              speedBonusAwarded: toSafeNumber(pm.speed_bonus_awarded, 0),
              isExpired,
            },
          };
        },
        { readOnly: true }
      );
    },

    async updateParticipantMissionStatus(
      participantId: string,
      missionId: string,
      status: unknown,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<ParticipantMissionView | null>> {
      return runTx(async (client) => {
        const partRes = await client.query<{ id: string; status: string }>(
          'SELECT id, status FROM participants WHERE id = $1 LIMIT 1',
          [participantId]
        );
        const partRow = partRes.rows[0];
        if (!partRow) {
          return {
            ok: false,
            httpStatus: 401,
            code: 'AUTH_REQUIRED',
            error: 'Sessão de participante inválida.',
          };
        }
        if (String(partRow.status) === 'Desclassificado') {
          return {
            ok: false,
            httpStatus: 403,
            code: 'PARTICIPANT_DISQUALIFIED',
            error:
              'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
          };
        }

        if (status !== 'Em andamento') {
          return {
            ok: false,
            httpStatus: 403,
            code: 'DIRECT_UNLOCK_FORBIDDEN',
            error:
              'Operação bloqueada: não é permitido desbloquear ou concluir missões diretamente. Siga a sequência obrigatória.',
          };
        }

        const startRes = await startMissionInTxPg(client, participantId, missionId, nowMs);
        if (!startRes.ok) {
          return {
            ok: false,
            httpStatus: startRes.httpStatus,
            code: startRes.errorCode,
            error: startRes.error,
          };
        }

        const missions = await buildParticipantMissionsPg(client, participantId, nowMs);
        return {
          ok: true,
          httpStatus: 200,
          data: missions.find((m) => m.id === missionId) || null,
        };
      });
    },

    // ========================================================================
    // ETAPA 3.4C — Reserva, Crédito e Conclusão Atômica (PostgreSQL)
    // ========================================================================

    async calculateParticipantReservedPoints(
      participantId: string
    ): Promise<ParticipantPointsReservationSummary> {
      return runTx((client) => calculateReservedPointsPg(client, participantId), {
        readOnly: true,
      });
    },

    async creditPoints(input: CreditPointsInput): Promise<CreditPointsResult | null> {
      return runTx((client) => creditPointsInTxPg(client, input));
    },

    async completeSequentialMission(
      params: CompleteSequentialMissionInput
    ): Promise<CompleteSequentialMissionResult> {
      const nowMs = params.nowMs ?? Date.now();
      const exec = async (client: PgClientLike): Promise<CompleteSequentialMissionResult> => {
          // Ordem estrita de locks: shared(CIRCUIT) -> participants(id) FOR UPDATE
          await acquireCircuitSharedLock(client);

          const partLockRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
            [params.participantId]
          );
          const partLockRow = partLockRes.rows[0];
          if (!partLockRow) {
            return {
              ok: false,
              httpStatus: 404,
              status: 'PARTICIPANT_NOT_FOUND',
              message: 'Participante não encontrado.',
            };
          }
          if (String(partLockRow.status) === 'Desclassificado') {
            return {
              ok: false,
              httpStatus: 403,
              status: 'PARTICIPANT_DISQUALIFIED',
              code: 'PARTICIPANT_DISQUALIFIED',
              message:
                'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
            };
          }

          await ensureFirstMissionUnlockedPg(client, params.participantId, nowMs);

          const mRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM missions WHERE id = $1 LIMIT 1',
            [params.missionId]
          );
          const missionRow = mRes.rows[0];
          if (!missionRow) {
            return {
              ok: false,
              httpStatus: 404,
              status: 'INVALID_MISSION',
              message: 'Missão não encontrada no banco de dados.',
            };
          }

          const mission = mapPgMissionRow(missionRow);

          if (params.enforceNoEvidenceRequired) {
            const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
            if (availCheck.blocked) {
              return {
                ok: false,
                httpStatus: 403,
                status: 'MISSION_NOT_AVAILABLE_YET',
                code: 'MISSION_NOT_AVAILABLE_YET',
                availableFrom: availCheck.availableFromIso,
                message: `A missão "${mission.title}" só será liberada no horário autorizado do evento.`,
              };
            }
            if (mission.requiresEvidence) {
              return {
                ok: false,
                httpStatus: 400,
                status: 'EVIDENCE_REQUIRED',
                message: `A missão "${mission.title}" exige o envio e a aprovação administrativa de evidência antes da conclusão.`,
              };
            }
          }

          const seqOrder =
            missionRow.sequence_order !== null && missionRow.sequence_order !== undefined
              ? toSafeNumber(missionRow.sequence_order, 0)
              : null;

          if (!mission.active || seqOrder === null) {
            return {
              ok: false,
              httpStatus: 400,
              status: 'INVALID_MISSION',
              message: `A missão "${mission.title}" não faz parte da trilha ativa no momento.`,
            };
          }

          const baseCompleteEventKey = `COMPLETE:${params.participantId}:${mission.id}`;
          const completeEventKey = await resolveNextIdempotentEventKeyPg(
            client,
            params.participantId,
            baseCompleteEventKey
          );
          const existingCompleteTx = await findActiveTransactionByEventKeysPg(
            client,
            params.participantId,
            [baseCompleteEventKey, `${baseCompleteEventKey}:POST_SIM_REV`]
          );

          const pmRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 FOR UPDATE',
            [params.participantId, mission.id]
          );
          const pmRow = pmRes.rows[0];

          if (existingCompleteTx || (pmRow && String(pmRow.status) === 'Concluída')) {
            return {
              ok: false,
              httpStatus: 409,
              status: 'ALREADY_USED',
              alreadyUsed: true,
              alreadyCompleted: true,
              message: `A missão "${mission.title}" já foi concluída anteriormente e seus pontos já foram creditados.`,
            };
          }

          const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
          if (seqOrder > 1) {
            const prevRes = await client.query<{ id: string; title: string }>(
              "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND active = TRUE LIMIT 1",
              [missionTrackKey, seqOrder - 1]
            );
            const prevMissionRow = prevRes.rows[0];
            if (prevMissionRow) {
              const prevCompleteTx = await findActiveTransactionByEventKeysPg(
                client,
                params.participantId,
                [
                  `COMPLETE:${params.participantId}:${prevMissionRow.id}`,
                  `COMPLETE:${params.participantId}:${prevMissionRow.id}:POST_SIM_REV`,
                ]
              );
              const prevPmRes = await client.query<{ status: string }>(
                'SELECT status FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1',
                [params.participantId, prevMissionRow.id]
              );
              const prevPm = prevPmRes.rows[0];
              const isPrevCompleted =
                Boolean(prevCompleteTx) || (prevPm && String(prevPm.status) === 'Concluída');
              if (!isPrevCompleted) {
                return {
                  ok: false,
                  httpStatus: 403,
                  status: 'MISSION_LOCKED',
                  message: `Bloqueio sequencial: conclua primeiro a Missão 0${seqOrder - 1} ("${prevMissionRow.title}") antes de realizar a Missão 0${seqOrder}.`,
                };
              }
            }
          }

          // Validação de pontuação dinâmica antes de qualquer escrita (garante rollback limpo)
          const rawUnlock = missionRow.unlock_points;
          const rawCompletion = missionRow.completion_points;
          const rawBonus = missionRow.max_speed_bonus;
          if (
            rawUnlock === null ||
            rawUnlock === undefined ||
            rawCompletion === null ||
            rawCompletion === undefined ||
            rawBonus === null ||
            rawBonus === undefined ||
            !Number.isInteger(Number(rawUnlock)) ||
            Number(rawUnlock) < 0 ||
            !Number.isInteger(Number(rawCompletion)) ||
            Number(rawCompletion) <= 0 ||
            !Number.isInteger(Number(rawBonus)) ||
            Number(rawBonus) < 0
          ) {
            return {
              ok: false,
              httpStatus: 500,
              status: 'INVALID_CIRCUIT_SCORING',
              message: `Erro contábil: a missão oficial "${mission.title}" (ID: ${mission.id}) não possui valores dinâmicos válidos de pontuação no banco.`,
            };
          }

          // Verifica próxima missão antes de gravar para evitar erro parcial
          const nextRes = await client.query<Record<string, unknown>>(
            "SELECT * FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND active = TRUE LIMIT 1",
            [missionTrackKey, seqOrder + 1]
          );
          const nextMissionRow = nextRes.rows[0];
          if (nextMissionRow) {
            const rawNextUnlock = nextMissionRow.unlock_points;
            if (
              rawNextUnlock === null ||
              rawNextUnlock === undefined ||
              !Number.isInteger(Number(rawNextUnlock)) ||
              Number(rawNextUnlock) < 0
            ) {
              return {
                ok: false,
                httpStatus: 500,
                status: 'INVALID_CIRCUIT_SCORING',
                message: `Erro contábil: a próxima missão oficial "${nextMissionRow.title}" não possui pontuação dinâmica de desbloqueio válida.`,
              };
            }
          }

          if (params.qrCodeRow) {
            const scanEx = await client.query<{ id: string }>(
              'SELECT id FROM qr_scans WHERE qr_code_id = $1 AND participant_id = $2 LIMIT 1',
              [params.qrCodeRow.id, params.participantId]
            );
            if (scanEx.rows[0]) {
              return {
                ok: false,
                httpStatus: 409,
                status: 'ALREADY_USED',
                alreadyUsed: true,
                alreadyCompleted: true,
                message: `Código ${params.qrCodeRow.code} já utilizado! Você já concluiu a missão "${mission.title}".`,
              };
            }

            await client.query(
              'UPDATE qr_codes SET scans_count = scans_count + 1 WHERE id = $1',
              [params.qrCodeRow.id]
            );
            await client.query(
              'INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at) VALUES ($1, $2, $3, $4)',
              [
                `scan-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
                params.qrCodeRow.id,
                params.participantId,
                new Date(nowMs).toISOString(),
              ]
            );
          }

          const missionUnlockPoints = toSafeNumber(rawUnlock, 0);
          const missionCompletionPoints = toSafeNumber(rawCompletion, 0);
          const missionMaxSpeedBonus = toSafeNumber(rawBonus, 0);

          const missionTimerEnabled = isEffectiveMissionTimerEnabled(
            missionRow.timer_enabled as boolean | number | null | undefined,
            await isEventTimersEnabledPg(client)
          );
          const startedAtMs =
            missionTimerEnabled && pmRow?.started_at_ms !== null && pmRow?.started_at_ms !== undefined
              ? toSafeNumber(pmRow.started_at_ms, 0)
              : null;
          const submittedAtMs =
            pmRow?.submitted_at_ms !== null && pmRow?.submitted_at_ms !== undefined
              ? toSafeNumber(pmRow.submitted_at_ms, 0)
              : null;
          const durationSeconds = !missionTimerEnabled
            ? 0
            : pmRow?.duration_seconds !== null && pmRow?.duration_seconds !== undefined
            ? toSafeNumber(pmRow.duration_seconds, 0)
            : await getMissionConfiguredDurationSecondsPg(client, mission.id);

          let elapsedSeconds = 0;
          let speedBonus = 0;
          if (missionTimerEnabled && startedAtMs && missionMaxSpeedBonus > 0) {
            const effectiveEndMs = submittedAtMs ?? nowMs;
            elapsedSeconds = Math.max(0, Math.round((effectiveEndMs - startedAtMs) / 1000));
            const remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
            if (remainingSeconds > 0 && durationSeconds > 0) {
              speedBonus = Math.round(missionMaxSpeedBonus * (remainingSeconds / durationSeconds));
              speedBonus = Math.max(0, Math.min(missionMaxSpeedBonus, speedBonus));
            }
          }

          // 1. Pontos de desbloqueio creditados exclusivamente na conclusão da própria missão
          let awardedUnlockPoints = 0;
          let newlyCreditedUnlockPoints = 0;
          {
            const legacyUnlockTx = await findActiveTransactionByEventKeysPg(
              client,
              params.participantId,
              [
                `UNLOCK:${params.participantId}:${mission.id}`,
                `UNLOCK:${params.participantId}:${mission.id}:POST_SIM_REV`,
              ]
            );
            const revRes = await client.query<{ id: string }>(
              'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
              [`REVERSAL:${params.participantId}:${mission.id}`]
            );
            const reversalTx = revRes.rows[0];
            const validatedUnlockTx = await findActiveTransactionByEventKeysPg(
              client,
              params.participantId,
              [
                `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`,
                `UNLOCK_VALIDATED:${params.participantId}:${mission.id}:POST_SIM_REV`,
              ]
            );

            const hasEffectiveUnlock =
              (Boolean(legacyUnlockTx) && !Boolean(reversalTx)) || Boolean(validatedUnlockTx);

            if (!hasEffectiveUnlock) {
              const baseUnlockKey = Boolean(reversalTx)
                ? `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`
                : `UNLOCK:${params.participantId}:${mission.id}`;
              const unlockEventKey = await resolveNextIdempotentEventKeyPg(
                client,
                params.participantId,
                baseUnlockKey
              );
              const unlockCredit = await creditPointsInTxPg(client, {
                participantId: params.participantId,
                pointsDelta: missionUnlockPoints,
                sourceType: 'Missão',
                sourceTitle: `Desbloqueio: ${mission.title}`,
                incrementMissionCount: false,
                eventKey: unlockEventKey,
                missionId: mission.id,
                sourceCompletionId: params.sourceCompletionId,
                nowMs,
              });
              newlyCreditedUnlockPoints = unlockCredit?.effectiveDelta ?? 0;
              awardedUnlockPoints = newlyCreditedUnlockPoints;
            } else {
              awardedUnlockPoints = validatedUnlockTx
                ? validatedUnlockTx.points_delta
                : legacyUnlockTx?.points_delta ?? missionUnlockPoints;
            }
          }

          // 2. Pontos de conclusão
          const completionSourceTitle = params.qrCodeRow
            ? `Conclusão (${params.qrCodeRow.code}): ${mission.title}`
            : `Conclusão: ${mission.title}`;
          const completionCredit = await creditPointsInTxPg(client, {
            participantId: params.participantId,
            pointsDelta: missionCompletionPoints,
            sourceType: params.sourceType,
            sourceTitle: completionSourceTitle,
            visitedStartupId: mission.startupId,
            incrementMissionCount: true,
            eventKey: completeEventKey,
            missionId: mission.id,
            sourceCompletionId: params.sourceCompletionId,
            nowMs,
          });
          const awardedCompletionPoints = completionCredit?.effectiveDelta ?? 0;

          // 3. Bônus de velocidade proporcional
          let awardedSpeedBonus = 0;
          if (speedBonus > 0) {
            const speedBonusEventKey = await resolveNextIdempotentEventKeyPg(
              client,
              params.participantId,
              `SPEED_BONUS:${params.participantId}:${mission.id}`
            );
            const bonusCredit = await creditPointsInTxPg(client, {
              participantId: params.participantId,
              pointsDelta: speedBonus,
              sourceType: 'Missão',
              sourceTitle: `Bônus de Velocidade (+${speedBonus} pts): ${mission.title}`,
              incrementMissionCount: false,
              eventKey: speedBonusEventKey,
              missionId: mission.id,
              sourceCompletionId: params.sourceCompletionId,
              nowMs,
            });
            awardedSpeedBonus = bonusCredit?.effectiveDelta ?? 0;
          }

          const totalAwardedOnPm =
            awardedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;

          await client.query(
            `
              UPDATE participant_missions
              SET status = 'Concluída',
                  completed_at_ms = $1,
                  elapsed_seconds = $2,
                  unlock_points_awarded = $3,
                  completion_points_awarded = $4,
                  speed_bonus_awarded = $5,
                  total_points_awarded = $6
              WHERE participant_id = $7 AND mission_id = $8
            `,
            [
              nowMs,
              elapsedSeconds,
              awardedUnlockPoints,
              awardedCompletionPoints,
              awardedSpeedBonus,
              totalAwardedOnPm,
              params.participantId,
              mission.id,
            ]
          );

          // 4. Desbloqueia funcionalmente a próxima missão (0 pts antecipados)
          let nextMissionUnlockedTitle: string | null = null;
          if (nextMissionRow) {
            const nextMissionId = String(nextMissionRow.id);
            nextMissionUnlockedTitle = String(nextMissionRow.title);
            await client.query(
              `
                INSERT INTO participant_missions (
                  id, participant_id, mission_id, sequence_order, status,
                  unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
                  speed_bonus_awarded, total_points_awarded
                ) VALUES ($1, $2, $3, $4, 'Disponível', $5, 0, 0, 0, 0)
                ON CONFLICT (participant_id, mission_id) DO UPDATE SET
                  status = CASE WHEN participant_missions.status = 'Concluída' THEN 'Concluída' ELSE 'Disponível' END,
                  unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, EXCLUDED.unlocked_at_ms)
              `,
              [
                `pm-${params.participantId}-${nextMissionId}`,
                params.participantId,
                nextMissionId,
                seqOrder + 1,
                nowMs,
              ]
            );
          }

          const finalPartRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participants WHERE id = $1 LIMIT 1',
            [params.participantId]
          );
          const finalPartRow = finalPartRes.rows[0];
          const dynRank = await computeDynamicRankingPositionPg(
            client,
            toSafeNumber(finalPartRow.points, 0),
            toSafeNumber(finalPartRow.completed_missions_count, 0),
            String(finalPartRow.registered_at)
          );

          const totalMissionPoints =
            newlyCreditedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;

          return {
            ok: true,
            httpStatus: 200,
            status: 'VALIDATED',
            missionId: mission.id,
            missionTitle: mission.title,
            completionPointsAwarded: awardedCompletionPoints,
            speedBonusAwarded: awardedSpeedBonus,
            unlockPointsAwarded: 0,
            initialUnlockPointsAwarded: newlyCreditedUnlockPoints,
            missionPointsAwarded: totalMissionPoints,
            pointsAwarded: totalMissionPoints,
            nextMissionUnlocked: nextMissionUnlockedTitle,
            participant: mapPgParticipantRow(finalPartRow, dynRank),
            message: `Missão "${mission.title}" concluída (+${awardedCompletionPoints} pts)${
              newlyCreditedUnlockPoints > 0
                ? ` +${newlyCreditedUnlockPoints} pts de desbloqueio`
                : ''
            }.`,
          };
      };

      if (params.existingClient) {
        return await exec(params.existingClient as PgClientLike);
      }

      try {
        return await runTx<CompleteSequentialMissionResult>(exec);
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            status: 'ALREADY_USED',
            alreadyUsed: true,
            alreadyCompleted: true,
            message: 'Esta operação já foi registrada anteriormente (proteção contra duplicidade).',
          };
        }
        throw err;
      }
    },

    async completeExtraMission(
      params: CompleteExtraMissionInput
    ): Promise<CompleteExtraMissionResult> {
      const nowMs = params.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const exec = async (client: PgClientLike): Promise<CompleteExtraMissionResult> => {
        await acquireCircuitSharedLock(client);

        const partRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
          [params.participantId]
        );
        const participantRow = partRes.rows[0];
        if (!participantRow) {
          return { ok: false, httpStatus: 404, error: 'Participante não encontrado para conclusão.' };
        }
        if (String(participantRow.status) === 'Desclassificado') {
          return {
            ok: false,
            httpStatus: 403,
            code: 'PARTICIPANT_DISQUALIFIED',
            error: 'Participante desclassificado não pode acumular pontos competitivos.',
          };
        }

        const mRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM missions WHERE id = $1 LIMIT 1',
          [params.missionId]
        );
        const missionRow = mRes.rows[0];
        if (!missionRow) {
          return { ok: false, httpStatus: 404, error: 'Missão extra não encontrada.' };
        }

        const baseEventKey = `COMPLETE:${params.participantId}:${params.missionId}`;
        const existingTx = await findActiveTransactionByEventKeysPg(client, params.participantId, [
          baseEventKey,
          `${baseEventKey}:POST_SIM_REV`,
        ]);

        const prevPoints = toSafeNumber(participantRow.points, 0);
        const requestedPts = Math.max(0, Math.trunc(toSafeNumber(missionRow.points, 0)));
        const reservation = await calculateReservedPointsPg(client, params.participantId);
        const maxAllowedByReserve = Math.max(0, reservation.freeMargin);
        const pointsDelta = existingTx
          ? 0
          : Math.max(
              0,
              Math.min(requestedPts, maxAllowedByReserve, MAX_PARTICIPANT_POINTS_LIMIT - prevPoints)
            );
        const newPoints = prevPoints + pointsDelta;

        const exPmRes = await client.query<{ id: string }>(
          'SELECT id FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1',
          [params.participantId, params.missionId]
        );
        const existingPm = exPmRes.rows[0];

        if (existingPm) {
          await client.query(
            `UPDATE participant_missions
             SET status = 'Concluída', completed_at_ms = $1, completion_points_awarded = $2, total_points_awarded = $3
             WHERE id = $4`,
            [nowMs, pointsDelta, pointsDelta, existingPm.id]
          );
        } else {
          await client.query(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, unlocked_at_ms, completed_at_ms,
               completion_points_awarded, total_points_awarded
             ) VALUES ($1, $2, $3, 0, 'Concluída', $4, $5, $6, $7)`,
            [
              `pm-${params.participantId}-${params.missionId}`,
              params.participantId,
              params.missionId,
              nowMs,
              nowMs,
              pointsDelta,
              pointsDelta,
            ]
          );
        }

        if (pointsDelta > 0) {
          const eventKey = await resolveNextIdempotentEventKeyPg(
            client,
            params.participantId,
            baseEventKey
          );
          const visitedList = parseJsonField<string[]>(participantRow.visited_startups_json, []);
          const nextVisited = [...visitedList];
          const startupId = String(missionRow.startup_id || '');
          if (startupId && !nextVisited.includes(startupId)) {
            nextVisited.push(startupId);
          }

          await client.query(
            `UPDATE participants
             SET points = $1, completed_missions_count = completed_missions_count + 1, visited_startups_json = $2::jsonb
             WHERE id = $3`,
            [newPoints, JSON.stringify(nextVisited), params.participantId]
          );

          await client.query(
            `INSERT INTO points_transactions (
               id, event_id, participant_id, participant_name, source_type, source_title,
               points_delta, previous_balance, new_balance, created_at, created_at_ms,
               event_key, mission_id, source_completion_id
             ) VALUES ($1, 'default', $2, $3, 'Missão', $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
              `tx-${nowMs}-${Math.floor(Math.random() * 10000)}`,
              params.participantId,
              String(participantRow.name),
              `Missão Extra: ${String(missionRow.title || 'Missão Extra')}`,
              pointsDelta,
              prevPoints,
              newPoints,
              nowIso,
              nowMs,
              eventKey,
              params.missionId,
              params.sourceCompletionId || null,
            ]
          );
        }

        return { ok: true, httpStatus: 200, pointsAwarded: pointsDelta };
      };

      if (params.existingClient) {
        return await exec(params.existingClient as PgClientLike);
      }
      return runTx<CompleteExtraMissionResult>(exec);
    },
  };
}
