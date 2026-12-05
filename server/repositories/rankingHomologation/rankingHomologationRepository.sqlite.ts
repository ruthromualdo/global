import crypto from 'node:crypto';
import type {
  AdminDashboardMetrics,
  DailyRankingDaySummary,
  PointsTransaction,
  PublicRankingEntry,
  WinnerHomologation,
} from '../../../src/types';
import {
  calculateParticipantReservedPoints,
  computeLiveDailyRanking,
  DAILY_AWARD_DAYS,
  db,
  ensureDailyRankingsClosedUpTo,
  ensureParticipantFirstMissionUnlockedInDb,
  getAdminMetricsFromDb,
  getDailyRankingsFromDb,
  getPublicRankingFromDb,
  mapHomologationRow,
  mapParticipantRow,
  mapTransactionRow,
  MAX_PARTICIPANT_POINTS,
  recalculateRankingsInDb,
} from '../../db/database';
import { createSqliteMissionEngineRepository } from '../missionEngine/missionEngineRepository.sqlite';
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

function computeSqliteHomologationSnapshot(
  targetDb: typeof db,
  scope: 'GERAL' | 'DIARIO',
  eventDate: string | null
): HomologationSnapshot {
  if (scope === 'GERAL') {
    const ranking = (
      targetDb
        .prepare(
          `SELECT id, name, nickname, points, ranking_position, completed_missions_count
           FROM participants
           WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'
           ORDER BY points DESC, completed_missions_count DESC, id ASC`
        )
        .all() as Array<{
        id: string;
        name: string;
        nickname: string;
        points: number;
        ranking_position: number;
        completed_missions_count: number;
      }>
    ).map((row, idx) => ({
      participantId: row.id,
      participantName: row.name,
      points: Number(row.points || 0),
      position: idx + 1,
    }));

    const leader = ranking[0] || null;
    const leaderEvidences = leader
      ? (
          targetDb
            .prepare(
              `SELECT id, mission_id, status, points_awarded, reversed_points
               FROM mission_completions
               WHERE participant_id = ?
               ORDER BY id ASC`
            )
            .all(leader.participantId) as Array<{
            id: string;
            mission_id: string;
            status: string;
            points_awarded: number;
            reversed_points: number;
          }>
        )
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
        pointsAwarded: Number(e.points_awarded || 0),
        reversedPoints: Number(e.reversed_points || 0),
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

  const liveDayRanking = computeLiveDailyRanking(targetDb, dayConfig);
  const topEntry = liveDayRanking[0] || null;
  let leader: {
    participantId: string;
    participantName: string;
    points: number;
    position: number;
    lastMissionCompletedAtMs: number | null;
  } | null = null;

  if (topEntry) {
    const pRow = targetDb
      .prepare('SELECT name FROM participants WHERE id = ? LIMIT 1')
      .get(topEntry.participantId) as { name?: string } | undefined;
    leader = {
      participantId: topEntry.participantId,
      participantName: pRow?.name || topEntry.displayName,
      points: topEntry.dailyPoints,
      position: topEntry.position,
      lastMissionCompletedAtMs: topEntry.lastMissionCompletedAtMs,
    };
  }

  const dayMissionIds = leader
    ? (
        targetDb
          .prepare(
            `SELECT DISTINCT mission_id
             FROM points_transactions
             WHERE participant_id = ?
               AND mission_id IS NOT NULL
               AND created_at_ms IS NOT NULL
               AND created_at_ms >= ?
               AND created_at_ms < ?`
          )
          .all(leader.participantId, dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs) as Array<{
          mission_id: string;
        }>
      ).map((r) => r.mission_id)
    : [];

  const leaderDayEvidences =
    leader && dayMissionIds.length > 0
      ? (
          targetDb
            .prepare(
              `SELECT id, mission_id, status, points_awarded, reversed_points
               FROM mission_completions
               WHERE participant_id = ?
                 AND mission_id IN (${dayMissionIds.map(() => '?').join(',')})
               ORDER BY id ASC`
            )
            .all(leader.participantId, ...dayMissionIds) as Array<{
            id: string;
            mission_id: string;
            status: string;
            points_awarded: number;
            reversed_points: number;
          }>
        )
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
      pointsAwarded: Number(e.points_awarded || 0),
      reversedPoints: Number(e.reversed_points || 0),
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

function revalidateSqliteHomologations(targetDb: typeof db, triggerReason: string): number {
  const activeRows = targetDb
    .prepare("SELECT * FROM winner_homologations WHERE status = 'Homologado'")
    .all() as Record<string, unknown>[];

  if (activeRows.length === 0) return 0;

  let invalidatedCount = 0;
  const nowIso = new Date().toISOString();

  for (const row of activeRows) {
    const scope = String(row.scope) as 'GERAL' | 'DIARIO';
    const eventDate = row.event_date ? String(row.event_date) : null;
    const savedFingerprint = String(row.data_fingerprint || '');
    const currentSnapshot = computeSqliteHomologationSnapshot(targetDb, scope, eventDate);

    if (currentSnapshot.dataFingerprint !== savedFingerprint) {
      targetDb
        .prepare(
          `UPDATE winner_homologations
           SET status = 'Invalidado',
               invalidated_reason = ?,
               invalidated_at = ?
           WHERE id = ? AND status = 'Homologado'`
        )
        .run(triggerReason, nowIso, String(row.id));
      invalidatedCount += 1;
    }
  }

  return invalidatedCount;
}

export function createSqliteRankingHomologationRepository(
  targetDb: typeof db = db
): RankingHomologationRepository {
  const missionRepo = createSqliteMissionEngineRepository(targetDb);

  return {
    driver: 'sqlite',

    async getPublicRanking(currentUserId?: string): Promise<PublicRankingEntry[]> {
      return getPublicRankingFromDb(currentUserId);
    },

    async listTransactions(): Promise<PointsTransaction[]> {
      const rows = targetDb
        .prepare('SELECT * FROM points_transactions ORDER BY rowid DESC')
        .all() as Record<string, unknown>[];
      return rows.map(mapTransactionRow);
    },

    async getParticipantReservation(
      participantId: string
    ): Promise<RankingHomologationResult<ParticipantPointsReservationSummary>> {
      const targetRow = targetDb
        .prepare('SELECT id FROM participants WHERE id = ? LIMIT 1')
        .get(participantId);
      if (!targetRow) {
        return { ok: false, httpStatus: 404, error: 'Participante não encontrado.' };
      }
      ensureParticipantFirstMissionUnlockedInDb(participantId);
      return {
        ok: true,
        httpStatus: 200,
        data: calculateParticipantReservedPoints(participantId),
      };
    },

    async adjustParticipantPoints(
      input: AdjustParticipantPointsInput
    ): Promise<RankingHomologationResult<AdjustParticipantPointsData>> {
      const targetRow = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(input.participantId) as Record<string, unknown> | undefined;

      if (!targetRow) {
        return { ok: false, httpStatus: 404, error: 'Participante não encontrado.' };
      }

      const currentPoints = Number(targetRow.points || 0);
      const numericDelta = Math.trunc(Number(input.pointsDelta) || 0);

      if (numericDelta === 0) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Informe um delta de pontuação diferente de zero.',
        };
      }

      if (numericDelta > 0) {
        ensureParticipantFirstMissionUnlockedInDb(input.participantId);
        const reservation = calculateParticipantReservedPoints(input.participantId);

        if (currentPoints >= MAX_PARTICIPANT_POINTS) {
          return {
            ok: false,
            httpStatus: 400,
            code: 'MAX_POINTS_LIMIT_REACHED',
            error: `Limite global atingido: o participante já possui ${MAX_PARTICIPANT_POINTS} pontos (pontuação máxima permitida).`,
            extra: {
              currentPoints,
              maxPoints: MAX_PARTICIPANT_POINTS,
              reservation,
            },
          };
        }

        if (numericDelta > reservation.freeMargin) {
          return {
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
          };
        }
      }

      if (numericDelta < 0 && currentPoints <= 0) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MIN_POINTS_LIMIT_REACHED',
          error:
            'O participante já possui 0 pontos. Ajustes negativos não podem reduzir o saldo abaixo de zero.',
        };
      }

      await missionRepo.creditPoints({
        participantId: input.participantId,
        pointsDelta: numericDelta,
        sourceType: 'Ajuste Administrativo',
        sourceTitle: input.reason || 'Ajuste manual de auditoria',
        nowMs: input.nowMs,
      });

      revalidateSqliteHomologations(targetDb, 'Ajuste administrativo manual de pontuação');

      const transactions = (
        targetDb
          .prepare('SELECT * FROM points_transactions ORDER BY rowid DESC')
          .all() as Record<string, unknown>[]
      ).map(mapTransactionRow);

      return {
        ok: true,
        httpStatus: 200,
        data: {
          publicRanking: getPublicRankingFromDb(),
          transactions,
          reservation: calculateParticipantReservedPoints(input.participantId),
        },
      };
    },

    async ensureDailyRankingsClosedUpTo(nowMs?: number): Promise<{ closedDates: string[] }> {
      return ensureDailyRankingsClosedUpTo(targetDb, nowMs);
    },

    async getDailyRankings(options?: {
      currentUserId?: string;
      nowMs?: number;
    }): Promise<DailyRankingDaySummary[]> {
      return getDailyRankingsFromDb(targetDb, options);
    },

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

      const targetRow = targetDb
        .prepare("SELECT * FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1")
        .get(input.participantId) as Record<string, unknown> | undefined;

      if (!targetRow) {
        return { ok: false, httpStatus: 404, error: 'Participante não encontrado.' };
      }

      if (String(targetRow.status) === 'Desclassificado') {
        return {
          ok: false,
          httpStatus: 409,
          code: 'ALREADY_DISQUALIFIED',
          error: 'Este participante já está desclassificado.',
        };
      }

      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();

      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        targetDb
          .prepare(
            `UPDATE participants
             SET status = 'Desclassificado',
                 disqualified_at = ?,
                 disqualified_by = ?,
                 disqualification_reason = ?
             WHERE id = ? AND UPPER(role) = 'PARTICIPANT'`
          )
          .run(nowIso, input.adminActor, normalizedReason, input.participantId);
        targetDb.exec('COMMIT;');
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // já revertida
        }
        throw err;
      }

      if (targetDb === db) {
        recalculateRankingsInDb();
      }
      revalidateSqliteHomologations(
        targetDb,
        `Desclassificação administrativa de ${String(targetRow.name)}`
      );

      const updatedRow = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(input.participantId) as Record<string, unknown>;

      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          participant: mapParticipantRow(updatedRow),
          publicRanking: getPublicRankingFromDb(),
          dailyRankings: getDailyRankingsFromDb(targetDb),
        },
      };
    },

    async listHomologationsWithSnapshots(): Promise<HomologationsListPayload> {
      const rows = (
        targetDb
          .prepare('SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC')
          .all() as Record<string, unknown>[]
      ).map(mapHomologationRow) as WinnerHomologation[];

      const generalSnapshot = computeSqliteHomologationSnapshot(targetDb, 'GERAL', null);
      const dailySnapshots = DAILY_AWARD_DAYS.map((day) => ({
        ...computeSqliteHomologationSnapshot(targetDb, 'DIARIO', day.eventDate),
        eventDate: day.eventDate,
        dayLabel: day.dayLabel,
      }));

      return {
        homologations: rows,
        snapshots: {
          general: generalSnapshot,
          daily: dailySnapshots,
        },
      };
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

      if (targetDb === db) {
        recalculateRankingsInDb();
      }
      const snapshot = computeSqliteHomologationSnapshot(
        targetDb,
        input.scope,
        normalizedEventDate
      );

      if (!snapshot.leader) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'NO_ELIGIBLE_LEADER',
          error: 'Não há participante elegível em 1º lugar para homologação neste ranking.',
        };
      }

      if (input.participantId && input.participantId !== snapshot.leader.participantId) {
        return {
          ok: false,
          httpStatus: 409,
          code: 'LEADER_CHANGED',
          error:
            'A classificação mudou durante a conferência: o participante informado não é mais o atual 1º colocado elegível. Atualize e confira o novo líder.',
          extra: { currentLeader: snapshot.leader },
        };
      }

      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const newId = `hom-${input.scope.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;

      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        if (input.scope === 'GERAL') {
          targetDb
            .prepare(
              `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substituída por nova homologação administrativa'),
                   invalidated_at = COALESCE(invalidated_at, ?)
               WHERE scope = 'GERAL' AND status = 'Homologado'`
            )
            .run(nowIso);
        } else {
          targetDb
            .prepare(
              `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substituída por nova homologação administrativa'),
                   invalidated_at = COALESCE(invalidated_at, ?)
               WHERE scope = 'DIARIO' AND event_date = ? AND status = 'Homologado'`
            )
            .run(nowIso, normalizedEventDate);
        }

        targetDb
          .prepare(
            `INSERT INTO winner_homologations (
               id, scope, event_date, participant_id, participant_name, points, ranking_position,
               evidence_summary_json, data_fingerprint, homologated_by, homologated_at, homologated_at_ms, status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Homologado')`
          )
          .run(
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
            nowMs
          );

        targetDb.exec('COMMIT;');
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // já revertida
        }
        throw err;
      }

      const createdRow = targetDb
        .prepare('SELECT * FROM winner_homologations WHERE id = ? LIMIT 1')
        .get(newId) as Record<string, unknown>;
      const allRows = (
        targetDb
          .prepare('SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC')
          .all() as Record<string, unknown>[]
      ).map(mapHomologationRow) as WinnerHomologation[];

      return {
        ok: true,
        httpStatus: 201,
        data: {
          ok: true,
          homologation: mapHomologationRow(createdRow) as WinnerHomologation,
          homologations: allRows,
        },
      };
    },

    async revalidateActiveHomologations(triggerReason: string): Promise<number> {
      return revalidateSqliteHomologations(targetDb, triggerReason);
    },

    async getAdminMetrics(nowMs?: number): Promise<AdminDashboardMetrics> {
      return getAdminMetricsFromDb(targetDb, nowMs);
    },
  };
}
