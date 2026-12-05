import type { DatabaseSync } from 'node:sqlite';
import type { Mission } from '../../../src/types';
import {
  isEffectiveMissionTimerEnabled,
  resolveEventTimersEnabled,
} from '../../domain/eventTimerConfig';
import {
  compactCircuitSequencesInDb,
  hasActiveInProgressTimerForDefaultMissionsInDb,
  hasActiveInProgressTimerForMissionInDb,
  hasOfficialCircuitStartedInDb,
  recalculateCircuitMissionPointsInDb,
} from '../../db/circuitScoring';
import {
  db,
  findActiveTransactionByEventKeys,
  mapMissionRow,
  mapParticipantRow,
  resolveNextIdempotentEventKey,
} from '../../db/database';
import {
  type AdminTimersPayload,
  checkMissionBeforeAvailableFrom,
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

/**
 * Implementação SQLite pura da Etapa 3.4A:
 * CRUD administrativo de missões (POST/PUT/DELETE) e timers administrativos (GET/PUT).
 * Preserva integralmente o comportamento atual do SQLite.
 */
export function createSqliteMissionEngineRepository(
  targetDb: DatabaseSync = db
): MissionEngineRepository {
  function listAllMissionsSync(): Mission[] {
    const rows = targetDb
      .prepare(
        'SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
      )
      .all() as Record<string, unknown>[];
    return rows.map(mapMissionRow);
  }

  function readAdminTimersSync(): AdminTimersPayload {
    const settingsRow = targetDb
      .prepare('SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1')
      .get() as { default_mission_timer_minutes?: number } | undefined;
    const defaultTimerMinutes = Number(
      settingsRow?.default_mission_timer_minutes || MISSION_TIMER_DEFAULT_MINUTES
    );

    const missionsRows = targetDb
      .prepare(
        'SELECT id, title, sequence_order, timer_minutes FROM missions WHERE active = 1 ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
      )
      .all() as {
      id: string;
      title: string;
      sequence_order: number | null;
      timer_minutes: number | null;
    }[];

    return {
      defaultTimerMinutes,
      minMinutes: MISSION_TIMER_MIN_MINUTES,
      maxMinutes: MISSION_TIMER_MAX_MINUTES,
      missions: missionsRows.map((m) => ({
        id: m.id,
        title: m.title,
        sequenceOrder: m.sequence_order,
        timerMinutes: m.timer_minutes !== null ? Number(m.timer_minutes) : null,
        effectiveTimerMinutes:
          m.timer_minutes !== null ? Number(m.timer_minutes) : defaultTimerMinutes,
        source: m.timer_minutes !== null ? ('individual' as const) : ('global' as const),
      })),
    };
  }

  return {
    driver: 'sqlite',

    async createMission(p: CreateMissionInput): Promise<MissionEngineResult<Mission>> {
      const isOfficial =
        p.missionType === 'official' ||
        (p.missionType !== 'extra' &&
          p.sequenceOrder !== null &&
          p.sequenceOrder !== undefined &&
          p.sequenceOrder !== '');

      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        let sequenceOrder: number | null = null;
        if (isOfficial) {
          if (hasOfficialCircuitStartedInDb(targetDb)) {
            targetDb.exec('ROLLBACK;');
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
            targetDb.exec('ROLLBACK;');
            return {
              ok: false,
              httpStatus: 400,
              error:
                'A ordem sequencial é obrigatória e deve ser um número inteiro positivo para missões do circuito oficial.',
              code: 'INVALID_SEQUENCE_ORDER',
            };
          }

          const trackKeyForInsert = p.trackId ? String(p.trackId).trim() : null;
          const existingSeq = targetDb
            .prepare(
              "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? LIMIT 1"
            )
            .get(trackKeyForInsert || 'default', parsedSeq) as
            | { id: string; title: string }
            | undefined;

          if (existingSeq) {
            targetDb.exec('ROLLBACK;');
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
        const allowSharedEvidence = Boolean(p.allowSharedEvidence) ? 1 : 0;
        const externalLink = p.externalLink ? String(p.externalLink).trim() : null;

        const points = isOfficial ? 0 : Number(p.points || 200);
        const unlockPoints = 0;
        const completionPoints = isOfficial ? 0 : points;
        const maxSpeedBonus = 0;

        const requiresEvidence = Boolean(p.requiresEvidence) ? 1 : 0;
        const rawEvidenceType = String(p.evidenceType || '').toLowerCase();
        const evidenceType: MissionEvidenceType | null = requiresEvidence
          ? VALID_MISSION_EVIDENCE_TYPES.includes(rawEvidenceType as MissionEvidenceType)
            ? (rawEvidenceType as MissionEvidenceType)
            : 'photo'
          : null;

        const newId = `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const timerEnabledVal = p.timerEnabled === false ? 0 : 1;
        const availableFromVal =
          p.availableFrom && String(p.availableFrom).trim()
            ? String(p.availableFrom).trim()
            : null;

        targetDb
          .prepare(`
            INSERT INTO missions (
              id, title, description, startup_id, startup_name, category,
              points, estimated_time, status, period, completion_criteria,
              active, qr_code_required, quiz_questions_json,
              sequence_order, track_id, relative_weight, timer_minutes,
              unlock_points, completion_points, max_speed_bonus,
              requires_evidence, evidence_type, max_video_seconds,
              allow_shared_evidence, external_link, available_from, timer_enabled
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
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
            p.active === false ? 0 : 1,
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
            timerEnabledVal
          );

        if (isOfficial && p.active !== false) {
          compactCircuitSequencesInDb(targetDb);
          recalculateCircuitMissionPointsInDb(targetDb);
        }

        targetDb.exec('COMMIT;');

        const created = targetDb
          .prepare('SELECT * FROM missions WHERE id = ?')
          .get(newId) as Record<string, unknown>;
        return { ok: true, httpStatus: 201, data: mapMissionRow(created) };
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }
    },

    async updateMission(
      id: string,
      u: UpdateMissionInput,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<Mission[]>> {
      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        const row = targetDb
          .prepare('SELECT * FROM missions WHERE id = ?')
          .get(id) as Record<string, unknown> | undefined;
        if (!row) {
          targetDb.exec('ROLLBACK;');
          return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
        }
        const current = mapMissionRow(row);
        const currentIsOfficial =
          current.sequenceOrder !== null && current.sequenceOrder !== undefined;
        const isStarted = hasOfficialCircuitStartedInDb(targetDb);

        if (isStarted) {
          if (currentIsOfficial) {
            if (
              u.missionType === 'extra' ||
              (u.sequenceOrder === null && u.missionType !== 'official')
            ) {
              targetDb.exec('ROLLBACK;');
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
              targetDb.exec('ROLLBACK;');
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. A ordem sequencial das missões oficiais está bloqueada.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            if (u.active !== undefined && Boolean(u.active) !== Boolean(current.active)) {
              targetDb.exec('ROLLBACK;');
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
                targetDb.exec('ROLLBACK;');
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo do cronômetro deve ser um número inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou vazio para herdar o padrão global).`,
                };
              }

              if (requestedTimerMinutes !== (current.timerMinutes ?? null)) {
                if (hasActiveInProgressTimerForMissionInDb(targetDb, id, nowMs)) {
                  targetDb.exec('ROLLBACK;');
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
              targetDb.exec('ROLLBACK;');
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
              targetDb.exec('ROLLBACK;');
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. A configuração de evidência das missões oficiais está bloqueada.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            if (u.points !== undefined && Number(u.points) !== current.points) {
              targetDb.exec('ROLLBACK;');
              return {
                ok: false,
                httpStatus: 409,
                error:
                  'O circuito oficial já foi iniciado por participantes. A pontuação das missões oficiais é gerenciada dinamicamente pelo sistema.',
                code: 'CIRCUIT_LOCKED',
              };
            }

            targetDb
              .prepare(`
                UPDATE missions
                SET title = ?, description = ?, timer_minutes = ?
                WHERE id = ?
              `)
              .run(
                u.title ?? current.title,
                u.description ?? current.description,
                nextOfficialTimerMinutes,
                id
              );

            targetDb.exec('COMMIT;');
            return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
          } else {
            const wantsOfficial =
              u.missionType === 'official' ||
              (u.sequenceOrder !== undefined &&
                u.sequenceOrder !== null &&
                u.sequenceOrder !== '');
            if (wantsOfficial) {
              targetDb.exec('ROLLBACK;');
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
                  ? 1
                  : 0
                : current.requiresEvidence
                ? 1
                : 0;
            const rawExtraEvType = String(u.evidenceType ?? current.evidenceType ?? '').toLowerCase();
            const nextExtraEvidenceType: MissionEvidenceType | null = nextExtraRequiresEvidence
              ? rawExtraEvType === 'photo' || rawExtraEvType === 'file' || rawExtraEvType === 'both'
                ? rawExtraEvType
                : 'photo'
              : null;

            targetDb
              .prepare(`
                UPDATE missions
                SET title = ?, description = ?, startup_id = ?, startup_name = ?,
                    category = ?, points = ?, estimated_time = ?, status = ?,
                    period = ?, completion_criteria = ?, active = ?,
                    sequence_order = NULL, timer_minutes = ?,
                    requires_evidence = ?, evidence_type = ?
                WHERE id = ?
              `)
              .run(
                u.title ?? current.title,
                u.description ?? current.description,
                u.startupId ?? current.startupId,
                u.startupName ?? current.startupName,
                u.category ?? current.category,
                Number(u.points ?? current.points),
                u.estimatedTime ?? current.estimatedTime,
                u.status ?? current.status,
                u.period ?? current.period,
                u.completionCriteria ?? current.completionCriteria,
                (u.active ?? current.active) ? 1 : 0,
                parsedTimerMinutes,
                nextExtraRequiresEvidence,
                nextExtraEvidenceType,
                id
              );

            targetDb.exec('COMMIT;');
            return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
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
            targetDb.exec('ROLLBACK;');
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
          const duplicate = targetDb
            .prepare(
              "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND id != ? LIMIT 1"
            )
            .get(nextTrackKey, parsedSeq, id) as { id: string; title: string } | undefined;
          if (duplicate) {
            targetDb.exec('ROLLBACK;');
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

        const willBeActive = (u.active ?? current.active) ? 1 : 0;
        if (willBeActive === 0 && newSequenceOrder !== null) {
          newSequenceOrder = null;
        }

        const nextRequiresEvidence =
          u.requiresEvidence !== undefined
            ? Boolean(u.requiresEvidence)
              ? 1
              : 0
            : current.requiresEvidence
            ? 1
            : 0;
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
            ? u.timerEnabled === false
              ? 0
              : 1
            : current.timerEnabled === false
            ? 0
            : 1;

        targetDb
          .prepare(`
            UPDATE missions
            SET title = ?, description = ?, startup_id = ?, startup_name = ?,
                category = ?, points = ?, estimated_time = ?, status = ?,
                period = ?, completion_criteria = ?, active = ?,
                sequence_order = ?, track_id = ?, relative_weight = ?, timer_minutes = ?,
                requires_evidence = ?, evidence_type = ?, max_video_seconds = ?, available_from = ?,
                timer_enabled = ?
            WHERE id = ?
          `)
          .run(
            u.title ?? current.title,
            u.description ?? current.description,
            u.startupId ?? current.startupId,
            u.startupName ?? current.startupName,
            u.category ?? current.category,
            Number(u.points ?? current.points),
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
            id
          );

        const hasOfficial = targetDb
          .prepare(
            'SELECT COUNT(*) as count FROM missions WHERE active = 1 AND sequence_order IS NOT NULL'
          )
          .get() as { count: number };
        if (hasOfficial.count > 0) {
          compactCircuitSequencesInDb(targetDb);
          recalculateCircuitMissionPointsInDb(targetDb);
        }

        targetDb.exec('COMMIT;');
        return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }
    },

    async deleteMission(id: string): Promise<MissionEngineResult<Mission[]>> {
      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        const row = targetDb
          .prepare('SELECT id, active, sequence_order FROM missions WHERE id = ?')
          .get(id) as { id: string; active: number; sequence_order: number | null } | undefined;

        if (!row) {
          targetDb.exec('ROLLBACK;');
          return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
        }

        const isOfficial = row.sequence_order !== null && row.sequence_order !== undefined;
        const isStarted = hasOfficialCircuitStartedInDb(targetDb);

        if (isStarted && isOfficial) {
          targetDb.exec('ROLLBACK;');
          return {
            ok: false,
            httpStatus: 409,
            error:
              'O circuito oficial já foi iniciado por participantes. A exclusão de missões oficiais está bloqueada.',
            code: 'CIRCUIT_LOCKED',
          };
        }

        targetDb.prepare('DELETE FROM missions WHERE id = ?').run(id);

        if (isOfficial) {
          compactCircuitSequencesInDb(targetDb);
          const hasOfficial = targetDb
            .prepare(
              'SELECT COUNT(*) as count FROM missions WHERE active = 1 AND sequence_order IS NOT NULL'
            )
            .get() as { count: number };
          if (hasOfficial.count > 0) {
            recalculateCircuitMissionPointsInDb(targetDb);
          }
        }

        targetDb.exec('COMMIT;');
        return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }
    },

    async getAdminTimers(): Promise<AdminTimersPayload> {
      return readAdminTimersSync();
    },

    async updateAdminTimers(
      body: UpdateAdminTimersInput,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<UpdateAdminTimersResponse>> {
      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        if (body.defaultTimerMinutes !== undefined) {
          const defMin = Math.trunc(Number(body.defaultTimerMinutes));
          if (
            isNaN(defMin) ||
            defMin < MISSION_TIMER_MIN_MINUTES ||
            defMin > MISSION_TIMER_MAX_MINUTES
          ) {
            targetDb.exec('ROLLBACK;');
            return {
              ok: false,
              httpStatus: 400,
              error: `O tempo padrão deve ser um número inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos.`,
            };
          }

          const settingsRowCurrent = targetDb
            .prepare(
              'SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1'
            )
            .get() as { default_mission_timer_minutes?: number } | undefined;
          const currentDef = Number(
            settingsRowCurrent?.default_mission_timer_minutes || MISSION_TIMER_DEFAULT_MINUTES
          );
          if (defMin !== currentDef && hasActiveInProgressTimerForDefaultMissionsInDb(targetDb, nowMs)) {
            targetDb.exec('ROLLBACK;');
            return {
              ok: false,
              httpStatus: 409,
              error:
                'Há participante(s) com cronômetro em andamento em missão oficial que utiliza o tempo padrão global. Aguarde a conclusão ou expiração antes de alterar o tempo padrão.',
              code: 'MISSION_TIMER_IN_PROGRESS',
            };
          }

          targetDb
            .prepare('UPDATE event_settings SET default_mission_timer_minutes = ? WHERE id = 1')
            .run(defMin);
        }

        if (body.missionTimers && typeof body.missionTimers === 'object') {
          const updateMissionTimer = targetDb.prepare(
            'UPDATE missions SET timer_minutes = ? WHERE id = ?'
          );
          for (const [mId, val] of Object.entries(body.missionTimers)) {
            const mMission = targetDb
              .prepare('SELECT id, title, sequence_order, timer_minutes FROM missions WHERE id = ?')
              .get(mId) as
              | {
                  id: string;
                  title: string;
                  sequence_order: number | null;
                  timer_minutes: number | null;
                }
              | undefined;
            if (!mMission) continue;

            const isOfficial =
              mMission.sequence_order !== null && mMission.sequence_order !== undefined;
            const currentVal = mMission.timer_minutes;
            const targetVal =
              val === null || val === undefined || String(val) === ''
                ? null
                : Math.trunc(Number(val));

            if (
              isOfficial &&
              targetVal !== currentVal &&
              hasActiveInProgressTimerForMissionInDb(targetDb, mId, nowMs)
            ) {
              targetDb.exec('ROLLBACK;');
              return {
                ok: false,
                httpStatus: 409,
                error: `Há participante(s) com o cronômetro da missão "${mMission.title}" em andamento neste momento. Aguarde a conclusão ou expiração antes de alterar este tempo.`,
                code: 'MISSION_TIMER_IN_PROGRESS',
              };
            }

            if (targetVal === null) {
              updateMissionTimer.run(null, mId);
            } else {
              if (
                isNaN(targetVal) ||
                targetVal < MISSION_TIMER_MIN_MINUTES ||
                targetVal > MISSION_TIMER_MAX_MINUTES
              ) {
                targetDb.exec('ROLLBACK;');
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo individual da missão ${mId} deve estar entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou nulo para herdar o padrão global).`,
                };
              }
              updateMissionTimer.run(targetVal, mId);
            }
          }
        }

        targetDb.exec('COMMIT;');
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }

      const payload = readAdminTimersSync();
      return {
        ok: true,
        httpStatus: 200,
        data: {
          success: true,
          message: 'Configurações de cronômetro atualizadas com sucesso!',
          ...payload,
        },
      };
    },

    // ========================================================================
    // ETAPA 3.4B — Progresso e Cronômetros (SQLite)
    // ========================================================================

    async ensureParticipantFirstMissionUnlocked(participantId: string): Promise<void> {
      ensureFirstMissionUnlockedSync(targetDb, participantId);
    },

    async getMissionConfiguredDurationSeconds(missionId: string): Promise<number> {
      return getMissionConfiguredDurationSecondsSync(targetDb, missionId);
    },

    async getParticipantMissions(
      participantId: string,
      nowMs: number = Date.now()
    ): Promise<ParticipantMissionView[]> {
      return getParticipantMissionsSync(targetDb, participantId, nowMs);
    },

    async startMissionForParticipant(
      participantId: string,
      missionId: string,
      nowMs: number = Date.now()
    ): Promise<StartMissionResult> {
      return startMissionSync(targetDb, participantId, missionId, nowMs);
    },

    async getMissionTimer(
      participantId: string,
      missionId: string,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<MissionTimerPayload>> {
      return getMissionTimerSync(targetDb, participantId, missionId, nowMs);
    },

    async updateParticipantMissionStatus(
      participantId: string,
      missionId: string,
      status: unknown,
      nowMs: number = Date.now()
    ): Promise<MissionEngineResult<ParticipantMissionView | null>> {
      const partRow = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(participantId) as Record<string, unknown> | undefined;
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

      ensureFirstMissionUnlockedSync(targetDb, participantId);

      if (status !== 'Em andamento') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'DIRECT_UNLOCK_FORBIDDEN',
          error:
            'Operação bloqueada: não é permitido desbloquear ou concluir missões diretamente. Siga a sequência obrigatória.',
        };
      }

      const startRes = startMissionSync(targetDb, participantId, missionId, nowMs);
      if (!startRes.ok) {
        return {
          ok: false,
          httpStatus: startRes.httpStatus,
          code: startRes.errorCode,
          error: startRes.error,
        };
      }

      const missions = getParticipantMissionsSync(targetDb, participantId, nowMs);
      return {
        ok: true,
        httpStatus: 200,
        data: missions.find((m) => m.id === missionId) || null,
      };
    },

    // ========================================================================
    // ETAPA 3.4C — Reserva, Crédito e Conclusão (SQLite)
    // ========================================================================

    async calculateParticipantReservedPoints(
      participantId: string
    ): Promise<ParticipantPointsReservationSummary> {
      return calculateReservedPointsSync(targetDb, participantId);
    },

    async creditPoints(input: CreditPointsInput): Promise<CreditPointsResult | null> {
      return creditPointsSync(targetDb, input);
    },

    async completeSequentialMission(
      input: CompleteSequentialMissionInput
    ): Promise<CompleteSequentialMissionResult> {
      return completeSequentialMissionSync(targetDb, input);
    },

    async completeExtraMission(
      input: CompleteExtraMissionInput
    ): Promise<CompleteExtraMissionResult> {
      return completeExtraMissionSync(targetDb, input);
    },
  };
}

