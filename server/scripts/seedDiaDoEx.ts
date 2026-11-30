import '../env';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  distributeWeightedCircuitPoints,
  getOfficialCircuitActivityCountInDb,
  hasOfficialCircuitStartedInDb,
} from '../db/circuitScoring';

export interface DiaDoExMissionSeed {
  id: string;
  sequenceOrder: number;
  title: string;
  description: string;
  completionCriteria: string;
  category: 'Compartilhamento' | 'Experimentação' | 'Visitação';
  relativeWeight: number;
  timerEnabled: boolean;
  timerMinutes: number | null;
  estimatedTime: string;
  period: string;
  requiresEvidence: boolean;
  evidenceType: 'print' | 'text' | 'photo';
  externalLink?: string | null;
  requiresScheduledAvailability?: boolean;
}

export const DIA_DO_EX_STARTUP_ID = 'st-ex-devedor-2026';
export const DIA_DO_EX_STARTUP_NAME = 'Ex Devedor';
export const DIA_DO_EX_TRACK_ID = 'dia_do_ex';
/** Data e horário oficial de liberação da Missão 4 (05/12/2026 às 09h30, horário de Brasília) */
export const DIA_DO_EX_DEFAULT_CHECKIN_AVAILABLE_FROM = '2026-12-05T09:30:00-03:00';

/**
 * Catálogo oficial das 4 missões do evento Dia do Ex (Ex Devedor).
 * Proposta B sem cronômetro e sem bônus de velocidade (total exato = 1.000 pontos):
 * - Missão 1 (peso 20): 16 desbloqueio + 184 conclusão = 200 pts
 * - Missão 2 (peso 25): 20 desbloqueio + 230 conclusão = 250 pts
 * - Missão 3 (peso 30): 24 desbloqueio + 276 conclusão = 300 pts
 * - Missão 4 (peso 25): 20 desbloqueio + 230 conclusão = 250 pts (liberada em 05/12/2026 às 09h30 BRT)
 */
export const DIA_DO_EX_MISSIONS: DiaDoExMissionSeed[] = [
  {
    id: 'ms-diadoex-01',
    sequenceOrder: 1,
    title: 'Eu vou ao Dia do Ex!',
    description:
      'Compartilhe nas suas redes sociais que você participará do Dia do Ex e marque o perfil oficial da Ex Devedor. Queremos acompanhar sua participação e compartilhar sua publicação!',
    completionCriteria:
      'Evidência obrigatória: print da publicação ou story com a marcação do perfil oficial da Ex Devedor.',
    category: 'Compartilhamento',
    relativeWeight: 20,
    timerEnabled: false,
    timerMinutes: null,
    estimatedTime: 'Livre',
    period: 'Antes do workshop',
    requiresEvidence: true,
    evidenceType: 'print',
  },
  {
    id: 'ms-diadoex-02',
    sequenceOrder: 2,
    title: 'Quanto custa a minha vida?',
    description:
      'Você sabe quanto custa manter sua vida por mês? Faça uma estimativa considerando suas despesas essenciais, compromissos e lazer. Não precisa ser um cálculo perfeito: o importante é começar a refletir sobre seus gastos.',
    completionCriteria:
      'Evidência obrigatória: resposta escrita diretamente na plataforma. Não envie comprovantes financeiros, extratos bancários ou dados pessoais sensíveis.',
    category: 'Experimentação',
    relativeWeight: 25,
    timerEnabled: false,
    timerMinutes: null,
    estimatedTime: 'Livre',
    period: 'Antes do workshop',
    requiresEvidence: true,
    evidenceType: 'text',
  },
  {
    id: 'ms-diadoex-03',
    sequenceOrder: 3,
    title: 'Conheça o Tutu!',
    description:
      'Chegou a hora de conhecer o Tutu! Acesse a plataforma, explore a ferramenta e faça seu cadastro. Descubra como ela pode ajudar você a organizar melhor sua vida financeira.',
    completionCriteria:
      'Evidência obrigatória: um único print dentro da plataforma Tutu comprovando o acesso e a conclusão do cadastro. Não exponha senhas, documentos ou dados bancários.',
    category: 'Experimentação',
    relativeWeight: 30,
    timerEnabled: false,
    timerMinutes: null,
    estimatedTime: 'Livre',
    period: 'Antes do workshop',
    requiresEvidence: true,
    evidenceType: 'print',
    externalLink: 'https://tutu.exdevedor.com/login',
  },
  {
    id: 'ms-diadoex-04',
    sequenceOrder: 4,
    title: 'Check-in: cheguei!',
    description:
      'Você chegou ao Dia do Ex! Faça seu check-in e registre sua presença no workshop. Agora é hora de participar dessa experiência!',
    completionCriteria:
      'Evidência obrigatória: foto presencial no workshop, preferencialmente com identificação visual do Dia do Ex.',
    category: 'Visitação',
    relativeWeight: 25,
    timerEnabled: false,
    timerMinutes: null,
    estimatedTime: 'Livre',
    period: 'Durante o workshop',
    requiresEvidence: true,
    evidenceType: 'photo',
    requiresScheduledAvailability: true,
  },
];

