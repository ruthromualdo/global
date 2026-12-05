/**
 * Módulo Matemático Puro de Pontuação Dinâmica do Circuito Oficial
 *
 * Contém exclusivamente constantes, tipos e funções puras (zero dependências de banco)
 * para partição proporcional dos 1.000 pontos do circuito oficial (80 / 720 / 200).
 */

export const TOTAL_CIRCUIT_POINTS = 1000;
export const TOTAL_UNLOCK_POINTS = 80;
export const TOTAL_COMPLETION_POINTS = 720;
export const TOTAL_SPEED_BONUS_POINTS = 200;

export interface MissionPointsDistribution {
  sequenceOrder: number;
  unlockPoints: number;
  completionPoints: number;
  maxSpeedBonus: number;
  points: number; // Estritamente idêntico a completionPoints
  totalPotentialPoints: number; // unlockPoints + completionPoints + maxSpeedBonus
}

export interface WeightedCircuitOptions {
  /** Quando false, desativa bônus de velocidade (maxSpeedBonus = 0) e distribui 100% entre desbloqueio e conclusão */
  enableSpeedBonus?: boolean;
  totalPoints?: number;
  totalUnlockPoints?: number;
}

/**
 * Particiona um total inteiro proporcionalmente aos pesos relativos utilizando o
 * método das cotas inteiras e restos maiores (Hamilton), com desempate determinístico
 * pela ordem de entrada. Garante soma final identicamente igual a `total`.
 */
export function allocateByRelativeWeights(total: number, weights: number[]): number[] {
  if (!Number.isInteger(total) || total < 0) {
    throw new Error(`Total inválido para partição ponderada: ${total}`);
  }
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new Error('A lista de pesos relativos deve conter pelo menos 1 item.');
  }
  const normalizedWeights = weights.map((w) => {
    const num = Number(w);
    return Number.isFinite(num) && num > 0 ? num : 1;
  });
  const totalWeight = normalizedWeights.reduce((acc, w) => acc + w, 0);

  const exact = normalizedWeights.map((w) => (total * w) / totalWeight);
  const floors = exact.map((val) => Math.floor(val));
  let remainder = total - floors.reduce((acc, f) => acc + f, 0);

  const rankedIndices = exact
    .map((val, idx) => ({ idx, frac: val - floors[idx] }))
    .sort((a, b) => {
      const diff = b.frac - a.frac;
      if (Math.abs(diff) > 1e-12) return diff;
      return a.idx - b.idx;
    });

  const result = [...floors];
  for (let k = 0; k < remainder; k++) {
    result[rankedIndices[k].idx] += 1;
  }

  return result;
}

/**
 * Função pura que calcula a partição exata dos pontos do circuito (padrão: 1.000) entre missões oficiais
 * considerando pesos relativos. Preserva o comportamento padrão com bônus de velocidade (80/720/200)
 * e suporta eventos sem bônus de velocidade (`enableSpeedBonus: false`, ex.: 80/920/0).
 */
export function distributeWeightedCircuitPoints(
  weights: number[],
  options: WeightedCircuitOptions = {}
): MissionPointsDistribution[] {
  if (!Array.isArray(weights) || weights.length < 1) {
    throw new Error('A quantidade de missões deve ser um número inteiro maior ou igual a 1.');
  }

  const totalPoints = options.totalPoints ?? TOTAL_CIRCUIT_POINTS;
  const enableSpeedBonus = options.enableSpeedBonus ?? true;
  const totalUnlock = options.totalUnlockPoints ?? TOTAL_UNLOCK_POINTS;
  const totalSpeed = enableSpeedBonus ? TOTAL_SPEED_BONUS_POINTS : 0;
  const totalCompletion = totalPoints - totalUnlock - totalSpeed;

  if (totalCompletion < 0) {
    throw new Error('Distribuição de pontos inválida: totalCompletion negativo.');
  }

  const unlockAlloc = allocateByRelativeWeights(totalUnlock, weights);
  const completionAlloc = allocateByRelativeWeights(totalCompletion, weights);
  const speedBonusAlloc = enableSpeedBonus
    ? allocateByRelativeWeights(totalSpeed, weights)
    : weights.map(() => 0);

  const result: MissionPointsDistribution[] = [];
  for (let i = 0; i < weights.length; i++) {
    const unlockPoints = unlockAlloc[i];
    const completionPoints = completionAlloc[i];
    const maxSpeedBonus = speedBonusAlloc[i];
    const points = completionPoints;
    const totalPotentialPoints = unlockPoints + completionPoints + maxSpeedBonus;

    result.push({
      sequenceOrder: i + 1,
      unlockPoints,
      completionPoints,
      maxSpeedBonus,
      points,
      totalPotentialPoints,
    });
  }

  return result;
}

/**
 * Função pura que calcula a partição exata dos 1.000 pontos entre N missões oficiais
 * com pesos iguais (preservada para compatibilidade retroativa).
 */
export function distributeCircuitPoints(n: number): MissionPointsDistribution[] {
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(
      `A quantidade de missões deve ser um número inteiro maior ou igual a 1. Recebido: ${n}`
    );
  }
  return distributeWeightedCircuitPoints(Array.from({ length: n }, () => 1));
}