// ============================================================================
// HELPERS INTERNOS SQLITE (3.4B + 3.4C) — SEMPRE OPERANDO EM `targetDb`
// ============================================================================

function recalculateRankingsSync(targetDb: DatabaseSync): void {
  const rows = targetDb
    .prepare(
      "SELECT id FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY points DESC, completed_missions_count DESC, registered_at ASC"
    )
    .all() as { id: string }[];
  const updateRank = targetDb.prepare('UPDATE participants SET ranking_position = ? WHERE id = ?');
  rows.forEach((r, idx) => {
    updateRank.run(idx + 1, r.id);
  });
}

function getMissionConfiguredDurationSecondsSync(
  targetDb: DatabaseSync,
  missionId: string
): number {
  const missionRow = targetDb
    .prepare('SELECT timer_minutes, timer_enabled FROM missions WHERE id = ? LIMIT 1')
    .get(missionId) as { timer_minutes: number | null; timer_enabled?: number | null } | undefined;

  if (
    missionRow &&
    missionRow.timer_enabled !== undefined &&
    missionRow.timer_enabled !== null &&
    Number(missionRow.timer_enabled) === 0
  ) {
    return 0;
  }

  if (missionRow && missionRow.timer_minutes !== null && missionRow.timer_minutes !== undefined) {
    const min = Math.max(
      MISSION_TIMER_MIN_MINUTES,
      Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(missionRow.timer_minutes)))
    );
    return min * 60;
  }

  const settingsRow = targetDb
    .prepare('SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1')
    .get() as { default_mission_timer_minutes: number | null } | undefined;

  const globalMin = settingsRow?.default_mission_timer_minutes
    ? Math.max(
        MISSION_TIMER_MIN_MINUTES,
        Math.min(
          MISSION_TIMER_MAX_MINUTES,
          Math.trunc(Number(settingsRow.default_mission_timer_minutes))
        )
      )
    : MISSION_TIMER_DEFAULT_MINUTES;

  return globalMin * 60;
}