export interface SeedDiaDoExOptions {
  /** Data/horário ISO-8601 de liberação da Missão 4 (padrão: '2026-12-05T09:30:00-03:00'). */
  workshopAvailableFrom?: string | null;
}

export interface SeedDiaDoExResult {
  applied: boolean;
  reason?: 'CIRCUIT_ALREADY_STARTED' | 'STARTUP_NOT_FOUND';
  activityCount?: number;
  missionsConfigured: number;
  totalPoints: number;
  distribution: Array<{
    id: string;
    title: string;
    sequenceOrder: number;
    unlockPoints: number;
    completionPoints: number;
    maxSpeedBonus: number;
    totalPotentialPoints: number;
    availableFrom: string | null;
  }>;
}

function ensureDiaDoExColumns(database: DatabaseSync): void {
  const cols = database.prepare('PRAGMA table_info(missions)').all() as { name: string }[];
  if (!cols.some((c) => c.name.toLowerCase() === 'available_from')) {
    database.exec('ALTER TABLE missions ADD COLUMN available_from TEXT;');
  }
  if (!cols.some((c) => c.name.toLowerCase() === 'timer_enabled')) {
    database.exec('ALTER TABLE missions ADD COLUMN timer_enabled INTEGER NOT NULL DEFAULT 1;');
  }
}

/**
 * Configura de forma idempotente as 4 missões oficiais do Dia do Ex vinculadas à
 * organização `st-ex-devedor-2026`, preservando todas as missões/startups anteriores
 * como inativas (sem apagar histórico, participantes, evidências ou rankings).
 *
 * Proteção obrigatória: verifica `hasOfficialCircuitStartedInDb(database)` antes de
 * qualquer modificação. Caso já exista atividade em missões oficiais, interrompe sem forçar.
 */
