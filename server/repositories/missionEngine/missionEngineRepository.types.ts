import type { Mission, Participant, QRCode } from '../../../src/types';

export const MISSION_TIMER_MIN_MINUTES = 1;
export const MISSION_TIMER_MAX_MINUTES = 30;
export const MISSION_TIMER_DEFAULT_MINUTES = 5;
export const MAX_PARTICIPANT_POINTS_LIMIT = 1000;

/**
 * Helper puro para verificar se uma missão com `available_from` ainda está antes do período autorizado.
 */
export function checkMissionBeforeAvailableFrom(
  availableFrom: unknown,
  nowMs: number = Date.now()
): { blocked: boolean; availableFromIso: string | null; availableFromMs: number | null } {
  if (availableFrom === null || availableFrom === undefined) {
    return { blocked: false, availableFromIso: null, availableFromMs: null };
  }
  const trimmed = String(availableFrom).trim();
  if (!trimmed) {
    return { blocked: false, availableFromIso: null, availableFromMs: null };
  }
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    return { blocked: false, availableFromIso: trimmed, availableFromMs: null };
  }
  return {
    blocked: nowMs < parsedMs,
    availableFromIso: trimmed,
    availableFromMs: parsedMs,
  };
}

/**
 * Chave inteira estável para `pg_advisory_xact_lock` nas mutações estruturais
 * do circuito oficial (POST/PUT/DELETE /api/missions e PUT /api/admin/timers).
 * Serializa alterações concorrentes no circuito dentro da transação PostgreSQL.
 */
export const CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY = 20260304;

export type MissionEvidenceType =
  | 'photo'
  | 'print'
  | 'video'
  | 'photo_or_video'
  | 'text'
  | 'file'
  | 'both';

export const VALID_MISSION_EVIDENCE_TYPES: readonly MissionEvidenceType[] = [
  'photo',
  'print',
  'video',
  'photo_or_video',
  'text',
  'file',
  'both',
] as const;

export type MissionEngineResult<T> =
  | { ok: true; httpStatus: number; data: T }
  | { ok: false; httpStatus: number; error: string; code?: string };

export interface CreateMissionInput {
  missionType?: 'official' | 'extra' | string;
  title: string;
  description: string;
  startupId: string;
  startupName: string;
  category: string;
  points?: number;
  estimatedTime?: string;
  status?: string;
  period?: string;
  completionCriteria?: string;
  active?: boolean;
  qrCodeRequired?: string | null;
  quizQuestions?: Mission['quizQuestions'];
  sequenceOrder?: number | string | null;
  trackId?: string | null;
  relativeWeight?: number | string | null;
  timerMinutes?: number | string | null;
  requiresEvidence?: boolean;
  evidenceType?: string | null;
  maxVideoSeconds?: number | string | null;
  allowSharedEvidence?: boolean;
  externalLink?: string | null;
  availableFrom?: string | null;
  timerEnabled?: boolean;
}

export interface UpdateMissionInput {
  missionType?: 'official' | 'extra' | string;
  title?: string;
  description?: string;
  startupId?: string;
  startupName?: string;
  category?: string;
  points?: number;
  estimatedTime?: string;
  status?: string;
  period?: string;
  completionCriteria?: string;
  active?: boolean;
  sequenceOrder?: number | string | null;
  trackId?: string | null;
  relativeWeight?: number | string | null;
  timerMinutes?: number | string | null;
  requiresEvidence?: boolean;
  evidenceType?: string | null;
  maxVideoSeconds?: number | string | null;
  availableFrom?: string | null;
  timerEnabled?: boolean;
}

export interface AdminMissionTimerItem {
  id: string;
  title: string;
  sequenceOrder: number | null;
  timerMinutes: number | null;
  effectiveTimerMinutes: number;
  source: 'individual' | 'global';
}

export interface AdminTimersPayload {
  defaultTimerMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  missions: AdminMissionTimerItem[];
}

export interface UpdateAdminTimersInput {
  defaultTimerMinutes?: number;
  missionTimers?: Record<string, number | null>;
}

export interface UpdateAdminTimersResponse extends AdminTimersPayload {
  success: true;
  message: string;
}

// ============================================================================
// CONTRATOS ETAPA 3.4B (Progresso e Cronômetros do Participante)
// ============================================================================

export interface ParticipantMissionView extends Mission {
  durationSeconds?: number;
  startedAtMs?: number | null;
  submittedAtMs?: number | null;
  targetEndAtMs?: number | null;
  completedAtMs?: number | null;
  elapsedSeconds?: number;
  remainingSeconds?: number;
  isExpired?: boolean;
  potentialSpeedBonus?: number;
  speedBonusAwarded?: number;
  serverTimeMs: number;
}

export interface MissionTimerPayload {
  missionId: string;
  status: string;
  startedAtMs: number | null;
  submittedAtMs?: number | null;
  durationSeconds: number;
  targetEndAtMs: number | null;
  serverTimeMs: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  potentialSpeedBonus: number;
  speedBonusAwarded: number;
  isExpired: boolean;
}

export interface StartMissionSuccessData {
  success: true;
  missionId: string;
  status: 'Em andamento' | 'Disponível';
  startedAtMs: number | null;
  durationSeconds: number;
  targetEndAtMs: number | null;
  serverTimeMs: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  potentialSpeedBonus: number;
  isExpired: boolean;
  message?: string;
}