function ensureFirstMissionUnlockedSync(targetDb: DatabaseSync, participantId: string): void {
  const savepointName = `sp_unlock_${Date.now()}_${Math.random().toString(36).replace(/[^a-zA-Z0-9_]/g, '')}`;
  targetDb.exec(`SAVEPOINT ${savepointName};`);
  try {
    const partRow = targetDb
      .prepare("SELECT id FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1")
      .get(participantId) as { id: string } | undefined;
    if (!partRow) {
      targetDb.exec(`RELEASE ${savepointName};`);
      return;
    }

    const seqMissions = targetDb
      .prepare(
        "SELECT id, sequence_order FROM missions WHERE sequence_order IS NOT NULL AND active = 1 ORDER BY COALESCE(track_id, 'default') ASC, sequence_order ASC"
      )
      .all() as { id: string; sequence_order: number }[];
    if (seqMissions.length === 0) {
      targetDb.exec(`RELEASE ${savepointName};`);
      return;
    }

    const nowMs = Date.now();
    for (const mRow of seqMissions) {
      const mId = String(mRow.id);
      const seqOrder = Number(mRow.sequence_order);
      if (seqOrder === 1) {
        targetDb
          .prepare(`
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES (?, ?, ?, 1, 'Disponível', ?, 0, 0, 0, 0)
            ON CONFLICT(participant_id, mission_id) DO UPDATE SET
              status = CASE
                WHEN participant_missions.status IN ('Concluída', 'Em andamento', 'Aguardando validação')
                  THEN participant_missions.status
                ELSE 'Disponível'
              END,
              unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, excluded.unlocked_at_ms)
          `)
          .run(`pm-${participantId}-${mId}`, participantId, mId, nowMs);
      } else {
        targetDb
          .prepare(`
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES (?, ?, ?, ?, 'Bloqueada', NULL, 0, 0, 0, 0)
            ON CONFLICT(participant_id, mission_id) DO NOTHING
          `)
          .run(`pm-${participantId}-${mId}`, participantId, mId, seqOrder);
      }
    }

    targetDb.exec(`RELEASE ${savepointName};`);
  } catch (err) {
    targetDb.exec(`ROLLBACK TO ${savepointName};`);
    throw err;
  }
}

