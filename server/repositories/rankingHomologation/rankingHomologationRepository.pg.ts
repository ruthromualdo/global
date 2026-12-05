import crypto from 'node:crypto';
import type { Pool } from 'pg';
import type {
  AdminDashboardMetrics,
  DailyRankingDaySummary,
  DailyRankingEntry,
  Participant,
  PointsTransaction,
  PublicRankingEntry,
  WinnerHomologation,
} from '../../../src/types';
import { TOTAL_CIRCUIT_POINTS as MAX_PARTICIPANT_POINTS } from '../../domain/circuitScoringMath';
import {
  DAILY_AWARD_DAYS,
  ELIGIBLE_DAILY_RANKING_SOURCE_TYPES,
  formatMsToBrasiliaDate,
  type OfficialEventDayConfig,
  parseStoredDateToBrasiliaIso,
  resolveTransactionTimestampMs,
  sortDailyRankingEntries,
} from '../../domain/dailyRankingRules';
import {
  parseJsonField,
  type PgClientLike,
  toBool,
  toSafeNumber,
  withPgTransaction,
} from '../../db/pgHelpers';
import { normalizeUserRole } from '../../security/authCrypto';
import { createPgMissionEngineRepository } from '../missionEngine/missionEngineRepository.pg';
import type { ParticipantPointsReservationSummary } from '../missionEngine/missionEngineRepository.types';
import type {
  AdjustParticipantPointsData,
  AdjustParticipantPointsInput,
  CreateHomologationData,
  CreateHomologationInput,
  DisqualifyParticipantData,
  DisqualifyParticipantInput,
  HomologationSnapshot,
  HomologationsListPayload,
  RankingHomologationRepository,
  RankingHomologationResult,
} from './rankingHomologationRepository.types';

export interface PgRankingHomologationRepositoryOptions {
  schemaName?: string;
}

type Queryable = Pick<PgClientLike, 'query'>;

class TxAbortWithResult extends Error {
  public readonly result: RankingHomologationResult<never>;

  constructor(result: RankingHomologationResult<never>) {
    super('TX_ABORT_WITH_RESULT');
    this.result = result;
  }
}

