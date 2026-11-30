import { Mission, Startup } from '../types';

export interface StartupCompletionSummary {
  startupId: string;
  startupName: string;
  totalMissions: number;
  completedMissions: number;
  isCompleted: boolean;
  missionIds: string[];
}

export interface CircuitCompletionEvaluation {
  officialMissions: Mission[];
  totalOfficialMissions: number;
  completedOfficialMissions: number;
  startupSummaries: StartupCompletionSummary[];
  completedStartupIds: string[];
  isCircuitCompleted: boolean;
}

export interface SeenCompletionState {
  circuitSeen: boolean;
  seenStartupIds: string[];
}

export type CompletionCelebration =
  | { kind: 'none' }
  | { kind: 'startup'; startupId: string; startupName: string }
  | { kind: 'circuit' };

const STORAGE_KEY_PREFIX = 'dg2026_completion_seen_v1_';

export function getOfficialMissions(missions: Mission[]): Mission[] {
  return missions.filter(
    (m) => m.sequenceOrder !== null && m.sequenceOrder !== undefined && m.active !== false
  );
}

export function isBonusTrackMission(mission: Mission): boolean {
  return mission.trackId === 'bonus';
}

/**
 * Avalia o progresso real por startup (associando somente as missões oficiais próprias
 * de cada startup pelo startupId, excluindo missões da trilha `bonus`) e a conclusão geral
 * do circuito (todas as 14 missões oficiais, incluindo as 5 missões bônus).
 * Sempre usa o nome oficial da startup cadastrada, nunca nomes de trilhas ou categorias.
 */
export function evaluateCircuitCompletion(
  missions: Mission[],
  startups: Startup[]
): CircuitCompletionEvaluation {
  const officialMissions = getOfficialMissions(missions);
  const startupNameById = new Map<string, string>();
  for (const s of startups) {
    if (s.id && s.name?.trim()) {
      startupNameById.set(s.id, s.name.trim());
    }
  }

  const missionsByStartup = new Map<string, Mission[]>();
  for (const m of officialMissions) {
    // As missões da trilha `bonus` compartilham startupId por chave estrangeira,
    // mas não pertencem às missões próprias da startup Ex Devedor.
    if (isBonusTrackMission(m)) continue;
    const key = m.startupId;
    if (!key) continue;
    const list = missionsByStartup.get(key);
    if (list) {
      list.push(m);
    } else {
      missionsByStartup.set(key, [m]);
    }
  }

  const startupSummaries: StartupCompletionSummary[] = [];
  for (const [startupId, startupMissions] of missionsByStartup.entries()) {
    const totalMissions = startupMissions.length;
    const completedMissions = startupMissions.filter((m) => m.status === 'Concluída').length;
    const officialName =
      startupNameById.get(startupId) ||
      startupMissions[0]?.startupName?.trim() ||
      'Startup';

    startupSummaries.push({
      startupId,
      startupName: officialName,
      totalMissions,
      completedMissions,
      isCompleted: totalMissions > 0 && completedMissions === totalMissions,
      missionIds: startupMissions.map((m) => m.id),
    });
  }

  const completedOfficialMissions = officialMissions.filter(
    (m) => m.status === 'Concluída'
  ).length;
  const totalOfficialMissions = officialMissions.length;
  const isCircuitCompleted =
    totalOfficialMissions > 0 && completedOfficialMissions === totalOfficialMissions;

  return {
    officialMissions,
    totalOfficialMissions,
    completedOfficialMissions,
    startupSummaries,
    completedStartupIds: startupSummaries
      .filter((s) => s.isCompleted)
      .map((s) => s.startupId),
    isCircuitCompleted,
  };
}

/**
 * Sincroniza o estado de notificações já exibidas caso uma missão volte a ficar pendente
 * (por exemplo, após estorno/rejeição administrativa), evitando bloqueios indevidos futuros.
 */