function calculateReservedPointsSync(
  targetDb: DatabaseSync,
  participantId: string
): ParticipantPointsReservationSummary {
  const partRow = targetDb
    .prepare('SELECT id, points FROM participants WHERE id = ? LIMIT 1')
    .get(participantId) as { id: string; points: number } | undefined;

  const currentPoints = partRow ? Number(partRow.points || 0) : 0;

  const seqMissions = targetDb
    .prepare(`
      SELECT id, title, sequence_order, unlock_points, completion_points, max_speed_bonus
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = 1
      ORDER BY sequence_order ASC
    `)
    .all() as {
    id: string;
    title: string;
    sequence_order: number;
    unlock_points: number;
    completion_points: number;
    max_speed_bonus: number;
  }[];

  const pmRows = targetDb
    .prepare('SELECT * FROM participant_missions WHERE participant_id = ?')
    .all(participantId) as Record<string, unknown>[];
  const pmByMissionId = new Map<string, Record<string, unknown>>();
  for (const pm of pmRows) {
    pmByMissionId.set(String(pm.mission_id), pm);
  }

  let totalReservedPoints = 0;
  const missionBreakdown: ParticipantPointsReservationSummary['missionBreakdown'] = [];

  for (const m of seqMissions) {
    const pm = pmByMissionId.get(m.id);
    const seq = Number(m.sequence_order);

    const unlockTx = findActiveTransactionByEventKeys(
      participantId,
      [`UNLOCK:${participantId}:${m.id}`, `UNLOCK:${participantId}:${m.id}:POST_SIM_REV`],
      targetDb
    );
    const reversalTx = targetDb
      .prepare('SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1')
      .get(`REVERSAL:${participantId}:${m.id}`);
    const validatedUnlockTx = findActiveTransactionByEventKeys(
      participantId,
      [
        `UNLOCK_VALIDATED:${participantId}:${m.id}`,
        `UNLOCK_VALIDATED:${participantId}:${m.id}:POST_SIM_REV`,
      ],
      targetDb
    );
    const completeTx = findActiveTransactionByEventKeys(
      participantId,
      [`COMPLETE:${participantId}:${m.id}`, `COMPLETE:${participantId}:${m.id}:POST_SIM_REV`],
      targetDb
    );

    const hasEffectiveUnlockPoints =
      (Boolean(unlockTx) && !Boolean(reversalTx)) ||
      Boolean(validatedUnlockTx) ||
      (pm !== undefined && Number(pm.unlock_points_awarded || 0) > 0);

    const isCompleted =
      Boolean(completeTx) ||
      (pm !== undefined &&
        (String(pm.status) === 'Concluída' || Number(pm.completion_points_awarded || 0) > 0));

    const remainingUnlock = hasEffectiveUnlockPoints ? 0 : Number(m.unlock_points ?? 0);
    const remainingCompletion = isCompleted ? 0 : Number(m.completion_points ?? 0);
    const maxBonus = Number(m.max_speed_bonus ?? 0);
    const awardedBonus = pm ? Number(pm.speed_bonus_awarded || 0) : 0;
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

function creditPointsSync(
  targetDb: DatabaseSync,
  params: CreditPointsInput
): CreditPointsResult | null {
  const row = targetDb
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get(params.participantId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const participant = mapParticipantRow(row);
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
    const existingTx = targetDb
      .prepare('SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1')
      .get(params.eventKey) as { id: string } | undefined;
    if (existingTx) {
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

  targetDb
    .prepare(`
      UPDATE participants
      SET points = ?, completed_missions_count = ?, visited_startups_json = ?
      WHERE id = ?
    `)
    .run(newBalance, newMissionCount, JSON.stringify(visitedStartups), participant.id);

  const txId = `tx-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
  targetDb
    .prepare(`
      INSERT INTO points_transactions (
        id, participant_id, participant_name, source_type, source_title,
        points_delta, previous_balance, new_balance, created_at, created_at_ms,
        event_key, mission_id, source_completion_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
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
      params.sourceCompletionId || null
    );

  recalculateRankingsSync(targetDb);

  const updatedRow = targetDb
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get(participant.id) as Record<string, unknown>;
  return {
    participant: mapParticipantRow(updatedRow),
    effectiveDelta,
    alreadyProcessed: false,
  };
}

function isEventTimersEnabledSync(targetDb: DatabaseSync): boolean {
  const settingsRow = targetDb
    .prepare('SELECT * FROM event_settings WHERE id = 1 LIMIT 1')
    .get() as Record<string, unknown> | undefined;
  return resolveEventTimersEnabled({ eventSettingsRow: settingsRow });
}

function getParticipantMissionsSync(
  targetDb: DatabaseSync,
  participantId: string,
  nowMs: number
): ParticipantMissionView[] {
  const partRow = targetDb
    .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
    .get(participantId) as Record<string, unknown> | undefined;
  if (!partRow) return [];

  const participant = mapParticipantRow(partRow);
  if (participant.role === 'PARTICIPANT') {
    ensureFirstMissionUnlockedSync(targetDb, participant.id);
  }

  const baseMissionsRows = targetDb
    .prepare(
      'SELECT * FROM missions WHERE sequence_order IS NOT NULL AND active = 1 ORDER BY sequence_order ASC'
    )
    .all() as Record<string, unknown>[];

  const pmRows = targetDb
    .prepare('SELECT * FROM participant_missions WHERE participant_id = ? ORDER BY sequence_order ASC')
    .all(participant.id) as Record<string, unknown>[];
  const pmByMissionId = new Map<string, Record<string, unknown>>();
  for (const r of pmRows) {
    pmByMissionId.set(String(r.mission_id), r);
  }

  const completedTrackSeqs = new Set<string>();
  for (const mRow of baseMissionsRows) {
    const mId = String(mRow.id);
    const trackKey = String(mRow.track_id || 'default');
    const seq = Number(mRow.sequence_order);
    const pm = pmByMissionId.get(mId);
    const completeTx = findActiveTransactionByEventKeys(
      participant.id,
      [`COMPLETE:${participant.id}:${mId}`, `COMPLETE:${participant.id}:${mId}:POST_SIM_REV`],
      targetDb
    );

    if ((pm && String(pm.status) === 'Concluída') || completeTx) {
      completedTrackSeqs.add(`${trackKey}:${seq}`);
    }
  }

  const officialMapped: ParticipantMissionView[] = baseMissionsRows.map((mRow) => {
    const m = mapMissionRow(mRow);
    const trackKey = String(mRow.track_id || 'default');
    const seq = Number(mRow.sequence_order);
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
      isEventTimersEnabledSync(targetDb)
    );
    const durationSeconds = !isTimerEnabled
      ? 0
      : pm?.duration_seconds
      ? Number(pm.duration_seconds)
      : getMissionConfiguredDurationSecondsSync(targetDb, m.id);
    const startedAtMs = isTimerEnabled && pm?.started_at_ms ? Number(pm.started_at_ms) : null;
    const submittedAtMs = pm?.submitted_at_ms ? Number(pm.submitted_at_ms) : null;
    const targetEndAtMs = !isTimerEnabled
      ? null
      : pm?.target_end_at_ms
      ? Number(pm.target_end_at_ms)
      : startedAtMs
      ? startedAtMs + durationSeconds * 1000
      : null;
    const completedAtMs = pm?.completed_at_ms ? Number(pm.completed_at_ms) : null;
    const speedBonusAwarded = isTimerEnabled ? Number(pm?.speed_bonus_awarded || 0) : 0;

    const rawMaxBonus = Number(mRow.max_speed_bonus);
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
        elapsedSeconds = Number(pm?.elapsed_seconds || 0);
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

    return {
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
    };
  });

  const extraEvidenceRows = targetDb
    .prepare(
      'SELECT * FROM missions WHERE sequence_order IS NULL AND active = 1 AND requires_evidence = 1 ORDER BY rowid ASC'
    )
    .all() as Record<string, unknown>[];

  const extraMapped: ParticipantMissionView[] = extraEvidenceRows.map((mRow) => {
    const m = mapMissionRow(mRow);
    const pm = pmByMissionId.get(m.id);
    const subRow = targetDb
      .prepare(
        'SELECT status FROM mission_completions WHERE participant_id = ? AND mission_id = ? ORDER BY rowid DESC LIMIT 1'
      )
      .get(participant.id, m.id) as { status: string } | undefined;

    let computedStatus: Mission['status'] = 'Disponível';
    if ((pm && String(pm.status) === 'Concluída') || subRow?.status === 'Aprovada') {
      computedStatus = 'Concluída';
    } else if (subRow?.status === 'Pendente') {
      computedStatus = 'Aguardando validação';
    }

    return {
      ...m,
      status: computedStatus,
      serverTimeMs: nowMs,
    };
  });

  return [...officialMapped, ...extraMapped];
}

function startMissionSync(
  targetDb: DatabaseSync,
  participantId: string,
  missionId: string,
  nowMs: number
): StartMissionResult {
  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const partRow = targetDb
      .prepare('SELECT status FROM participants WHERE id = ? LIMIT 1')
      .get(participantId) as { status?: string } | undefined;
    if (partRow && String(partRow.status) === 'Desclassificado') {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 403,
        errorCode: 'PARTICIPANT_DISQUALIFIED',
        error:
          'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
      };
    }

    ensureFirstMissionUnlockedSync(targetDb, participantId);

    const missionRow = targetDb
      .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .get(missionId) as Record<string, unknown> | undefined;

    if (!missionRow || !missionRow.active || missionRow.sequence_order === null) {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 404,
        errorCode: 'MISSION_NOT_FOUND',
        error: 'Missão não encontrada ou inativa.',
      };
    }

    const seqOrder = Number(missionRow.sequence_order);
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';

    if (seqOrder > 1) {
      const prevMission = targetDb
        .prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        )
        .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          participantId,
          [
            `COMPLETE:${participantId}:${prevMission.id}`,
            `COMPLETE:${participantId}:${prevMission.id}:POST_SIM_REV`,
          ],
          targetDb
        );
        const prevPm = targetDb
          .prepare(
            'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(participantId, prevMission.id) as { status: string } | undefined;

        const isPrevCompleted =
          Boolean(prevCompleteTx) || (prevPm && String(prevPm.status) === 'Concluída');
        if (!isPrevCompleted) {
          targetDb.exec('ROLLBACK;');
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
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 403,
        errorCode: 'MISSION_NOT_AVAILABLE_YET',
        error: `Esta missão estará disponível somente a partir do horário autorizado (${availabilityCheck.availableFromIso}).`,
      };
    }

    const eventTimersEnabled = isEventTimersEnabledSync(targetDb);
    const isTimerEnabled = isEffectiveMissionTimerEnabled(
      missionRow.timer_enabled as boolean | number | null | undefined,
      eventTimersEnabled
    );
    if (!isTimerEnabled) {
      const currentPm = targetDb
        .prepare(
          'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
        )
        .get(participantId, missionId) as Record<string, unknown> | undefined;

      if (currentPm && String(currentPm.status) === 'Concluída') {
        targetDb.exec('ROLLBACK;');
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'ALREADY_COMPLETED',
          error: 'Esta missão já foi concluída anteriormente.',
        };
      }

      if (currentPm && String(currentPm.status) === 'Aguardando validação') {
        targetDb.exec('ROLLBACK;');
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'AWAITING_VALIDATION',
          error: 'Sua evidência já foi enviada e está aguardando análise administrativa.',
        };
      }

      if (!currentPm) {
        targetDb
          .prepare(`
            INSERT OR IGNORE INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              started_at_ms, speed_bonus_awarded
            ) VALUES (?, ?, ?, ?, 'Em andamento', NULL, 0)
          `)
          .run(`pm-${participantId}-${missionId}`, participantId, missionId, seqOrder);
      }

      targetDb
        .prepare(`
          UPDATE participant_missions
          SET status = 'Em andamento',
              started_at_ms = NULL
          WHERE participant_id = ?
            AND mission_id = ?
            AND status IN ('Disponível', 'Em andamento')
        `)
        .run(participantId, missionId);

      targetDb.exec('COMMIT;');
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

    const otherActivePm = targetDb
      .prepare(`
        SELECT pm.mission_id, pm.target_end_at_ms, m.title
        FROM participant_missions pm
        INNER JOIN missions m ON m.id = pm.mission_id
        WHERE pm.participant_id = ?
          AND pm.status = 'Em andamento'
          AND pm.started_at_ms IS NOT NULL
          AND pm.mission_id != ?
          AND m.active = 1
        LIMIT 1
      `)
      .get(participantId, missionId) as
      | { mission_id: string; target_end_at_ms: number | null; title: string }
      | undefined;

    if (otherActivePm) {
      const otherTargetEnd = otherActivePm.target_end_at_ms
        ? Number(otherActivePm.target_end_at_ms)
        : null;
      const otherIsStillRunning = otherTargetEnd === null || nowMs < otherTargetEnd;
      if (otherIsStillRunning) {
        targetDb.exec('ROLLBACK;');
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'ACTIVE_TIMER_CONFLICT',
          error: `Você já possui uma missão em andamento ("${otherActivePm.title}"). Envie a evidência dela antes de iniciar outra missão.`,
        };
      }
    }

    const currentPm = targetDb
      .prepare(
        'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(participantId, missionId) as Record<string, unknown> | undefined;

    if (currentPm && String(currentPm.status) === 'Concluída') {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 409,
        errorCode: 'ALREADY_COMPLETED',
        error: 'Esta missão já foi concluída anteriormente.',
      };
    }

    if (currentPm && String(currentPm.status) === 'Aguardando validação') {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 409,
        errorCode: 'AWAITING_VALIDATION',
        error: 'Sua evidência já foi enviada e está aguardando análise administrativa.',
      };
    }

    const durationSeconds = currentPm?.duration_seconds
      ? Number(currentPm.duration_seconds)
      : getMissionConfiguredDurationSecondsSync(targetDb, missionId);
    const targetEndAtMs = currentPm?.target_end_at_ms
      ? Number(currentPm.target_end_at_ms)
      : nowMs + durationSeconds * 1000;

    targetDb
      .prepare(`
        UPDATE participant_missions
        SET status = 'Em andamento',
            started_at_ms = COALESCE(started_at_ms, ?),
            duration_seconds = COALESCE(duration_seconds, ?),
            target_end_at_ms = COALESCE(target_end_at_ms, ?)
        WHERE participant_id = ? AND mission_id = ?
      `)
      .run(nowMs, durationSeconds, targetEndAtMs, participantId, missionId);

    const updatedPm = targetDb
      .prepare(
        'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(participantId, missionId) as Record<string, unknown>;

    const effectiveStartedAtMs = Number(updatedPm.started_at_ms || nowMs);
    const effectiveDurationSeconds = Number(updatedPm.duration_seconds || durationSeconds);
    const effectiveTargetEndAtMs = Number(updatedPm.target_end_at_ms || targetEndAtMs);
    const elapsedSeconds = Math.max(0, Math.round((nowMs - effectiveStartedAtMs) / 1000));
    const remainingSeconds = Math.max(0, Math.ceil((effectiveTargetEndAtMs - nowMs) / 1000));
    const isExpired = remainingSeconds <= 0;

    const rawBonus = missionRow.max_speed_bonus;
    if (
      rawBonus === null ||
      rawBonus === undefined ||
      !Number.isInteger(Number(rawBonus)) ||
      Number(rawBonus) < 0
    ) {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 500,
        errorCode: 'INVALID_CIRCUIT_SCORING',
        error: `Erro contábil: a missão oficial "${missionRow.title}" não possui max_speed_bonus dinâmico válido no banco.`,
      };
    }
    const missionMaxBonus = Number(rawBonus);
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

    targetDb.exec('COMMIT;');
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
  } catch (err) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // transação já revertida
    }
    throw err;
  }
}