function formatNowBr(nowMs: number): string {
  return new Date(nowMs).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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

function mapPgTransactionRow(row: Record<string, unknown>): PointsTransaction {
  return {
    id: String(row.id),
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    sourceType: row.source_type as PointsTransaction['sourceType'],
    sourceTitle: String(row.source_title),
    pointsDelta: toSafeNumber(row.points_delta, 0),
    previousBalance: toSafeNumber(row.previous_balance, 0),
    newBalance: toSafeNumber(row.new_balance, 0),
    createdAt: String(row.created_at),
  };
}

function mapPgHomologationRow(row: Record<string, unknown>): WinnerHomologation {
  const parsed = parseJsonField<{
    total?: number;
    approved?: number;
    pending?: number;
    rejected?: number;
  }>(row.evidence_summary_json, {});

  return {
    id: String(row.id),
    scope: String(row.scope) as 'GERAL' | 'DIARIO',
    eventDate: row.event_date ? String(row.event_date) : null,
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    points: toSafeNumber(row.points, 0),
    rankingPosition: toSafeNumber(row.ranking_position, 1),
    evidenceSummary: {
      total: toSafeNumber(parsed.total, 0),
      approved: toSafeNumber(parsed.approved, 0),
      pending: toSafeNumber(parsed.pending, 0),
      rejected: toSafeNumber(parsed.rejected, 0),
    },
    dataFingerprint: String(row.data_fingerprint),
    homologatedBy: String(row.homologated_by),
    homologatedAt: String(row.homologated_at),
    homologatedAtMs: toSafeNumber(row.homologated_at_ms, 0),
    status: String(row.status) as 'Homologado' | 'Invalidado',
    invalidatedReason: row.invalidated_reason ? String(row.invalidated_reason) : null,
    invalidatedAt: row.invalidated_at ? String(row.invalidated_at) : null,
  };
}

/**
 * Calcula o ranking diário ao vivo no PostgreSQL para um dia oficial,
 * preservando exatamente a janela [00:00:00.000, 16:30:00.000) em America/Sao_Paulo,
 * exclusão de ajustes/estornos e desempate determinístico.
 */
export async function computeLiveDailyRankingPg(
  client: Queryable,
  dayConfig: OfficialEventDayConfig,
  currentUserId?: string
): Promise<DailyRankingEntry[]> {
  const partRes = await client.query<{
    id: string;
    name: string;
    nickname: string;
    avatar: string;
    show_nickname_in_public_ranking: boolean;
    status: string;
  }>(
    `SELECT id, name, nickname, avatar, show_nickname_in_public_ranking, status
     FROM participants
     WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'`
  );
  const extraRes = await client.query<{ id: string }>(
    'SELECT id FROM missions WHERE sequence_order IS NULL'
  );
  const txRes = await client.query<{
    id: string;
    participant_id: string;
    source_type: string;
    points_delta: number | string;
    created_at: string;
    created_at_ms: number | string | null;
    event_key: string | null;
    mission_id: string | null;
  }>(
    `SELECT pt.id, pt.participant_id, pt.source_type, pt.points_delta, pt.created_at, pt.created_at_ms, pt.event_key, pt.mission_id
     FROM points_transactions pt
     INNER JOIN participants p ON p.id = pt.participant_id
     WHERE UPPER(p.role) = 'PARTICIPANT' AND p.status = 'Ativo'`
  );
  const pmRes = await client.query<{ participant_id: string; completed_at_ms: number | string }>(
    `SELECT pm.participant_id, pm.completed_at_ms
     FROM participant_missions pm
     INNER JOIN participants p ON p.id = pm.participant_id
     WHERE UPPER(p.role) = 'PARTICIPANT'
       AND p.status = 'Ativo'
       AND pm.status = 'Concluída'
       AND pm.completed_at_ms IS NOT NULL
       AND pm.completed_at_ms >= $1
       AND pm.completed_at_ms < $2
       AND NOT EXISTS (
         SELECT 1
         FROM mission_completions mc
         WHERE mc.participant_id = pm.participant_id
           AND mc.mission_id = pm.mission_id
           AND mc.status = 'Rejeitada'
           AND mc.reversed_at IS NOT NULL
       )`,
    [dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs]
  );

  const participantMap = new Map(partRes.rows.map((p) => [p.id, p]));
  const extraMissionIds = new Set(extraRes.rows.map((m) => m.id));

  const legacyReversalKeys = new Set<string>();
  const reversedTxIds = new Set<string>();
  for (const tx of txRes.rows) {
    if (!tx.event_key) continue;
    if (tx.event_key.startsWith('REVERSAL:')) {
      legacyReversalKeys.add(tx.event_key);
    } else if (
      tx.event_key.startsWith('REVERSAL_SIMULATION:') ||
      tx.event_key.startsWith('REVERSAL_EVIDENCE:')
    ) {
      const parts = tx.event_key.split(':');
      if (parts.length >= 3) {
        reversedTxIds.add(parts.slice(2).join(':'));
      }
    }
  }

  const dailyPointsByParticipant = new Map<string, number>();
  const lastCompletedMsByParticipant = new Map<string, number>();
  const completedCountByParticipant = new Map<string, number>();

  for (const tx of txRes.rows) {
    if (!ELIGIBLE_DAILY_RANKING_SOURCE_TYPES.has(tx.source_type)) continue;

    const delta = toSafeNumber(tx.points_delta, 0);
    if (delta <= 0) continue;
    if (tx.event_key?.startsWith('REVERSAL')) continue;
    if (reversedTxIds.has(tx.id)) continue;
    if (tx.event_key && tx.event_key.startsWith('UNLOCK:')) {
      const suffix = tx.event_key.slice('UNLOCK:'.length);
      if (legacyReversalKeys.has(`REVERSAL:${suffix}`)) continue;
    }

    const txMs = resolveTransactionTimestampMs(tx.created_at_ms, tx.created_at);
    if (txMs === null) continue;
    if (txMs < dayConfig.dayStartMs || txMs >= dayConfig.scheduledCloseAtMs) continue;

    dailyPointsByParticipant.set(
      tx.participant_id,
      (dailyPointsByParticipant.get(tx.participant_id) || 0) + delta
    );

    if (
      tx.mission_id &&
      extraMissionIds.has(tx.mission_id) &&
      !tx.event_key?.startsWith('UNLOCK') &&
      !tx.event_key?.startsWith('SPEED_BONUS')
    ) {
      const prev = lastCompletedMsByParticipant.get(tx.participant_id);
      if (prev === undefined || txMs > prev) {
        lastCompletedMsByParticipant.set(tx.participant_id, txMs);
      }
      completedCountByParticipant.set(
        tx.participant_id,
        (completedCountByParticipant.get(tx.participant_id) || 0) + 1
      );
    }
  }

  for (const pm of pmRes.rows) {
    const compMs = toSafeNumber(pm.completed_at_ms, 0);
    const prev = lastCompletedMsByParticipant.get(pm.participant_id);
    if (prev === undefined || compMs > prev) {
      lastCompletedMsByParticipant.set(pm.participant_id, compMs);
    }
    completedCountByParticipant.set(
      pm.participant_id,
      (completedCountByParticipant.get(pm.participant_id) || 0) + 1
    );
  }

  const entries: Omit<DailyRankingEntry, 'position'>[] = [];
  for (const [participantId, dailyPoints] of dailyPointsByParticipant.entries()) {
    if (dailyPoints <= 0) continue;
    const p = participantMap.get(participantId);
    if (!p) continue;

    const displayName = toBool(p.show_nickname_in_public_ranking, true) ? p.nickname : p.name;
    entries.push({
      participantId: p.id,
      displayName,
      avatar: p.avatar,
      dailyPoints,
      completedMissionsInDay: completedCountByParticipant.get(p.id) || 0,
      lastMissionCompletedAtMs: lastCompletedMsByParticipant.get(p.id) ?? null,
      isCurrentUser: currentUserId ? p.id === currentUserId : false,
    });
  }

  return sortDailyRankingEntries(entries);
}

/**
 * Calcula o snapshot canônico e fingerprint SHA-256 de homologação no PostgreSQL.
 * PRESERVA a ordenação original de `GERAL` (`points DESC, completed_missions_count DESC, id ASC`)
 * sem alterar a regra existente.
 */
export async function computeHomologationSnapshotPg(
  client: Queryable,
  scope: 'GERAL' | 'DIARIO',
  eventDate: string | null
): Promise<HomologationSnapshot> {
  if (scope === 'GERAL') {
    const rankRes = await client.query<{
      id: string;
      name: string;
      nickname: string;
      points: number | string;
      ranking_position: number | string;
      completed_missions_count: number | string;
    }>(
      `SELECT id, name, nickname, points, ranking_position, completed_missions_count
       FROM participants
       WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'
       ORDER BY points DESC, completed_missions_count DESC, id ASC`
    );

    const ranking = rankRes.rows.map((row, idx) => ({
      participantId: row.id,
      participantName: row.name,
      points: toSafeNumber(row.points, 0),
      position: idx + 1,
    }));

    const leader = ranking[0] || null;
    const leaderEvidences = leader
      ? (
          await client.query<{
            id: string;
            mission_id: string;
            status: string;
            points_awarded: number | string;
            reversed_points: number | string;
          }>(
            `SELECT id, mission_id, status, points_awarded, reversed_points
             FROM mission_completions
             WHERE participant_id = $1
             ORDER BY id ASC`,
            [leader.participantId]
          )
        ).rows
      : [];

    const evidenceSummary = {
      total: leaderEvidences.length,
      approved: leaderEvidences.filter((e) => e.status === 'Aprovada').length,
      pending: leaderEvidences.filter((e) => e.status === 'Pendente').length,
      rejected: leaderEvidences.filter((e) => e.status === 'Rejeitada').length,
    };

    const canonicalPayload = {
      scope: 'GERAL',
      eventDate: null,
      leader,
      topThree: ranking.slice(0, 3),
      leaderEvidences: leaderEvidences.map((e) => ({
        id: e.id,
        missionId: e.mission_id,
        status: e.status,
        pointsAwarded: toSafeNumber(e.points_awarded, 0),
        reversedPoints: toSafeNumber(e.reversed_points, 0),
      })),
    };

    const dataFingerprint = crypto
      .createHash('sha256')
      .update(JSON.stringify(canonicalPayload))
      .digest('hex');

    return {
      scope: 'GERAL',
      eventDate: null,
      leader,
      evidenceSummary,
      dataFingerprint,
    };
  }

  const dayConfig = DAILY_AWARD_DAYS.find((d) => d.eventDate === eventDate);
  if (!dayConfig) {
    return {
      scope: 'DIARIO',
      eventDate,
      leader: null,
      evidenceSummary: { total: 0, approved: 0, pending: 0, rejected: 0 },
      dataFingerprint: crypto
        .createHash('sha256')
        .update(JSON.stringify({ scope: 'DIARIO', eventDate, leader: null }))
        .digest('hex'),
    };
  }

  const liveDayRanking = await computeLiveDailyRankingPg(client, dayConfig);
  const topEntry = liveDayRanking[0] || null;
  let leader: {
    participantId: string;
    participantName: string;
    points: number;
    position: number;
    lastMissionCompletedAtMs: number | null;
  } | null = null;

  if (topEntry) {
    const pRes = await client.query<{ name: string }>(
      'SELECT name FROM participants WHERE id = $1 LIMIT 1',
      [topEntry.participantId]
    );
    leader = {
      participantId: topEntry.participantId,
      participantName: pRes.rows[0]?.name || topEntry.displayName,
      points: topEntry.dailyPoints,
      position: topEntry.position,
      lastMissionCompletedAtMs: topEntry.lastMissionCompletedAtMs,
    };
  }

  const dayMissionIds = leader
    ? (
        await client.query<{ mission_id: string }>(
          `SELECT DISTINCT mission_id
           FROM points_transactions
           WHERE participant_id = $1
             AND mission_id IS NOT NULL
             AND created_at_ms IS NOT NULL
             AND created_at_ms >= $2
             AND created_at_ms < $3`,
          [leader.participantId, dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs]
        )
      ).rows.map((r) => r.mission_id)
    : [];

  const leaderDayEvidences =
    leader && dayMissionIds.length > 0
      ? (
          await client.query<{
            id: string;
            mission_id: string;
            status: string;
            points_awarded: number | string;
            reversed_points: number | string;
          }>(
            `SELECT id, mission_id, status, points_awarded, reversed_points
             FROM mission_completions
             WHERE participant_id = $1
               AND mission_id = ANY($2::text[])
             ORDER BY id ASC`,
            [leader.participantId, dayMissionIds]
          )
        ).rows
      : [];

  const evidenceSummary = {
    total: leaderDayEvidences.length,
    approved: leaderDayEvidences.filter((e) => e.status === 'Aprovada').length,
    pending: leaderDayEvidences.filter((e) => e.status === 'Pendente').length,
    rejected: leaderDayEvidences.filter((e) => e.status === 'Rejeitada').length,
  };

  const canonicalPayload = {
    scope: 'DIARIO',
    eventDate: dayConfig.eventDate,
    leader,
    topThree: liveDayRanking.slice(0, 3).map((e) => ({
      participantId: e.participantId,
      dailyPoints: e.dailyPoints,
      position: e.position,
      lastMissionCompletedAtMs: e.lastMissionCompletedAtMs,
    })),
    leaderEvidences: leaderDayEvidences.map((e) => ({
      id: e.id,
      missionId: e.mission_id,
      status: e.status,
      pointsAwarded: toSafeNumber(e.points_awarded, 0),
      reversedPoints: toSafeNumber(e.reversed_points, 0),
    })),
  };

  const dataFingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex');

  return {
    scope: 'DIARIO',
    eventDate: dayConfig.eventDate,
    leader,
    evidenceSummary,
    dataFingerprint,
  };
}

/**
 * Revalida todas as homologações ativas ('Homologado') dentro do MESMO `PoolClient`
 * e da MESMA transação da operação que alterou pontuação/evidências/status.
 *
 * Ordem de lock: sempre chamada APÓS locks de `participants`/`mission_completions`,
 * adquirindo `pg_advisory_xact_lock` em ordem determinística `(scope, event_date)` — zero deadlocks.
 */
export async function revalidateActiveHomologationsPg(
  client: PgClientLike,
  triggerReason: string,
  nowMs: number = Date.now()
): Promise<number> {
  const activeRes = await client.query<Record<string, unknown>>(
    `SELECT * FROM winner_homologations
     WHERE status = 'Homologado'
     ORDER BY scope ASC, COALESCE(event_date, 'ALL') ASC, id ASC`
  );

  if (activeRes.rows.length === 0) return 0;

  let invalidatedCount = 0;
  const nowIso = new Date(nowMs).toISOString();

  for (const row of activeRes.rows) {
    const scope = String(row.scope) as 'GERAL' | 'DIARIO';
    const eventDate = row.event_date ? String(row.event_date) : null;
    const lockKey = `HOMOLOGATION:${scope}:${eventDate || 'ALL'}`;
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);

    const savedFingerprint = String(row.data_fingerprint || '');
    const currentSnapshot = await computeHomologationSnapshotPg(client, scope, eventDate);

    if (currentSnapshot.dataFingerprint !== savedFingerprint) {
      const upd = await client.query(
        `UPDATE winner_homologations
         SET status = 'Invalidado',
             invalidated_reason = $1,
             invalidated_at = $2
         WHERE id = $3 AND status = 'Homologado'`,
        [triggerReason, nowIso, String(row.id)]
      );
      if ((upd.rowCount || 0) > 0) {
        invalidatedCount += 1;
      }
    }
  }

  return invalidatedCount;
}