export type StartMissionResult =
  | { ok: true; httpStatus: 200; data: StartMissionSuccessData }
  | { ok: false; httpStatus: number; errorCode: string; error: string };

// ============================================================================
// CONTRATOS ETAPA 3.4C (Conclusão, Reserva e Pontuação)
// ============================================================================

export interface ParticipantPointsReservationSummary {
  participantId: string;
  currentPoints: number;
  maxPoints: number;
  totalReservedPoints: number;
  freeMargin: number;
  missionBreakdown: Array<{
    missionId: string;
    sequenceOrder: number;
    title: string;
    status: string;
    remainingUnlock: number;
    remainingCompletion: number;
    remainingSpeedBonus: number;
    totalMissionReserved: number;
  }>;
}

export interface CreditPointsInput {
  participantId: string;
  pointsDelta: number;
  sourceType: 'Missão' | 'QR Code' | 'Ajuste Administrativo';
  sourceTitle: string;
  visitedStartupId?: string;
  incrementMissionCount?: boolean;
  eventKey?: string;
  missionId?: string;
  sourceCompletionId?: string;
  nowMs?: number;
}

export interface CreditPointsResult {
  participant: Participant;
  effectiveDelta: number;
  alreadyProcessed: boolean;
  disqualified?: boolean;
}

export interface CompleteSequentialMissionInput {
  participantId: string;
  missionId: string;
  sourceType: 'Missão' | 'QR Code';
  qrCodeRow?: QRCode;
  sourceCompletionId?: string;
  /** Quando true, bloqueia conclusão direta se `requires_evidence` estiver ativo (usado por POST /api/missions/:id/complete). */
  enforceNoEvidenceRequired?: boolean;
  nowMs?: number;
  /** PoolClient já em transação aberta (uso interno PostgreSQL para atomicidade ponta a ponta na Etapa 3.5). */
  existingClient?: unknown;
}

export type CompleteSequentialMissionResult =
  | {
      ok: true;
      httpStatus: 200;
      status: 'VALIDATED';
      missionId: string;
      missionTitle: string;
      completionPointsAwarded: number;
      speedBonusAwarded: number;
      unlockPointsAwarded: number;
      initialUnlockPointsAwarded: number;
      missionPointsAwarded: number;
      pointsAwarded: number;
      nextMissionUnlocked: string | null;
      participant: Participant;
      message: string;
    }
  | {
      ok: false;
      httpStatus: number;
      status: string;
      code?: string;
      alreadyUsed?: boolean;
      alreadyCompleted?: boolean;
      availableFrom?: string | null;
      message: string;
    };

export interface CompleteExtraMissionInput {
  participantId: string;
  missionId: string;
  sourceCompletionId?: string;
  nowMs?: number;
  /** PoolClient já em transação aberta (uso interno PostgreSQL para atomicidade ponta a ponta na Etapa 3.5). */
  existingClient?: unknown;
}

export type CompleteExtraMissionResult =
  | { ok: true; httpStatus: 200; pointsAwarded: number }
  | { ok: false; httpStatus: number; error: string; code?: string };

export interface MissionEngineRepository {
  readonly driver: 'sqlite' | 'postgres';

  // Etapa 3.4A — CRUD de Missões e Timers Administrativos
  createMission(input: CreateMissionInput): Promise<MissionEngineResult<Mission>>;
  updateMission(
    id: string,
    input: UpdateMissionInput,
    nowMs?: number
  ): Promise<MissionEngineResult<Mission[]>>;
  deleteMission(id: string): Promise<MissionEngineResult<Mission[]>>;
  getAdminTimers(): Promise<AdminTimersPayload>;
  updateAdminTimers(
    input: UpdateAdminTimersInput,
    nowMs?: number
  ): Promise<MissionEngineResult<UpdateAdminTimersResponse>>;

  // Etapa 3.4B — Progresso e Cronômetros do Participante
  ensureParticipantFirstMissionUnlocked(participantId: string): Promise<void>;
  getMissionConfiguredDurationSeconds(missionId: string): Promise<number>;
  getParticipantMissions(
    participantId: string,
    nowMs?: number
  ): Promise<ParticipantMissionView[]>;
  startMissionForParticipant(
    participantId: string,
    missionId: string,
    nowMs?: number
  ): Promise<StartMissionResult>;
  getMissionTimer(
    participantId: string,
    missionId: string,
    nowMs?: number
  ): Promise<MissionEngineResult<MissionTimerPayload>>;
  updateParticipantMissionStatus(
    participantId: string,
    missionId: string,
    status: unknown,
    nowMs?: number
  ): Promise<MissionEngineResult<ParticipantMissionView | null>>;

  // Etapa 3.4C — Conclusão, Reserva e Pontuação
  calculateParticipantReservedPoints(
    participantId: string
  ): Promise<ParticipantPointsReservationSummary>;
  creditPoints(input: CreditPointsInput): Promise<CreditPointsResult | null>;
  completeSequentialMission(
    input: CompleteSequentialMissionInput
  ): Promise<CompleteSequentialMissionResult>;
  completeExtraMission(input: CompleteExtraMissionInput): Promise<CompleteExtraMissionResult>;
}