function getMissionTimerSync(
  targetDb: DatabaseSync,
  participantId: string,
  missionId: string,
  nowMs: number
): MissionEngineResult<MissionTimerPayload> {
  const pm = targetDb
    .prepare(
      'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
    )
    .get(participantId, missionId) as Record<string, unknown> | undefined;

  const missionRow = targetDb
    .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
    .get(missionId) as Record<string, unknown> | undefined;

  if (!missionRow) {
    return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
  }

  const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;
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
    isEventTimersEnabledSync(targetDb)
  );
  const missionMaxBonus = !isTimerEnabled
    ? 0
    : isOfficial
    ? Number(rawMaxBonus)
    : Number.isInteger(Number(rawMaxBonus)) && Number(rawMaxBonus) >= 0
    ? Number(rawMaxBonus)
    : 0;

  const durationSeconds = !isTimerEnabled
    ? 0
    : pm?.duration_seconds
    ? Number(pm.duration_seconds)
    : getMissionConfiguredDurationSecondsSync(targetDb, missionId);

  if (!isTimerEnabled || !pm || !pm.started_at_ms) {
    return {
      ok: true,
      httpStatus: 200,
      data: {
        missionId,
        status: pm ? String(pm.status) : 'Disponível',
        startedAtMs: null,
        submittedAtMs: pm?.submitted_at_ms ? Number(pm.submitted_at_ms) : null,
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

  const startedAtMs = Number(pm.started_at_ms);
  const submittedAtMs = pm.submitted_at_ms ? Number(pm.submitted_at_ms) : null;
  const targetEndAtMs = pm.target_end_at_ms
    ? Number(pm.target_end_at_ms)
    : startedAtMs + durationSeconds * 1000;
  const pmStatus = String(pm.status);
  const isCompleted = pmStatus === 'Concluída';
  const isAwaitingValidation = pmStatus === 'Aguardando validação';

  let elapsedSeconds = 0;
  let remainingSeconds = durationSeconds;

  if (isCompleted && (submittedAtMs || pm.completed_at_ms)) {
    const refEndMs = submittedAtMs ?? Number(pm.completed_at_ms);
    elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1000));
    remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
  } else if (isAwaitingValidation && submittedAtMs) {
    // Alinhamento 3.4B: congela o tempo em submitted_at_ms (consistente com getParticipantMissionsFromDb e completeSequentialMission)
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
      speedBonusAwarded: Number(pm.speed_bonus_awarded || 0),
      isExpired,
    },
  };
}

