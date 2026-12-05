import type {
  AdminDashboardMetrics,
  DailyRankingDaySummary,
  Participant,
  PointsTransaction,
  PublicRankingEntry,
  WinnerHomologation,
} from '../../../src/types';
import type { ParticipantPointsReservationSummary } from '../missionEngine/missionEngineRepository.types';

export type RankingHomologationResult<T> =
  | { ok: true; httpStatus: number; data: T }
  | {
      ok: false;
      httpStatus: number;
      code?: string;
      error: string;
      extra?: Record<string, unknown>;
    };

export interface AdjustParticipantPointsInput {
  participantId: string;
  pointsDelta: number;
  reason?: string;
  nowMs?: number;
}

export interface AdjustParticipantPointsData {
  publicRanking: PublicRankingEntry[];
  transactions: PointsTransaction[];
  reservation: ParticipantPointsReservationSummary;
}

export interface DisqualifyParticipantInput {
  participantId: string;
  reason?: string;
  confirmed?: boolean;
  adminActor: string;
  nowMs?: number;
}

export interface DisqualifyParticipantData {
  ok: true;
  participant: Participant;
  publicRanking: PublicRankingEntry[];
  dailyRankings: DailyRankingDaySummary[];
}

export interface HomologationSnapshotLeader {
  participantId: string;
  participantName: string;
  points: number;
  position: number;
  lastMissionCompletedAtMs?: number | null;
}

export interface HomologationSnapshot {
  scope: 'GERAL' | 'DIARIO';
  eventDate: string | null;
  dayLabel?: string;
  leader: HomologationSnapshotLeader | null;
  evidenceSummary: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
  };
  dataFingerprint: string;
}

export interface HomologationsListPayload {
  homologations: WinnerHomologation[];
  snapshots: {
    general: HomologationSnapshot;
    daily: Array<HomologationSnapshot & { eventDate: string; dayLabel: string }>;
  };
}

export interface CreateHomologationInput {
  scope: 'GERAL' | 'DIARIO' | string;
  eventDate?: string | null;
  participantId?: string;
  conferenceCompleted?: boolean;
  adminActor: string;
  nowMs?: number;
}

export interface CreateHomologationData {
  ok: true;
  homologation: WinnerHomologation;
  homologations: WinnerHomologation[];
}

export interface RankingHomologationRepository {
  readonly driver: 'sqlite' | 'postgres';

  // 3.6A — Ranking Geral, Transações, Reserva, Ajustes e Fechamento Diário
  getPublicRanking(currentUserId?: string): Promise<PublicRankingEntry[]>;
  listTransactions(): Promise<PointsTransaction[]>;
  getParticipantReservation(
    participantId: string
  ): Promise<RankingHomologationResult<ParticipantPointsReservationSummary>>;
  adjustParticipantPoints(
    input: AdjustParticipantPointsInput
  ): Promise<RankingHomologationResult<AdjustParticipantPointsData>>;
  ensureDailyRankingsClosedUpTo(nowMs?: number): Promise<{ closedDates: string[] }>;
  getDailyRankings(options?: {
    currentUserId?: string;
    nowMs?: number;
  }): Promise<DailyRankingDaySummary[]>;

  // 3.6B — Desclassificação, Homologações, Revalidação e Métricas
  disqualifyParticipant(
    input: DisqualifyParticipantInput
  ): Promise<RankingHomologationResult<DisqualifyParticipantData>>;
  listHomologationsWithSnapshots(): Promise<HomologationsListPayload>;
  createHomologation(
    input: CreateHomologationInput
  ): Promise<RankingHomologationResult<CreateHomologationData>>;
  revalidateActiveHomologations(triggerReason: string): Promise<number>;
  getAdminMetrics(nowMs?: number): Promise<AdminDashboardMetrics>;
}