export function seedDiaDoExInDb(
  database: DatabaseSync,
  options: SeedDiaDoExOptions = {}
): SeedDiaDoExResult {
  ensureDiaDoExColumns(database);

  if (hasOfficialCircuitStartedInDb(database)) {
    const activity = getOfficialCircuitActivityCountInDb(database);
    return {
      applied: false,
      reason: 'CIRCUIT_ALREADY_STARTED',
      activityCount: activity.totalActivity,
      missionsConfigured: 0,
      totalPoints: 0,
      distribution: [],
    };
  }

  const targetStartup = database
    .prepare('SELECT id, name FROM startups WHERE id = ? LIMIT 1')
    .get(DIA_DO_EX_STARTUP_ID) as { id: string; name: string } | undefined;

  if (!targetStartup) {
    return {
      applied: false,
      reason: 'STARTUP_NOT_FOUND',
      missionsConfigured: 0,
      totalPoints: 0,
      distribution: [],
    };
  }

  const weights = DIA_DO_EX_MISSIONS.map((m) => m.relativeWeight);
  const distribution = distributeWeightedCircuitPoints(weights, {
    enableSpeedBonus: false,
  });

  const normalizedAvailableFrom =
    options.workshopAvailableFrom === null
      ? null
      : options.workshopAvailableFrom && String(options.workshopAvailableFrom).trim()
      ? String(options.workshopAvailableFrom).trim()
      : DIA_DO_EX_DEFAULT_CHECKIN_AVAILABLE_FROM;

  database.exec('BEGIN IMMEDIATE;');
  try {
    // 1. Mantém apenas st-ex-devedor-2026 ativa (preserva demais startups como inativas)
    database
      .prepare('UPDATE startups SET active = 0 WHERE id != ?')
      .run(DIA_DO_EX_STARTUP_ID);
    database
      .prepare('UPDATE startups SET active = 1, available_points = 1000 WHERE id = ?')
      .run(DIA_DO_EX_STARTUP_ID);

    // 2. Preserva todas as missões antigas sem apagar, desativando-as
    const diaDoExIds = DIA_DO_EX_MISSIONS.map((m) => m.id);
    database
      .prepare(
        `UPDATE missions SET active = 0 WHERE id NOT IN (${diaDoExIds.map(() => '?').join(', ')})`
      )
      .run(...diaDoExIds);

    // 3. Upsert idempotente das 4 missões oficiais do Dia do Ex (sem cronômetro)
    const upsertStmt = database.prepare(`
      INSERT INTO missions (
        id, title, description, startup_id, startup_name, category,
        points, unlock_points, completion_points, max_speed_bonus,
        sequence_order, track_id, relative_weight, timer_minutes,
        estimated_time, status, period, completion_criteria, active,
        requires_evidence, evidence_type, required_evidence_count,
        max_video_seconds, allow_shared_evidence, is_surprise,
        external_link, available_from, timer_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, NULL, 0, 0, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        startup_id = excluded.startup_id,
        startup_name = excluded.startup_name,
        category = excluded.category,
        points = excluded.points,
        unlock_points = excluded.unlock_points,
        completion_points = excluded.completion_points,
        max_speed_bonus = excluded.max_speed_bonus,
        sequence_order = excluded.sequence_order,
        track_id = excluded.track_id,
        relative_weight = excluded.relative_weight,
        timer_minutes = excluded.timer_minutes,
        estimated_time = excluded.estimated_time,
        status = excluded.status,
        period = excluded.period,
        completion_criteria = excluded.completion_criteria,
        active = 1,
        requires_evidence = excluded.requires_evidence,
        evidence_type = excluded.evidence_type,
        required_evidence_count = 1,
        external_link = excluded.external_link,
        available_from = COALESCE(excluded.available_from, missions.available_from),
        timer_enabled = excluded.timer_enabled
    `);

    const summaryDist: SeedDiaDoExResult['distribution'] = [];
    for (let i = 0; i < DIA_DO_EX_MISSIONS.length; i++) {
      const m = DIA_DO_EX_MISSIONS[i];
      const alloc = distribution[i];
      const avail = m.requiresScheduledAvailability ? normalizedAvailableFrom : null;
      const initialStatus = m.sequenceOrder === 1 ? 'Disponível' : 'Bloqueada';

      upsertStmt.run(
        m.id,
        m.title,
        m.description,
        DIA_DO_EX_STARTUP_ID,
        targetStartup.name || DIA_DO_EX_STARTUP_NAME,
        m.category,
        alloc.completionPoints,
        alloc.unlockPoints,
        alloc.completionPoints,
        alloc.maxSpeedBonus,
        m.sequenceOrder,
        DIA_DO_EX_TRACK_ID,
        m.relativeWeight,
        m.timerMinutes,
        m.estimatedTime,
        initialStatus,
        m.period,
        m.completionCriteria,
        m.requiresEvidence ? 1 : 0,
        m.evidenceType,
        m.externalLink || null,
        avail,
        m.timerEnabled ? 1 : 0
      );

      summaryDist.push({
        id: m.id,
        title: m.title,
        sequenceOrder: m.sequenceOrder,
        unlockPoints: alloc.unlockPoints,
        completionPoints: alloc.completionPoints,
        maxSpeedBonus: alloc.maxSpeedBonus,
        totalPotentialPoints: alloc.totalPotentialPoints,
        availableFrom: avail,
      });
    }

    database.exec('COMMIT;');

    return {
      applied: true,
      missionsConfigured: summaryDist.length,
      totalPoints: summaryDist.reduce((acc, item) => acc + item.totalPotentialPoints, 0),
      distribution: summaryDist,
    };
  } catch (err) {
    database.exec('ROLLBACK;');
    throw err;
  }
}

// Execução direta via CLI: npx tsx server/scripts/seedDiaDoEx.ts [ISO_AVAILABLE_FROM]
const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const dbPath = process.env.DESAFIO_DB_PATH
    ? path.resolve(process.env.DESAFIO_DB_PATH)
    : path.resolve(path.dirname(__filename), '../db/desafio_global.sqlite');
  const cliAvailableFrom =
    process.argv[2] ||
    process.env.DIA_DO_EX_CHECKIN_AVAILABLE_FROM ||
    DIA_DO_EX_DEFAULT_CHECKIN_AVAILABLE_FROM;

  const targetDb = new DatabaseSync(dbPath);
  try {
    const res = seedDiaDoExInDb(targetDb, { workshopAvailableFrom: cliAvailableFrom });
    if (!res.applied) {
      console.error(
        `[Seed Dia do Ex] Interrompido com segurança: motivo=${res.reason} (atividades=${res.activityCount ?? 0}). Nenhuma alteração foi forçada.`
      );
      process.exit(1);
    }
    console.log(
      `[Seed Dia do Ex] ${res.missionsConfigured} missões configuradas com sucesso (Total: ${res.totalPoints} pts):`
    );
    for (const item of res.distribution) {
      console.log(
        `  #${item.sequenceOrder} ${item.title}: unlock=${item.unlockPoints}, conclusão=${item.completionPoints}, bônus=${item.maxSpeedBonus}, total=${item.totalPotentialPoints} pts (availableFrom=${item.availableFrom ?? 'não definido'})`
      );
    }
  } finally {
    targetDb.close();
  }
}