function completeSequentialMissionSync(
  targetDb: DatabaseSync,
  params: CompleteSequentialMissionInput
): CompleteSequentialMissionResult {
  const nowMs = params.nowMs ?? Date.now();
  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const partRow = targetDb
      .prepare('SELECT status FROM participants WHERE id = ? LIMIT 1')
      .get(params.participantId) as { status?: string } | undefined;
    if (partRow && String(partRow.status) === 'Desclassificado') {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 403,
        status: 'PARTICIPANT_DISQUALIFIED',
        code: 'PARTICIPANT_DISQUALIFIED',
        message:
          'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
      };
    }

    ensureFirstMissionUnlockedSync(targetDb, params.participantId);

    const missionRow = targetDb
      .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .get(params.missionId) as Record<string, unknown> | undefined;

    if (!missionRow) {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 404,
        status: 'INVALID_MISSION',
        message: 'Missão não encontrada no banco SQLite.',
      };
    }

    const mission = mapMissionRow(missionRow);

    if (params.enforceNoEvidenceRequired) {
      const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
      if (availCheck.blocked) {
        targetDb.exec('ROLLBACK;');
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
        targetDb.exec('ROLLBACK;');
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
        ? Number(missionRow.sequence_order)
        : null;

    if (!mission.active || seqOrder === null) {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 400,
        status: 'INVALID_MISSION',
        message: `A missão "${mission.title}" não faz parte da trilha ativa no momento.`,
      };
    }

    const baseCompleteEventKey = `COMPLETE:${params.participantId}:${mission.id}`;
    const completeEventKey = resolveNextIdempotentEventKey(
      params.participantId,
      baseCompleteEventKey,
      `${baseCompleteEventKey}:POST_SIM_REV`,
      targetDb
    );
    const existingCompleteTx = findActiveTransactionByEventKeys(
      params.participantId,
      [baseCompleteEventKey, `${baseCompleteEventKey}:POST_SIM_REV`],
      targetDb
    );

    const pmRow = targetDb
      .prepare(
        'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(params.participantId, mission.id) as Record<string, unknown> | undefined;

    if (existingCompleteTx || (pmRow && String(pmRow.status) === 'Concluída')) {
      targetDb.exec('ROLLBACK;');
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
      const prevMissionRow = targetDb
        .prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        )
        .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

      if (prevMissionRow) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMissionRow.id}`,
            `COMPLETE:${params.participantId}:${prevMissionRow.id}:POST_SIM_REV`,
          ],
          targetDb
        );
        const prevPm = targetDb
          .prepare(
            'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(params.participantId, prevMissionRow.id) as { status: string } | undefined;

        const isPrevCompleted =
          Boolean(prevCompleteTx) || (prevPm && String(prevPm.status) === 'Concluída');
        if (!isPrevCompleted) {
          targetDb.exec('ROLLBACK;');
          return {
            ok: false,
            httpStatus: 403,
            status: 'MISSION_LOCKED',
            message: `Bloqueio sequencial: conclua primeiro a Missão 0${seqOrder - 1} ("${prevMissionRow.title}") antes de realizar a Missão 0${seqOrder}.`,
          };
        }
      }
    }

    if (params.qrCodeRow) {
      const existingScan = targetDb
        .prepare('SELECT id FROM qr_scans WHERE qr_code_id = ? AND participant_id = ? LIMIT 1')
        .get(params.qrCodeRow.id, params.participantId) as { id: string } | undefined;

      if (existingScan) {
        targetDb.exec('ROLLBACK;');
        return {
          ok: false,
          httpStatus: 409,
          status: 'ALREADY_USED',
          alreadyUsed: true,
          alreadyCompleted: true,
          message: `Código ${params.qrCodeRow.code} já utilizado! Você já concluiu a missão "${mission.title}".`,
        };
      }

      targetDb
        .prepare('UPDATE qr_codes SET scans_count = scans_count + 1 WHERE id = ?')
        .run(params.qrCodeRow.id);
      targetDb
        .prepare(
          'INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at) VALUES (?, ?, ?, ?)'
        )
        .run(
          `scan-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
          params.qrCodeRow.id,
          params.participantId,
          new Date(nowMs).toISOString()
        );
    }

    const completionSourceTitle = params.qrCodeRow
      ? `Conclusão (${params.qrCodeRow.code}): ${mission.title}`
      : `Conclusão: ${mission.title}`;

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
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 500,
        status: 'INVALID_CIRCUIT_SCORING',
        message: `Erro contábil: a missão oficial "${mission.title}" (ID: ${mission.id}) não possui valores dinâmicos válidos de pontuação no banco.`,
      };
    }

    const missionUnlockPoints = Number(rawUnlock);
    const missionCompletionPoints = Number(rawCompletion);
    const missionMaxSpeedBonus = Number(rawBonus);

    const missionTimerEnabled = isEffectiveMissionTimerEnabled(
      missionRow.timer_enabled as boolean | number | null | undefined,
      isEventTimersEnabledSync(targetDb)
    );
    const startedAtMs =
      missionTimerEnabled && pmRow?.started_at_ms ? Number(pmRow.started_at_ms) : null;
    const submittedAtMs = pmRow?.submitted_at_ms ? Number(pmRow.submitted_at_ms) : null;
    const durationSeconds = !missionTimerEnabled
      ? 0
      : pmRow?.duration_seconds
      ? Number(pmRow.duration_seconds)
      : getMissionConfiguredDurationSecondsSync(targetDb, mission.id);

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

    let awardedUnlockPoints = 0;
    let newlyCreditedUnlockPoints = 0;
    {
      const legacyUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK:${params.participantId}:${mission.id}`,
          `UNLOCK:${params.participantId}:${mission.id}:POST_SIM_REV`,
        ],
        targetDb
      );
      const reversalTx = targetDb
        .prepare('SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1')
        .get(`REVERSAL:${params.participantId}:${mission.id}`) as { id: string } | undefined;
      const validatedUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`,
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}:POST_SIM_REV`,
        ],
        targetDb
      );

      const hasEffectiveUnlock =
        (Boolean(legacyUnlockTx) && !Boolean(reversalTx)) || Boolean(validatedUnlockTx);

      if (!hasEffectiveUnlock) {
        const baseUnlockKey = Boolean(reversalTx)
          ? `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`
          : `UNLOCK:${params.participantId}:${mission.id}`;
        const unlockEventKey = resolveNextIdempotentEventKey(
          params.participantId,
          baseUnlockKey,
          `${baseUnlockKey}:POST_SIM_REV`,
          targetDb
        );
        const unlockCredit = creditPointsSync(targetDb, {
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
          ? Number(validatedUnlockTx.points_delta)
          : Number(legacyUnlockTx?.points_delta || missionUnlockPoints);
      }
    }

    const completionCredit = creditPointsSync(targetDb, {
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

    let awardedSpeedBonus = 0;
    if (speedBonus > 0) {
      const speedBonusEventKey = resolveNextIdempotentEventKey(
        params.participantId,
        `SPEED_BONUS:${params.participantId}:${mission.id}`,
        `SPEED_BONUS:${params.participantId}:${mission.id}:POST_SIM_REV`,
        targetDb
      );
      const bonusCredit = creditPointsSync(targetDb, {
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

    targetDb
      .prepare(`
        UPDATE participant_missions
        SET status = 'Concluída',
            completed_at_ms = ?,
            elapsed_seconds = ?,
            unlock_points_awarded = ?,
            completion_points_awarded = ?,
            speed_bonus_awarded = ?,
            total_points_awarded = ? + ? + ?
        WHERE participant_id = ? AND mission_id = ?
      `)
      .run(
        nowMs,
        elapsedSeconds,
        awardedUnlockPoints,
        awardedCompletionPoints,
        awardedSpeedBonus,
        awardedUnlockPoints,
        awardedCompletionPoints,
        awardedSpeedBonus,
        params.participantId,
        mission.id
      );

    let nextMissionUnlockedTitle: string | null = null;
    const nextMissionRow = targetDb
      .prepare(
        "SELECT * FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      )
      .get(missionTrackKey, seqOrder + 1) as Record<string, unknown> | undefined;

    if (nextMissionRow) {
      const nextMissionId = String(nextMissionRow.id);
      const nextMissionTitle = String(nextMissionRow.title);
      const rawNextUnlock = nextMissionRow.unlock_points;
      if (
        rawNextUnlock === null ||
        rawNextUnlock === undefined ||
        !Number.isInteger(Number(rawNextUnlock)) ||
        Number(rawNextUnlock) < 0
      ) {
        targetDb.exec('ROLLBACK;');
        return {
          ok: false,
          httpStatus: 500,
          status: 'INVALID_CIRCUIT_SCORING',
          message: `Erro contábil: a próxima missão oficial "${nextMissionTitle}" não possui pontuação dinâmica de desbloqueio válida.`,
        };
      }
      nextMissionUnlockedTitle = nextMissionTitle;
      targetDb
        .prepare(`
          INSERT INTO participant_missions (
            id, participant_id, mission_id, sequence_order, status,
            unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
            speed_bonus_awarded, total_points_awarded
          ) VALUES (?, ?, ?, ?, 'Disponível', ?, 0, 0, 0, 0)
          ON CONFLICT(participant_id, mission_id) DO UPDATE SET
            status = CASE WHEN participant_missions.status = 'Concluída' THEN 'Concluída' ELSE 'Disponível' END,
            unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, excluded.unlocked_at_ms)
        `)
        .run(`pm-${params.participantId}-${nextMissionId}`, params.participantId, nextMissionId, seqOrder + 1, nowMs);
    }

    targetDb.exec('COMMIT;');

    const updatedParticipant = targetDb
      .prepare('SELECT * FROM participants WHERE id = ?')
      .get(params.participantId) as Record<string, unknown>;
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
      participant: mapParticipantRow(updatedParticipant),
      message: `Missão "${mission.title}" concluída (+${awardedCompletionPoints} pts)${
        newlyCreditedUnlockPoints > 0 ? ` +${newlyCreditedUnlockPoints} pts de desbloqueio` : ''
      }.`,
    };
  } catch (err) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // transação já revertida
    }
    if (String((err as Error)?.message || '').includes('UNIQUE constraint failed')) {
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
}

function completeExtraMissionSync(
  targetDb: DatabaseSync,
  params: CompleteExtraMissionInput
): CompleteExtraMissionResult {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const missionRow = targetDb
      .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .get(params.missionId) as Record<string, unknown> | undefined;
    if (!missionRow) {
      targetDb.exec('ROLLBACK;');
      return { ok: false, httpStatus: 404, error: 'Missão extra não encontrada.' };
    }

    const participantRow = targetDb
      .prepare(
        'SELECT id, name, status, points, completed_missions_count, visited_startups_json FROM participants WHERE id = ? LIMIT 1'
      )
      .get(params.participantId) as
      | {
          id: string;
          name: string;
          status: string;
          points: number;
          completed_missions_count: number;
          visited_startups_json: string;
        }
      | undefined;

    if (!participantRow) {
      targetDb.exec('ROLLBACK;');
      return { ok: false, httpStatus: 404, error: 'Participante não encontrado para conclusão.' };
    }
    if (String(participantRow.status) === 'Desclassificado') {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 403,
        code: 'PARTICIPANT_DISQUALIFIED',
        error: 'Participante desclassificado não pode acumular pontos competitivos.',
      };
    }

    const baseEventKey = `COMPLETE:${params.participantId}:${params.missionId}`;
    const existingTx = findActiveTransactionByEventKeys(
      params.participantId,
      [baseEventKey, `${baseEventKey}:POST_SIM_REV`],
      targetDb
    );

    const prevPoints = Number(participantRow.points || 0);
    const requestedPts = Math.max(0, Math.trunc(Number(missionRow.points || 0)));
    const reservation = calculateReservedPointsSync(targetDb, params.participantId);
    const maxAllowedByReserve = Math.max(0, reservation.freeMargin);
    const pointsDelta = existingTx
      ? 0
      : Math.max(
          0,
          Math.min(requestedPts, maxAllowedByReserve, MAX_PARTICIPANT_POINTS_LIMIT - prevPoints)
        );
    const newPoints = prevPoints + pointsDelta;

    const existingPm = targetDb
      .prepare(
        'SELECT id FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(params.participantId, params.missionId) as { id: string } | undefined;

    if (existingPm) {
      targetDb
        .prepare(
          `UPDATE participant_missions
           SET status = 'Concluída', completed_at_ms = ?, completion_points_awarded = ?, total_points_awarded = ?
           WHERE id = ?`
        )
        .run(nowMs, pointsDelta, pointsDelta, existingPm.id);
    } else {
      targetDb
        .prepare(
          `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, unlocked_at_ms, completed_at_ms,
             completion_points_awarded, total_points_awarded
           ) VALUES (?, ?, ?, 0, 'Concluída', ?, ?, ?, ?)`
        )
        .run(
          `pm-${params.participantId}-${params.missionId}`,
          params.participantId,
          params.missionId,
          nowMs,
          nowMs,
          pointsDelta,
          pointsDelta
        );
    }

    if (pointsDelta > 0) {
      const eventKey = resolveNextIdempotentEventKey(
        params.participantId,
        baseEventKey,
        `${baseEventKey}:POST_SIM_REV`,
        targetDb
      );
      const visitedList = (() => {
        try {
          const parsed = JSON.parse(participantRow.visited_startups_json || '[]');
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })();
      const startupId = String(missionRow.startup_id || '');
      if (startupId && !visitedList.includes(startupId)) {
        visitedList.push(startupId);
      }

      targetDb
        .prepare(
          `UPDATE participants
           SET points = ?, completed_missions_count = completed_missions_count + 1, visited_startups_json = ?
           WHERE id = ?`
        )
        .run(newPoints, JSON.stringify(visitedList), params.participantId);

      targetDb
        .prepare(
          `INSERT INTO points_transactions (
             id, participant_id, participant_name, source_type, source_title,
             points_delta, previous_balance, new_balance, created_at, created_at_ms,
             event_key, mission_id, source_completion_id
           ) VALUES (?, ?, ?, 'Missão', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          `tx-${nowMs}-${Math.floor(Math.random() * 10000)}`,
          params.participantId,
          participantRow.name,
          `Missão Extra: ${String(missionRow.title || 'Missão Extra')}`,
          pointsDelta,
          prevPoints,
          newPoints,
          nowIso,
          nowMs,
          eventKey,
          params.missionId,
          params.sourceCompletionId || null
        );
      recalculateRankingsSync(targetDb);
    }

    targetDb.exec('COMMIT;');
    return { ok: true, httpStatus: 200, pointsAwarded: pointsDelta };
  } catch (err) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // transação já revertida
    }
    throw err;
  }
}