export function createPgRankingHomologationRepository(
  pool: Pool,
  options: PgRankingHomologationRepositoryOptions = {}
): RankingHomologationRepository {
  const schemaName = options.schemaName;
  if (schemaName && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inválido: "${schemaName}"`);
  }

  const missionEngineRepo = createPgMissionEngineRepository(pool, { schemaName });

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

  async function getPublicRankingPg(
    client: Queryable,
    currentUserId?: string
  ): Promise<PublicRankingEntry[]> {
    // Leitura pura com ROW_NUMBER() — ZERO UPDATE em GET!
    const res = await client.query<Record<string, unknown>>(
      `SELECT
         id,
         name,
         nickname,
         avatar,
         points,
         completed_missions_count,
         show_nickname_in_public_ranking,
         ROW_NUMBER() OVER (
           ORDER BY points DESC, completed_missions_count DESC, registered_at ASC
         ) AS position
       FROM participants
       WHERE status = 'Ativo' AND UPPER(role) = 'PARTICIPANT'
       ORDER BY position ASC`
    );

    return res.rows.map((row) => {
      const id = String(row.id);
      const showNick = toBool(row.show_nickname_in_public_ranking, true);
      return {
        position: toSafeNumber(row.position, 1),
        participantId: id,
        displayName: showNick ? String(row.nickname) : String(row.name),
        avatar: String(row.avatar),
        points: toSafeNumber(row.points, 0),
        completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
        isCurrentUser: Boolean(currentUserId && id === currentUserId),
      };
    });
  }

  async function listTransactionsPg(client: Queryable): Promise<PointsTransaction[]> {
    const res = await client.query<Record<string, unknown>>(
      'SELECT * FROM points_transactions ORDER BY created_at_ms DESC NULLS LAST, id DESC'
    );
    return res.rows.map(mapPgTransactionRow);
  }

  async function ensureDailyClosureSeedRowsPg(client: Queryable): Promise<void> {
    for (const day of DAILY_AWARD_DAYS) {
      await client.query(
        `INSERT INTO daily_ranking_closures (
           event_date, event_id, day_label, status, scheduled_close_at_ms, snapshot_json
         ) VALUES ($1, 'default', $2, 'Aberto', $3, '[]'::jsonb)
         ON CONFLICT DO NOTHING`,
        [day.eventDate, day.dayLabel, day.scheduledCloseAtMs]
      );
    }
  }

  async function calculateReservedPointsInClient(
    client: PgClientLike,
    participantId: string,
    currentPoints: number
  ): Promise<ParticipantPointsReservationSummary> {
    const missionsRes = await client.query<{
      id: string;
      sequence_order: number | string;
      title: string;
      unlock_points: number | string | null;
      completion_points: number | string | null;
      max_speed_bonus: number | string | null;
    }>(
      `SELECT id, sequence_order, title, unlock_points, completion_points, max_speed_bonus
       FROM missions
       WHERE active = TRUE AND sequence_order IS NOT NULL
       ORDER BY sequence_order ASC`
    );

    const pmRes = await client.query<{
      mission_id: string;
      status: string;
      unlock_points_awarded: number | string | null;
      completion_points_awarded: number | string | null;
      speed_bonus_awarded: number | string | null;
    }>(
      `SELECT mission_id, status, unlock_points_awarded, completion_points_awarded, speed_bonus_awarded
       FROM participant_missions
       WHERE participant_id = $1`,
      [participantId]
    );
    const pmByMission = new Map(pmRes.rows.map((r) => [r.mission_id, r]));

    const txRes = await client.query<{ event_key: string | null }>(
      `SELECT event_key
       FROM points_transactions
       WHERE participant_id = $1 AND event_key IS NOT NULL`,
      [participantId]
    );
    const txEventKeys = new Set(txRes.rows.map((r) => String(r.event_key || '')));

    let totalReservedPoints = 0;
    const missionBreakdown: ParticipantPointsReservationSummary['missionBreakdown'] = [];

    for (const m of missionsRes.rows) {
      const pm = pmByMission.get(m.id);
      const status = pm ? String(pm.status) : 'Bloqueada';
      const maxUnlock = toSafeNumber(m.unlock_points, 0);
      const maxCompletion = toSafeNumber(m.completion_points, 0);
      const maxSpeed = toSafeNumber(m.max_speed_bonus, 0);

      const isCompleted =
        status === 'Concluída' || txEventKeys.has(`COMPLETE:${participantId}:${m.id}`);

      const remainingUnlock = isCompleted
        ? 0
        : Math.max(0, maxUnlock - toSafeNumber(pm?.unlock_points_awarded, 0));
      const remainingCompletion = isCompleted
        ? 0
        : Math.max(0, maxCompletion - toSafeNumber(pm?.completion_points_awarded, 0));
      const remainingSpeedBonus = isCompleted
        ? 0
        : Math.max(0, maxSpeed - toSafeNumber(pm?.speed_bonus_awarded, 0));

      const totalMissionReserved = remainingUnlock + remainingCompletion + remainingSpeedBonus;
      totalReservedPoints += totalMissionReserved;

      missionBreakdown.push({
        missionId: m.id,
        sequenceOrder: toSafeNumber(m.sequence_order, 0),
        title: m.title,
        status,
        remainingUnlock,
        remainingCompletion,
        remainingSpeedBonus,
        totalMissionReserved,
      });
    }

    const freeMargin = Math.max(0, MAX_PARTICIPANT_POINTS - currentPoints - totalReservedPoints);
    return {
      participantId,
      currentPoints,
      maxPoints: MAX_PARTICIPANT_POINTS,
      totalReservedPoints,
      freeMargin,
      missionBreakdown,
    };
  }

  async function ensureDailyRankingsClosedUpToImpl(
    nowMs: number = Date.now()
  ): Promise<{ closedDates: string[] }> {
    const closedDates: string[] = [];
    const daysDue = DAILY_AWARD_DAYS.filter((day) => nowMs >= day.scheduledCloseAtMs);
    if (daysDue.length === 0) {
      return { closedDates };
    }

    // Leitura rápida sem lock para evitar contenção quando tudo já estiver encerrado
    const statusMap = await runRead(async (client) => {
      const res = await client.query<{ event_date: string; status: string }>(
        'SELECT event_date, status FROM daily_ranking_closures'
      );
      return new Map(res.rows.map((r) => [r.event_date, r.status]));
    });

    for (const day of daysDue) {
      if (statusMap.get(day.eventDate) === 'Encerrado') {
        continue;
      }

      const closed = await runTx<boolean>(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('DAILY_CLOSE:' || $1))", [
          day.eventDate,
        ]);

        await ensureDailyClosureSeedRowsPg(client);

        const existingRes = await client.query<{ status: string }>(
          'SELECT status FROM daily_ranking_closures WHERE event_date = $1 FOR UPDATE',
          [day.eventDate]
        );
        if (existingRes.rows[0]?.status === 'Encerrado') {
          return false;
        }

        const finalRanking = (await computeLiveDailyRankingPg(client, day)).map((entry) => ({
          position: entry.position,
          participantId: entry.participantId,
          displayName: entry.displayName,
          avatar: entry.avatar,
          dailyPoints: entry.dailyPoints,
          completedMissionsInDay: entry.completedMissionsInDay,
          lastMissionCompletedAtMs: entry.lastMissionCompletedAtMs,
        }));

        const winner = finalRanking[0] || null;

        const upd = await client.query(
          `UPDATE daily_ranking_closures
           SET status = 'Encerrado',
               closed_at_ms = $1,
               winner_participant_id = $2,
               winner_display_name = $3,
               winner_avatar = $4,
               winner_daily_points = $5,
               winner_last_mission_completed_at_ms = $6,
               snapshot_json = $7::jsonb
           WHERE event_date = $8 AND status != 'Encerrado'`,
          [
            nowMs,
            winner ? winner.participantId : null,
            winner ? winner.displayName : null,
            winner ? winner.avatar : null,
            winner ? winner.dailyPoints : 0,
            winner ? winner.lastMissionCompletedAtMs : null,
            JSON.stringify(finalRanking),
            day.eventDate,
          ]
        );
        return (upd.rowCount || 0) > 0;
      });

      if (closed) {
        closedDates.push(day.eventDate);
      }
    }

    return { closedDates };
  }

  async function getDailyRankingsImpl(options?: {
    currentUserId?: string;
    nowMs?: number;
  }): Promise<DailyRankingDaySummary[]> {
    const nowMs = options?.nowMs ?? Date.now();
    const currentUserId = options?.currentUserId;

    await ensureDailyRankingsClosedUpToImpl(nowMs);

    return runRead(async (client) => {
      const closureRes = await client.query<{
        event_date: string;
        day_label: string;
        status: 'Aberto' | 'Encerrado';
        scheduled_close_at_ms: number | string;
        closed_at_ms: number | string | null;
        winner_participant_id: string | null;
        winner_display_name: string | null;
        winner_avatar: string | null;
        winner_daily_points: number | string;
        winner_last_mission_completed_at_ms: number | string | null;
        snapshot_json: unknown;
      }>('SELECT * FROM daily_ranking_closures ORDER BY event_date ASC');

      const closureByDate = new Map(closureRes.rows.map((r) => [r.event_date, r]));
      const summaries: DailyRankingDaySummary[] = [];

      for (const day of DAILY_AWARD_DAYS) {
        const row = closureByDate.get(day.eventDate);
        const isClosed = row?.status === 'Encerrado';

        if (isClosed && row) {
          const parsedSnapshot = parseJsonField<DailyRankingEntry[]>(row.snapshot_json, []).map(
            (entry) => ({
              ...entry,
              isCurrentUser: currentUserId ? entry.participantId === currentUserId : false,
            })
          );

          summaries.push({
            eventDate: day.eventDate,
            dayLabel: day.dayLabel,
            status: 'Encerrado',
            scheduledCloseAtMs: day.scheduledCloseAtMs,
            scheduledCloseLabel: day.scheduledCloseLabel,
            closedAtMs:
              row.closed_at_ms !== null && row.closed_at_ms !== undefined
                ? toSafeNumber(row.closed_at_ms, 0)
                : null,
            winner: row.winner_participant_id
              ? {
                  participantId: row.winner_participant_id,
                  displayName: row.winner_display_name || 'Participante',
                  avatar: row.winner_avatar || 'PS',
                  dailyPoints: toSafeNumber(row.winner_daily_points, 0),
                  lastMissionCompletedAtMs:
                    row.winner_last_mission_completed_at_ms !== null &&
                    row.winner_last_mission_completed_at_ms !== undefined
                      ? toSafeNumber(row.winner_last_mission_completed_at_ms, 0)
                      : null,
                }
              : null,
            ranking: parsedSnapshot,
          });
          continue;
        }

        const liveRanking = await computeLiveDailyRankingPg(client, day, currentUserId);
        summaries.push({
          eventDate: day.eventDate,
          dayLabel: day.dayLabel,
          status: 'Aberto',
          scheduledCloseAtMs: day.scheduledCloseAtMs,
          scheduledCloseLabel: day.scheduledCloseLabel,
          closedAtMs: null,
          winner: null,
          ranking: liveRanking,
        });
      }

      return summaries;
    });
  }

  return {
    driver: 'postgres',

    async getPublicRanking(currentUserId?: string): Promise<PublicRankingEntry[]> {
      return runRead((client) => getPublicRankingPg(client, currentUserId));
    },

    async listTransactions(): Promise<PointsTransaction[]> {
      return runRead((client) => listTransactionsPg(client));
    },

    async getParticipantReservation(
      participantId: string
    ): Promise<RankingHomologationResult<ParticipantPointsReservationSummary>> {
      const exists = await runRead(async (client) => {
        const res = await client.query<{ id: string }>(
          'SELECT id FROM participants WHERE id = $1 LIMIT 1',
          [participantId]
        );
        return Boolean(res.rows[0]);
      });

      if (!exists) {
        return { ok: false, httpStatus: 404, error: 'Participante não encontrado.' };
      }

      await missionEngineRepo.ensureParticipantFirstMissionUnlocked(participantId);
      const reservation = await missionEngineRepo.calculateParticipantReservedPoints(participantId);
      return { ok: true, httpStatus: 200, data: reservation };
    },

    async adjustParticipantPoints(
      input: AdjustParticipantPointsInput
    ): Promise<RankingHomologationResult<AdjustParticipantPointsData>> {
      const numericDelta = Math.trunc(Number(input.pointsDelta) || 0);
      if (numericDelta === 0) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Informe um delta de pontuação diferente de zero.',
        };
      }

      const nowMs = input.nowMs ?? Date.now();
      const nowStr = formatNowBr(nowMs);

      if (numericDelta > 0) {
        await missionEngineRepo.ensureParticipantFirstMissionUnlocked(input.participantId);
      }

      try {
        const data = await runTx<AdjustParticipantPointsData>(async (client) => {
          // Compartilha lock transacional exclusivo de `participants` com o motor de pontuação
          const partRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
            [input.participantId]
          );
          const targetRow = partRes.rows[0];
          if (!targetRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: 'Participante não encontrado.',
            });
          }

          const currentPoints = toSafeNumber(targetRow.points, 0);

          if (numericDelta > 0) {
            const reservation = await calculateReservedPointsInClient(
              client,
              input.participantId,
              currentPoints
            );

            if (currentPoints >= MAX_PARTICIPANT_POINTS) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 400,
                code: 'MAX_POINTS_LIMIT_REACHED',
                error: `Limite global atingido: o participante já possui ${MAX_PARTICIPANT_POINTS} pontos (pontuação máxima permitida).`,
                extra: {
                  currentPoints,
                  maxPoints: MAX_PARTICIPANT_POINTS,
                  reservation,
                },
              });
            }

            if (numericDelta > reservation.freeMargin) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 400,
                code: 'POINTS_RESERVED_FOR_MISSIONS',
                error: `Ajuste administrativo positivo bloqueado: existem ${reservation.totalReservedPoints} pontos reservados para as missões e bônus de velocidade planejados. Saldo livre disponível para ajustes: ${reservation.freeMargin} ponto(s) (máximo permitido: +${reservation.freeMargin}).`,
                extra: {
                  currentPoints,
                  totalReservedPoints: reservation.totalReservedPoints,
                  freeMargin: reservation.freeMargin,
                  requestedDelta: numericDelta,
                  maxPoints: MAX_PARTICIPANT_POINTS,
                  reservation,
                },
              });
            }
          }

          if (numericDelta < 0 && currentPoints <= 0) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 400,
              code: 'MIN_POINTS_LIMIT_REACHED',
              error:
                'O participante já possui 0 pontos. Ajustes negativos não podem reduzir o saldo abaixo de zero.',
            });
          }

          const clampedNewPoints = Math.min(
            MAX_PARTICIPANT_POINTS,
            Math.max(0, currentPoints + numericDelta)
          );
          const effectiveDelta = clampedNewPoints - currentPoints;

          await client.query('UPDATE participants SET points = $1 WHERE id = $2', [
            clampedNewPoints,
            input.participantId,
          ]);

          const txId = `tx-adj-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
          await client.query(
            `INSERT INTO points_transactions (
               id, event_id, participant_id, participant_name, source_type, source_title,
               points_delta, previous_balance, new_balance, created_at, created_at_ms
             ) VALUES ($1, 'default', $2, $3, 'Ajuste Administrativo', $4, $5, $6, $7, $8, $9)`,
            [
              txId,
              input.participantId,
              String(targetRow.name),
              input.reason || 'Ajuste manual de auditoria',
              effectiveDelta,
              currentPoints,
              clampedNewPoints,
              nowStr,
              nowMs,
            ]
          );

          // Revalidação de homologações na MESMA transação e MESMO PoolClient
          await revalidateActiveHomologationsPg(
            client,
            'Ajuste administrativo manual de pontuação',
            nowMs
          );

          const publicRanking = await getPublicRankingPg(client);
          const transactions = await listTransactionsPg(client);
          const reservation = await calculateReservedPointsInClient(
            client,
            input.participantId,
            clampedNewPoints
          );

          return { publicRanking, transactions, reservation };
        });

        return { ok: true, httpStatus: 200, data };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },

    ensureDailyRankingsClosedUpTo: ensureDailyRankingsClosedUpToImpl,
    getDailyRankings: getDailyRankingsImpl,

    async disqualifyParticipant(
      input: DisqualifyParticipantInput
    ): Promise<RankingHomologationResult<DisqualifyParticipantData>> {
      const normalizedReason =
        typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
      if (normalizedReason.length < 5) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'DISQUALIFICATION_REASON_REQUIRED',
          error:
            'Informe uma justificativa administrativa obrigatória (mínimo de 5 caracteres) para desclassificação.',
        };
      }

      if (input.confirmed !== true) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'DISQUALIFICATION_CONFIRMATION_REQUIRED',
          error: 'A desclassificação exige confirmação administrativa explícita.',
        };
      }

      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();

      try {
        const resultData = await runTx<{
          participant: Participant;
          publicRanking: PublicRankingEntry[];
        }>(async (client) => {
          const partRes = await client.query<Record<string, unknown>>(
            "SELECT * FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' FOR UPDATE",
            [input.participantId]
          );
          const targetRow = partRes.rows[0];
          if (!targetRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: 'Participante não encontrado.',
            });
          }

          if (String(targetRow.status) === 'Desclassificado') {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 409,
              code: 'ALREADY_DISQUALIFIED',
              error: 'Este participante já está desclassificado.',
            });
          }

          const updRes = await client.query<Record<string, unknown>>(
            `UPDATE participants
             SET status = 'Desclassificado',
                 disqualified_at = $1,
                 disqualified_by = $2,
                 disqualification_reason = $3
             WHERE id = $4 AND UPPER(role) = 'PARTICIPANT'
             RETURNING *`,
            [nowIso, input.adminActor, normalizedReason, input.participantId]
          );

          // Revalidação de homologações na MESMA transação e MESMO PoolClient
          await revalidateActiveHomologationsPg(
            client,
            `Desclassificação administrativa de ${String(targetRow.name)}`,
            nowMs
          );

          const publicRanking = await getPublicRankingPg(client);
          return {
            participant: mapPgParticipantRow(updRes.rows[0]),
            publicRanking,
          };
        });

        const dailyRankings = await getDailyRankingsImpl({ nowMs });

        return {
          ok: true,
          httpStatus: 200,
          data: {
            ok: true,
            participant: resultData.participant,
            publicRanking: resultData.publicRanking,
            dailyRankings,
          },
        };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },

    async listHomologationsWithSnapshots(): Promise<HomologationsListPayload> {
      return runRead(async (client) => {
        const res = await client.query<Record<string, unknown>>(
          'SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC'
        );
        const homologations = res.rows.map(mapPgHomologationRow);

        const generalSnapshot = await computeHomologationSnapshotPg(client, 'GERAL', null);
        const dailySnapshots: Array<HomologationSnapshot & { eventDate: string; dayLabel: string }> =
          [];
        for (const day of DAILY_AWARD_DAYS) {
          const snap = await computeHomologationSnapshotPg(client, 'DIARIO', day.eventDate);
          dailySnapshots.push({
            ...snap,
            eventDate: day.eventDate,
            dayLabel: day.dayLabel,
          });
        }

        return {
          homologations,
          snapshots: {
            general: generalSnapshot,
            daily: dailySnapshots,
          },
        };
      });
    },

    async createHomologation(
      input: CreateHomologationInput
    ): Promise<RankingHomologationResult<CreateHomologationData>> {
      if (input.scope !== 'GERAL' && input.scope !== 'DIARIO') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_HOMOLOGATION_SCOPE',
          error: 'Escopo inválido. Utilize "GERAL" ou "DIARIO".',
        };
      }

      const normalizedEventDate =
        input.scope === 'DIARIO' && typeof input.eventDate === 'string'
          ? input.eventDate.trim()
          : null;
      if (
        input.scope === 'DIARIO' &&
        !DAILY_AWARD_DAYS.some((d) => d.eventDate === normalizedEventDate)
      ) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_EVENT_DATE',
          error: 'Data do ranking diário inválida ou não cadastrada no evento.',
        };
      }

      if (input.conferenceCompleted !== true) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'CONFERENCE_CONFIRMATION_REQUIRED',
          error:
            'É obrigatório confirmar que a conferência das evidências foi concluída antes de homologar.',
        };
      }

      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const newId = `hom-${input.scope.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const lockKey = `HOMOLOGATION:${input.scope}:${normalizedEventDate || 'ALL'}`;

      try {
        const data = await runTx<CreateHomologationData>(async (client) => {
          // Lock transacional exclusivo por (scope, event_date) impede 2 homologações ativas simultâneas
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);

          const snapshot = await computeHomologationSnapshotPg(
            client,
            input.scope as 'GERAL' | 'DIARIO',
            normalizedEventDate
          );

          if (!snapshot.leader) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 400,
              code: 'NO_ELIGIBLE_LEADER',
              error: 'Não há participante elegível em 1º lugar para homologação neste ranking.',
            });
          }

          if (input.participantId && input.participantId !== snapshot.leader.participantId) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 409,
              code: 'LEADER_CHANGED',
              error:
                'A classificação mudou durante a conferência: o participante informado não é mais o atual 1º colocado elegível. Atualize e confira o novo líder.',
              extra: { currentLeader: snapshot.leader },
            });
          }

          if (input.scope === 'GERAL') {
            await client.query(
              `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substituída por nova homologação administrativa'),
                   invalidated_at = COALESCE(invalidated_at, $1)
               WHERE scope = 'GERAL' AND status = 'Homologado'`,
              [nowIso]
            );
          } else {
            await client.query(
              `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substituída por nova homologação administrativa'),
                   invalidated_at = COALESCE(invalidated_at, $1)
               WHERE scope = 'DIARIO' AND event_date = $2 AND status = 'Homologado'`,
              [nowIso, normalizedEventDate]
            );
          }

          const insertedRes = await client.query<Record<string, unknown>>(
            `INSERT INTO winner_homologations (
               id, event_id, scope, event_date, participant_id, participant_name, points, ranking_position,
               evidence_summary_json, data_fingerprint, homologated_by, homologated_at, homologated_at_ms, status
             ) VALUES (
               $1, 'default', $2, $3, $4, $5, $6, $7,
               $8::jsonb, $9, $10, $11, $12, 'Homologado'
             ) RETURNING *`,
            [
              newId,
              input.scope,
              normalizedEventDate,
              snapshot.leader.participantId,
              snapshot.leader.participantName,
              snapshot.leader.points,
              snapshot.leader.position,
              JSON.stringify(snapshot.evidenceSummary),
              snapshot.dataFingerprint,
              input.adminActor,
              nowIso,
              nowMs,
            ]
          );

          const allRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC'
          );

          return {
            ok: true,
            homologation: mapPgHomologationRow(insertedRes.rows[0]),
            homologations: allRes.rows.map(mapPgHomologationRow),
          };
        });

        return { ok: true, httpStatus: 201, data };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },

    async revalidateActiveHomologations(triggerReason: string): Promise<number> {
      return runTx((client) => revalidateActiveHomologationsPg(client, triggerReason));
    },

    async getAdminMetrics(nowMs: number = Date.now()): Promise<AdminDashboardMetrics> {
      return runRead(async (client) => {
        const partRes = await client.query<Record<string, unknown>>(
          "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT'"
        );
        const qrSumRes = await client.query<{ total: string }>(
          'SELECT COALESCE(SUM(scans_count), 0) AS total FROM qr_codes'
        );
        const stCountRes = await client.query<{ total: string }>(
          'SELECT COUNT(*) AS total FROM startups'
        );
        const missionsRes = await client.query<{
          id: string;
          title: string;
          startup_id: string;
          startup_name: string;
          track_id: string | null;
          category: string;
          points: number | string;
          active: boolean;
        }>('SELECT id, title, startup_id, startup_name, track_id, category, points, active FROM missions');
        const pmRes = await client.query<{
          participant_id: string;
          mission_id: string;
          status: string;
          started_at_ms: number | string | null;
          completed_at_ms: number | string | null;
          elapsed_seconds: number | string | null;
          speed_bonus_awarded: number | string;
          total_points_awarded: number | string;
          target_end_at_ms: number | string | null;
        }>(
          `SELECT pm.participant_id, pm.mission_id, pm.status, pm.started_at_ms, pm.completed_at_ms,
                  pm.elapsed_seconds, pm.speed_bonus_awarded, pm.total_points_awarded, pm.target_end_at_ms
           FROM participant_missions pm
           INNER JOIN participants p ON p.id = pm.participant_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const qrScanRes = await client.query<{
          participant_id: string;
          scanned_at: string;
          startup_id: string | null;
        }>(
          `SELECT qs.participant_id, qs.scanned_at, q.startup_id
           FROM qr_scans qs
           INNER JOIN participants p ON p.id = qs.participant_id
           LEFT JOIN qr_codes q ON q.id = qs.qr_code_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const compRes = await client.query<{
          participant_id: string;
          startup_id: string;
          submitted_at: string;
        }>(
          `SELECT mc.participant_id, mc.startup_id, mc.submitted_at
           FROM mission_completions mc
           INNER JOIN participants p ON p.id = mc.participant_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const txRes = await client.query<{
          id: string;
          participant_id: string;
          source_type: string;
          points_delta: number | string;
          created_at: string;
          event_key: string | null;
          mission_id: string | null;
        }>(
          `SELECT pt.id, pt.participant_id, pt.source_type, pt.points_delta, pt.created_at, pt.event_key, pt.mission_id
           FROM points_transactions pt
           INNER JOIN participants p ON p.id = pt.participant_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const activeStartupsRes = await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM startups WHERE active = TRUE ORDER BY id ASC'
        );

        const allParticipants = partRes.rows.map((r) => mapPgParticipantRow(r));
        const participantIdSet = new Set(allParticipants.map((p) => p.id));
        const totalParticipants = allParticipants.length;

        const completedMissions = allParticipants.reduce(
          (acc, p) => acc + Number(p.completedMissionsCount || 0),
          0
        );
        const totalPointsDistributed = allParticipants.reduce(
          (acc, p) => acc + Number(p.points || 0),
          0
        );
        const qrCodesScanned = toSafeNumber(qrSumRes.rows[0]?.total, 0);
        const registeredStartups = toSafeNumber(stCountRes.rows[0]?.total, 0);

        const legacyReversalKeys = new Set<string>();
        const simulationReversedTxIds = new Set<string>();
        for (const tx of txRes.rows) {
          if (!tx.event_key) continue;
          if (tx.event_key.startsWith('REVERSAL:')) {
            legacyReversalKeys.add(tx.event_key);
          } else if (tx.event_key.startsWith('REVERSAL_SIMULATION:')) {
            const parts = tx.event_key.split(':');
            if (parts.length >= 3) {
              simulationReversedTxIds.add(parts.slice(2).join(':'));
            }
          }
        }

        const isEffectivePositiveCredit = (tx: (typeof txRes.rows)[number]): boolean => {
          if (toSafeNumber(tx.points_delta, 0) <= 0) return false;
          if (tx.event_key?.startsWith('REVERSAL')) return false;
          if (simulationReversedTxIds.has(tx.id)) return false;
          if (tx.event_key && tx.event_key.startsWith('UNLOCK:')) {
            const suffix = tx.event_key.slice('UNLOCK:'.length);
            if (legacyReversalKeys.has(`REVERSAL:${suffix}`)) return false;
          }
          return true;
        };

        const isMissionExpired = (pm: (typeof pmRes.rows)[number]): boolean => {
          if (pm.status === 'Bloqueada') return false;
          if (pm.target_end_at_ms === null || pm.target_end_at_ms === undefined) return false;
          const targetEnd = toSafeNumber(pm.target_end_at_ms, 0);
          if (pm.completed_at_ms !== null && pm.completed_at_ms !== undefined) {
            return toSafeNumber(pm.completed_at_ms, 0) > targetEnd;
          }
          return pm.status !== 'Concluída' && nowMs > targetEnd;
        };

        const activeParticipantIds = new Set<string>();
        for (const p of allParticipants) {
          if (Number(p.points || 0) > 0 || Number(p.completedMissionsCount || 0) > 0) {
            activeParticipantIds.add(p.id);
          }
        }
        for (const pm of pmRes.rows) {
          if (pm.started_at_ms !== null || pm.status === 'Concluída') {
            activeParticipantIds.add(pm.participant_id);
          }
        }
        for (const scan of qrScanRes.rows) {
          if (participantIdSet.has(scan.participant_id)) {
            activeParticipantIds.add(scan.participant_id);
          }
        }
        for (const comp of compRes.rows) {
          if (participantIdSet.has(comp.participant_id)) {
            activeParticipantIds.add(comp.participant_id);
          }
        }

        const activeParticipants = activeParticipantIds.size;
        const inactiveParticipants = Math.max(0, totalParticipants - activeParticipants);
        const participationRate =
          totalParticipants > 0
            ? Number(((activeParticipants / totalParticipants) * 100).toFixed(1))
            : 0;

        let startedMissions = 0;
        let completedOfficialMissions = 0;
        let expiredMissions = 0;
        let elapsedSum = 0;
        let elapsedCount = 0;
        let totalSpeedBonusAwarded = 0;

        for (const pm of pmRes.rows) {
          if (pm.started_at_ms !== null) startedMissions += 1;
          if (pm.status === 'Concluída') {
            completedOfficialMissions += 1;
            const elapsed = toSafeNumber(pm.elapsed_seconds, 0);
            if (pm.elapsed_seconds !== null && elapsed > 0) {
              elapsedSum += elapsed;
              elapsedCount += 1;
            }
          }
          if (isMissionExpired(pm)) expiredMissions += 1;
          totalSpeedBonusAwarded += toSafeNumber(pm.speed_bonus_awarded, 0);
        }

        const missionCompletionRate =
          startedMissions > 0
            ? Number(((completedOfficialMissions / startedMissions) * 100).toFixed(1))
            : 0;
        const averageCompletionSeconds =
          elapsedCount > 0 ? Math.round(elapsedSum / elapsedCount) : null;

        const participationByStartup = activeStartupsRes.rows.map((st) => {
          const startupMissionIds = new Set(
            missionsRes.rows
              .filter((m) => m.startup_id === st.id && m.track_id !== 'bonus')
              .map((m) => m.id)
          );

          const startupParticipants = new Set<string>();
          for (const p of allParticipants) {
            if (p.visitedStartupsIds.includes(st.id)) {
              startupParticipants.add(p.id);
            }
          }

          let stStarted = 0;
          let stCompleted = 0;
          let stPending = 0;

          for (const pm of pmRes.rows) {
            if (!startupMissionIds.has(pm.mission_id)) continue;
            if (pm.started_at_ms !== null || pm.status === 'Concluída') {
              startupParticipants.add(pm.participant_id);
            }
            if (pm.started_at_ms !== null) stStarted += 1;
            if (pm.status === 'Concluída') stCompleted += 1;
            else if (pm.status === 'Em andamento' || pm.status === 'Aguardando validação') {
              stPending += 1;
            }
          }

          for (const scan of qrScanRes.rows) {
            if (scan.startup_id === st.id) startupParticipants.add(scan.participant_id);
          }
          for (const comp of compRes.rows) {
            if (comp.startup_id === st.id) startupParticipants.add(comp.participant_id);
          }

          let stPointsIssued = 0;
          for (const tx of txRes.rows) {
            if (!tx.mission_id || !startupMissionIds.has(tx.mission_id)) continue;
            if (isEffectivePositiveCredit(tx)) {
              stPointsIssued += toSafeNumber(tx.points_delta, 0);
            }
          }

          const stCompletionRate =
            stStarted > 0 ? Number(((stCompleted / stStarted) * 100).toFixed(1)) : 0;

          return {
            startupId: st.id,
            startupName: st.name,
            visits: startupParticipants.size,
            uniqueParticipants: startupParticipants.size,
            missionsStarted: stStarted,
            missionsCompleted: stCompleted,
            missionsPending: stPending,
            completionRate: stCompletionRate,
            pointsIssued: stPointsIssued,
          };
        });

        const dayBuckets = new Map<
          string,
          {
            date: string;
            day: string;
            scans: number;
            missionsStarted: number;
            missionsCompleted: number;
            missionsExpired: number;
            pointsAwarded: number;
            activeUserIds: Set<string>;
          }
        >();

        for (const d of DAILY_AWARD_DAYS) {
          dayBuckets.set(d.eventDate, {
            date: d.eventDate,
            day: d.shortLabel,
            scans: 0,
            missionsStarted: 0,
            missionsCompleted: 0,
            missionsExpired: 0,
            pointsAwarded: 0,
            activeUserIds: new Set<string>(),
          });
        }

        for (const pm of pmRes.rows) {
          if (pm.started_at_ms !== null) {
            const startDate = formatMsToBrasiliaDate(toSafeNumber(pm.started_at_ms, 0));
            const bucket = startDate ? dayBuckets.get(startDate) : undefined;
            if (bucket) {
              bucket.missionsStarted += 1;
              bucket.activeUserIds.add(pm.participant_id);
            }
          }
          if (pm.status === 'Concluída' && pm.completed_at_ms !== null) {
            const compDate = formatMsToBrasiliaDate(toSafeNumber(pm.completed_at_ms, 0));
            const bucket = compDate ? dayBuckets.get(compDate) : undefined;
            if (bucket) {
              bucket.missionsCompleted += 1;
              bucket.activeUserIds.add(pm.participant_id);
            }
          }
          if (isMissionExpired(pm) && pm.target_end_at_ms !== null) {
            const expDate = formatMsToBrasiliaDate(toSafeNumber(pm.target_end_at_ms, 0));
            const bucket = expDate ? dayBuckets.get(expDate) : undefined;
            if (bucket) {
              bucket.missionsExpired += 1;
            }
          }
        }

        for (const scan of qrScanRes.rows) {
          const scanDate = parseStoredDateToBrasiliaIso(scan.scanned_at);
          const bucket = scanDate ? dayBuckets.get(scanDate) : undefined;
          if (bucket) {
            bucket.scans += 1;
            bucket.activeUserIds.add(scan.participant_id);
          }
        }

        for (const comp of compRes.rows) {
          const subDate = parseStoredDateToBrasiliaIso(comp.submitted_at);
          const bucket = subDate ? dayBuckets.get(subDate) : undefined;
          if (bucket) {
            bucket.activeUserIds.add(comp.participant_id);
          }
        }

        for (const tx of txRes.rows) {
          if (!isEffectivePositiveCredit(tx)) continue;
          const txDate = parseStoredDateToBrasiliaIso(tx.created_at);
          const bucket = txDate ? dayBuckets.get(txDate) : undefined;
          if (bucket) {
            bucket.pointsAwarded += toSafeNumber(tx.points_delta, 0);
            bucket.activeUserIds.add(tx.participant_id);
          }
        }

        const engagementByDay = DAILY_AWARD_DAYS.map((d) => {
          const b = dayBuckets.get(d.eventDate)!;
          const completionRate =
            b.missionsStarted > 0
              ? Number(((b.missionsCompleted / b.missionsStarted) * 100).toFixed(1))
              : 0;
          return {
            date: b.date,
            day: b.day,
            scans: b.scans,
            missions: b.missionsCompleted,
            missionsStarted: b.missionsStarted,
            missionsCompleted: b.missionsCompleted,
            missionsExpired: b.missionsExpired,
            completionRate,
            pointsAwarded: b.pointsAwarded,
            activeUsers: b.activeUserIds.size,
          };
        });

        const missionStatsMap = new Map<string, { starts: number; completions: number }>();
        for (const pm of pmRes.rows) {
          const current = missionStatsMap.get(pm.mission_id) || { starts: 0, completions: 0 };
          if (pm.started_at_ms !== null) current.starts += 1;
          if (pm.status === 'Concluída') current.completions += 1;
          missionStatsMap.set(pm.mission_id, current);
        }

        const missionPerformance = missionsRes.rows
          .filter((m) => toBool(m.active, false))
          .map((m) => {
            const stats = missionStatsMap.get(m.id) || { starts: 0, completions: 0 };
            return {
              missionId: m.id,
              title: m.title,
              startupName: m.startup_name,
              category: m.category,
              points: toSafeNumber(m.points, 0),
              starts: stats.starts,
              completions: stats.completions,
            };
          })
          .sort(
            (a, b) =>
              b.completions - a.completions ||
              b.starts - a.starts ||
              a.title.localeCompare(b.title)
          );

        return {
          registeredParticipants: totalParticipants,
          activeParticipants,
          inactiveParticipants,
          startedMissions,
          completedMissions,
          expiredMissions,
          missionCompletionRate,
          averageCompletionSeconds,
          totalSpeedBonusAwarded,
          qrCodesScanned,
          registeredStartups,
          totalPointsDistributed,
          participationRate,
          engagementByDay,
          participationByStartup,
          missionPerformance,
        };
      });
    },
  };
}