export function reconcileSeenCompletionState(
  seen: SeenCompletionState,
  evaluation: CircuitCompletionEvaluation
): SeenCompletionState {
  const completedSet = new Set(evaluation.completedStartupIds);
  const nextSeenStartups = seen.seenStartupIds.filter((id) => completedSet.has(id));
  const nextCircuitSeen = evaluation.isCircuitCompleted ? seen.circuitSeen : false;

  if (
    nextCircuitSeen === seen.circuitSeen &&
    nextSeenStartups.length === seen.seenStartupIds.length
  ) {
    return seen;
  }

  return {
    circuitSeen: nextCircuitSeen,
    seenStartupIds: nextSeenStartups,
  };
}

/**
 * Determina qual celebração deve ser exibida uma única vez, respeitando:
 * 1. Prioridade absoluta à conclusão geral do circuito quando todas as missões oficiais estão concluídas.
 * 2. Conclusão individual de startup apenas quando TODAS as missões oficiais daquela startup estão concluídas.
 * 3. Nenhuma celebração se ainda faltam missões da startup ou se a celebração já foi exibida anteriormente.
 */
export function resolveCompletionCelebration(
  evaluation: CircuitCompletionEvaluation,
  seen: SeenCompletionState,
  preferredStartupId?: string | null
): { celebration: CompletionCelebration; nextSeen: SeenCompletionState } {
  const reconciled = reconcileSeenCompletionState(seen, evaluation);

  // SITUAÇÃO 3 (Prioridade máxima): todas as missões oficiais de todas as startups concluídas
  if (evaluation.isCircuitCompleted) {
    if (!reconciled.circuitSeen) {
      return {
        celebration: { kind: 'circuit' },
        nextSeen: {
          circuitSeen: true,
          seenStartupIds: Array.from(
            new Set([...reconciled.seenStartupIds, ...evaluation.completedStartupIds])
          ),
        },
      };
    }
    return { celebration: { kind: 'none' }, nextSeen: reconciled };
  }

  // SITUAÇÃO 2: conclusão de todas as missões oficiais de uma startup específica
  const unseenCompletedStartups = evaluation.startupSummaries.filter(
    (s) => s.isCompleted && !reconciled.seenStartupIds.includes(s.startupId)
  );

  if (unseenCompletedStartups.length > 0) {
    const target =
      (preferredStartupId
        ? unseenCompletedStartups.find((s) => s.startupId === preferredStartupId)
        : undefined) || unseenCompletedStartups[0];

    return {
      celebration: {
        kind: 'startup',
        startupId: target.startupId,
        startupName: target.startupName,
      },
      nextSeen: {
        circuitSeen: false,
        seenStartupIds: Array.from(
          new Set([...reconciled.seenStartupIds, ...unseenCompletedStartups.map((s) => s.startupId)])
        ),
      },
    };
  }

  // SITUAÇÃO 1: nenhuma nova startup ou circuito concluído
  return { celebration: { kind: 'none' }, nextSeen: reconciled };
}

export function loadSeenCompletionState(participantId: string): SeenCompletionState {
  if (typeof window === 'undefined' || !participantId) {
    return { circuitSeen: false, seenStartupIds: [] };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${participantId}`);
    if (!raw) return { circuitSeen: false, seenStartupIds: [] };
    const parsed = JSON.parse(raw) as Partial<SeenCompletionState>;
    return {
      circuitSeen: Boolean(parsed.circuitSeen),
      seenStartupIds: Array.isArray(parsed.seenStartupIds)
        ? parsed.seenStartupIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { circuitSeen: false, seenStartupIds: [] };
  }
}

export function saveSeenCompletionState(
  participantId: string,
  state: SeenCompletionState
): void {
  if (typeof window === 'undefined' || !participantId) return;
  try {
    window.localStorage.setItem(
      `${STORAGE_KEY_PREFIX}${participantId}`,
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota/privacy mode errors gracefully
  }
}
