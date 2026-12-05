import './env';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { VALID_BRAZILIAN_DDDS } from '../src/utils/formatters';
import {
  calculateParticipantReservedPoints,
  closeDatabaseGracefully,
  compactCircuitSequencesInDb,
  DAILY_AWARD_DAYS,
  computeLiveDailyRanking,
  CURRENT_PRIVACY_NOTICE_VERSION,
  db,
  validatePrivacyNoticeAcceptance,
  DB_FILE_PATH,
  DEFAULT_MISSION_TIMER_MINUTES,
  deleteEvidenceFileIfExists,
  ensureDailyRankingsClosedUpTo,
  ensureParticipantFirstMissionUnlockedInDb,
  EVIDENCE_STORAGE_DIR,
  EvidenceRequirementType,
  findActiveTransactionByEventKeys,
  getAdminMetricsFromDb,
  getDailyRankingsFromDb,
  getEvidenceFilesForCompletions,
  getMissionConfiguredDurationSeconds,
  getPublicRankingFromDb,
  hasOfficialCircuitStartedInDb,
  initializeDatabase,
  isMissionBeforeAvailableFrom,
  mapEventSettingsRow,
  mapGovernancePlanRow,
  mapHomologationRow,
  mapMissionRow,
  mapParticipantRow,
  mapQRCodeRow,
  mapStartupRow,
  mapTransactionRow,
  mapValidationRow,
  MAX_MISSION_TIMER_MINUTES,
  MAX_PARTICIPANT_POINTS,
  MIN_MISSION_TIMER_MINUTES,
  ParticipantPointsReservation,
  recalculateCircuitMissionPointsInDb,
  recalculateRankingsInDb,
  resolveNextIdempotentEventKey,
  resolveSafeEvidenceFilePath,
  saveEvidenceFileToDisk,
  validateAndDetectEvidenceFile,
} from './db/database';
import {
  hasActiveInProgressTimerForDefaultMissionsInDb,
  hasActiveInProgressTimerForMissionInDb,
} from './db/circuitScoring';
import {
  createSessionInDb,
  extractBearerToken,
  hashPassword,
  requireAdmin,
  requireAuth,
  requireParticipant,
  RequestWithAuth,
  resolveSessionFromRequest,
  resolveSessionFromRequestAsync,
  verifyPassword,
} from './security/auth';
import { createInMemoryRateLimiter } from './security/rateLimiter';
import { asyncHandler } from './http/asyncHandler';
import {
  apiNotFoundHandler,
  globalApiErrorHandler,
  registerMigratedRoutes,
} from './http/migratedRoutes';
import { isSqliteDriver } from './db/dbDriver';
import { checkPgHealth, closePgPoolGracefully, getPgPool } from './db/pgClient';
import { getAuthRepository } from './repositories/auth/authRepository';
import {
  getCatalogAdminRepository,
  normalizeAdminUserRoleValue,
} from './repositories/catalogAdmin/catalogAdminRepository';
import { getMissionEngineRepository } from './repositories/missionEngine/missionEngineRepository';
import { getEvidenceValidationRepository } from './repositories/evidenceValidation/evidenceValidationRepository';
import { getRankingHomologationRepository } from './repositories/rankingHomologation/rankingHomologationRepository';
import { getParticipantsBootstrapRepository } from './repositories/participantsBootstrap/participantsBootstrapRepository';

if (isSqliteDriver()) {
  initializeDatabase();
}

const app = express();
const PORT = Number(process.env.PORT) || 3001;
let isShuttingDown = false;

if (process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

// Compressão Gzip leve para respostas JSON (reduz tráfego em ~70% no celular/4G)
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr && jsonStr.length >= 1024 && !res.headersSent) {
        const compressed = zlib.gzipSync(Buffer.from(jsonStr, 'utf8'));
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(compressed.length));
        return res.end(compressed);
      }
    } catch {
      // fallback seguro para resposta sem compressão
    }
    return originalJson(body);
  }) as typeof res.json;

  next();
});

app.use((_req, res, next) => {
  if (isShuttingDown) {
    res.setHeader('Connection', 'close');
    res.status(503).json({
      error: 'Servidor em processo de encerramento controlado. Tente novamente em instantes.',
      code: 'SERVER_SHUTTING_DOWN',
    });
    return;
  }
  next();
});

// Configuração de CORS restrito via variável CORS_ALLOWED_ORIGINS (nunca '*' em produção)
const configuredCorsOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const defaultDevOrigins =
  process.env.NODE_ENV === 'production'
    ? []
    : [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:4173',
        'http://127.0.0.1:4173',
      ];

const allowedCorsOrigins = new Set<string>(
  configuredCorsOrigins.length > 0 ? configuredCorsOrigins : defaultDevOrigins
);

const SERVER_ENTRY_DIR = path.dirname(fileURLToPath(import.meta.url));

function isSameOriginAsRequest(origin: string, req: express.Request): boolean {
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const directHost = String(req.headers.host || '').trim().toLowerCase();
    const requestHost = forwardedHost || directHost;
    if (!requestHost) return false;
    return parsedOrigin.host.toLowerCase() === requestHost;
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  cors({
    origin: (origin, callback) => {
      // Requisições sem cabeçalho Origin (same-origin, healthchecks, clientes CLI) são permitidas sem abrir CORS '*'
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalizedOrigin = origin.trim().replace(/\/+$/, '');
      if (allowedCorsOrigins.has(normalizedOrigin) || isSameOriginAsRequest(normalizedOrigin, req)) {
        callback(null, true);
        return;
      }
      const corsError = new Error('Origem não autorizada pela política de CORS.') as Error & {
        status?: number;
        code?: string;
      };
      corsError.status = 403;
      corsError.code = 'CORS_ORIGIN_FORBIDDEN';
      callback(corsError);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Mission-Id',
      'X-File-Name',
      'X-File-Mime',
      'X-Evidence-Description',
      'X-Participant-Id',
    ],
  })(req, res, next);
});
app.use(express.json());

// Rate limiters nativos em memória (instância única, limites independentes por rota)
const DEFAULT_RATE_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;

const loginRateLimiter = createInMemoryRateLimiter({
  routeKey: 'auth_login',
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_LOGIN_MAX) || 10,
  message: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.',
});

const adminLoginRateLimiter = createInMemoryRateLimiter({
  routeKey: 'auth_admin_login',
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_ADMIN_LOGIN_MAX) || 5,
  message: 'Muitas tentativas de login administrativo. Aguarde alguns minutos e tente novamente.',
});

const registerRateLimiter = createInMemoryRateLimiter({
  routeKey: 'auth_register',
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_REGISTER_MAX) || 10,
  message: 'Muitas tentativas de cadastro em sequência. Aguarde alguns minutos e tente novamente.',
});

const recoverPasswordRateLimiter = createInMemoryRateLimiter({
  routeKey: 'auth_recover_password',
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_RECOVER_MAX) || 5,
  message: 'Muitas solicitações de recuperação de senha. Aguarde alguns minutos e tente novamente.',
});

const evidenceUploadRateLimiter = createInMemoryRateLimiter({
  routeKey: 'evidences_upload',
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_UPLOAD_MAX) || 20,
  message: 'Limite temporário de envios de evidência atingido. Aguarde alguns minutos.',
});

// Helper seguro para buscar o registro do usuário autenticado exclusivamente por ID da sessão (sem fallback)
function getAuthenticatedUserById(userId: string) {
  const row = db
    .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
    .get(userId) as Record<string, unknown> | undefined;
  return row ? mapParticipantRow(row) : null;
}

function hasAdminAccountInDb(): boolean {
  const row = db
    .prepare("SELECT COUNT(*) as total FROM participants WHERE UPPER(role) = 'ADMIN'")
    .get() as { total: number };
  return row.total > 0;
}

function hasActiveParticipantSessionInDb(): boolean {
  const row = db
    .prepare(
      "SELECT COUNT(*) as total FROM participants WHERE is_current_session = 1 AND UPPER(role) = 'PARTICIPANT'"
    )
    .get() as { total: number };
  return row.total > 0;
}

// Helper para creditar pontos respeitando o limite global de 1.000 pontos e idempotência por event_key
function assertParticipantEligibleForCompetition(
  targetDb: DatabaseSync,
  participantId: string
):
  | { ok: true }
  | { ok: false; httpStatus: number; code: 'PARTICIPANT_DISQUALIFIED'; error: string } {
  const row = targetDb
    .prepare('SELECT status, disqualification_reason FROM participants WHERE id = ? LIMIT 1')
    .get(participantId) as { status?: string; disqualification_reason?: string | null } | undefined;

  if (row && String(row.status) === 'Desclassificado') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'PARTICIPANT_DISQUALIFIED',
      error:
        'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
    };
  }
  return { ok: true };
}

function creditPointsInSql(params: {
  participantId: string;
  pointsDelta: number;
  sourceType: 'Missão' | 'QR Code' | 'Ajuste Administrativo';
  sourceTitle: string;
  visitedStartupId?: string;
  incrementMissionCount?: boolean;
  eventKey?: string;
  missionId?: string;
  sourceCompletionId?: string;
  targetDb?: DatabaseSync;
}) {
  const activeDb = params.targetDb || db;
  const row = activeDb
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get(params.participantId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const participant = mapParticipantRow(row);

  // Defesa em profundidade: participante desclassificado nunca acumula pontos competitivos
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

  // Proteção idempotente: se eventKey já foi processada, não credita novamente
  if (params.eventKey) {
    const existingTx = activeDb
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

  const previousBalance = Math.max(0, Math.min(MAX_PARTICIPANT_POINTS, participant.points));
  let effectiveDelta = 0;

  if (params.pointsDelta >= 0) {
    const remainingCap = Math.max(0, MAX_PARTICIPANT_POINTS - previousBalance);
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

  const nowStr = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  activeDb
    .prepare(`
    UPDATE participants
    SET points = ?,
        completed_missions_count = ?,
        visited_startups_json = ?
    WHERE id = ?
  `)
    .run(newBalance, newMissionCount, JSON.stringify(visitedStartups), participant.id);

  const nowMs = Date.now();
  const txId = `tx-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
  activeDb
    .prepare(`
    INSERT INTO points_transactions (
      id, participant_id, participant_name, source_type, source_title,
      points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key, mission_id, source_completion_id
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

  if (activeDb === db) {
    recalculateRankingsInDb();
  }

  const updatedRow = activeDb
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get(participant.id) as Record<string, unknown>;
  return {
    participant: mapParticipantRow(updatedRow),
    effectiveDelta,
    alreadyProcessed: false,
  };
}

// Helper para resolver o status sequencial das 4 missões principais para o participante ativo
function getParticipantMissionsFromDb(participant: ReturnType<typeof mapParticipantRow>) {
  if (participant.role === 'PARTICIPANT') {
    ensureParticipantFirstMissionUnlockedInDb(participant.id);
  }

  const baseMissionsRows = db
    .prepare(
      'SELECT * FROM missions WHERE sequence_order IS NOT NULL AND active = 1 ORDER BY sequence_order ASC'
    )
    .all() as Record<string, unknown>[];

  const pmRows = db
    .prepare(
      'SELECT * FROM participant_missions WHERE participant_id = ? ORDER BY sequence_order ASC'
    )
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
    const completeTx = findActiveTransactionByEventKeys(participant.id, [
      `COMPLETE:${participant.id}:${mId}`,
      `COMPLETE:${participant.id}:${mId}:POST_SIM_REV`,
    ]);

    if ((pm && String(pm.status) === 'Concluída') || completeTx) {
      completedTrackSeqs.add(`${trackKey}:${seq}`);
    }
  }

  const nowMs = Date.now();

  const officialMapped = baseMissionsRows.map((mRow) => {
    const m = mapMissionRow(mRow);
    const trackKey = String(mRow.track_id || 'default');
    const seq = Number(mRow.sequence_order);
    const pm = pmByMissionId.get(m.id);
    const isCompleted = completedTrackSeqs.has(`${trackKey}:${seq}`);

    let computedStatus: 'Disponível' | 'Em andamento' | 'Aguardando validação' | 'Concluída' | 'Bloqueada' = 'Disponível';
    if (isCompleted) {
      computedStatus = 'Concluída';
    } else if (seq > 1 && !completedTrackSeqs.has(`${trackKey}:${seq - 1}`)) {
      computedStatus = 'Bloqueada';
    } else if (isMissionBeforeAvailableFrom(mRow.available_from).blocked) {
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

    const isTimerEnabled = m.timerEnabled !== false;
    const durationSeconds = !isTimerEnabled
      ? 0
      : pm?.duration_seconds
      ? Number(pm.duration_seconds)
      : getMissionConfiguredDurationSeconds(m.id);
    const startedAtMs = isTimerEnabled && pm?.started_at_ms ? Number(pm.started_at_ms) : null;
    const submittedAtMs = pm?.submitted_at_ms ? Number(pm.submitted_at_ms) : null;
    const targetEndAtMs = !isTimerEnabled
      ? null
      : pm?.target_end_at_ms
      ? Number(pm.target_end_at_ms)
      : (startedAtMs ? startedAtMs + durationSeconds * 1000 : null);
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
      // Tempo congelado no momento do envio: espera pela aprovação não consome o cronômetro
      elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1000));
      remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      isExpired = remainingSeconds <= 0;
      potentialSpeedBonus = isExpired
        ? 0
        : Math.max(
            0,
            Math.min(missionMaxBonus, Math.round(missionMaxBonus * (remainingSeconds / durationSeconds)))
          );
    } else if (startedAtMs && targetEndAtMs) {
      elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1000));
      remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1000));
      isExpired = remainingSeconds <= 0;
      potentialSpeedBonus = isExpired
        ? 0
        : Math.max(
            0,
            Math.min(missionMaxBonus, Math.round(missionMaxBonus * (remainingSeconds / durationSeconds)))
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

  // Inclui missões extras ativas com exigência de evidência (sem interferir na sequência oficial)
  const extraEvidenceRows = db
    .prepare(
      'SELECT * FROM missions WHERE sequence_order IS NULL AND active = 1 AND requires_evidence = 1 ORDER BY rowid ASC'
    )
    .all() as Record<string, unknown>[];

  const extraMapped = extraEvidenceRows.map((mRow) => {
    const m = mapMissionRow(mRow);
    const pm = pmByMissionId.get(m.id);
    const subRow = db
      .prepare(
        'SELECT status FROM mission_completions WHERE participant_id = ? AND mission_id = ? ORDER BY rowid DESC LIMIT 1'
      )
      .get(participant.id, m.id) as { status: string } | undefined;

    let computedStatus: ReturnType<typeof mapMissionRow>['status'] = 'Disponível';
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

// Helper transacional atômico para concluir missão sequencial (+180 pts) e desbloquear a próxima (+20 pts)
function completeSequentialMissionInSql(params: {
  participantId: string;
  missionId: string;
  sourceType: 'Missão' | 'QR Code';
  qrCodeRow?: ReturnType<typeof mapQRCodeRow>;
  useExistingTransaction?: boolean;
  targetDb?: DatabaseSync;
  sourceCompletionId?: string;
}) {
  const activeDb = params.targetDb || db;
  const manageTx = !params.useExistingTransaction;
  const rollbackIfManaged = () => {
    if (!manageTx) return;
    try {
      activeDb.exec('ROLLBACK;');
    } catch {
      // transação já encerrada
    }
  };

  if (manageTx) {
    activeDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  }
  try {
    const eligibility = assertParticipantEligibleForCompetition(activeDb, params.participantId);
    if (!eligibility.ok) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: eligibility.httpStatus,
        status: 'PARTICIPANT_DISQUALIFIED' as const,
        message: eligibility.error,
      };
    }

    if (activeDb === db) {
      ensureParticipantFirstMissionUnlockedInDb(params.participantId);
    }

    const missionRow = activeDb
      .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .get(params.missionId) as Record<string, unknown> | undefined;

    if (!missionRow) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 404,
        status: 'INVALID_MISSION' as const,
        message: 'Missão não encontrada no banco SQLite.',
      };
    }

    const mission = mapMissionRow(missionRow);
    const seqOrder =
      missionRow.sequence_order !== null && missionRow.sequence_order !== undefined
        ? Number(missionRow.sequence_order)
        : null;

    if (!mission.active || seqOrder === null) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 400,
        status: 'INVALID_MISSION' as const,
        message: `A missão "${mission.title}" não faz parte da trilha ativa no momento.`,
      };
    }

    const baseCompleteEventKey = `COMPLETE:${params.participantId}:${mission.id}`;
    const completeEventKey = resolveNextIdempotentEventKey(
      params.participantId,
      baseCompleteEventKey
    );
    const existingCompleteTx = findActiveTransactionByEventKeys(params.participantId, [
      baseCompleteEventKey,
      `${baseCompleteEventKey}:POST_SIM_REV`,
    ]);

    const pmRow = activeDb
      .prepare(
        'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(params.participantId, mission.id) as Record<string, unknown> | undefined;

    if (existingCompleteTx || (pmRow && String(pmRow.status) === 'Concluída')) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 409,
        status: 'ALREADY_USED' as const,
        alreadyUsed: true,
        alreadyCompleted: true,
        message: `A missão "${mission.title}" já foi concluída anteriormente e seus pontos já foram creditados.`,
      };
    }

    // Verifica bloqueio sequencial estrito dentro da mesma trilha: Missão N exige Missão N-1 concluída pelo participante
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
    if (seqOrder > 1) {
      const prevMissionRow = activeDb
        .prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        )
        .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

      if (prevMissionRow) {
        const prevCompleteTx = findActiveTransactionByEventKeys(params.participantId, [
          `COMPLETE:${params.participantId}:${prevMissionRow.id}`,
          `COMPLETE:${params.participantId}:${prevMissionRow.id}:POST_SIM_REV`,
        ]);
        const prevPm = activeDb
          .prepare(
            'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(params.participantId, prevMissionRow.id) as { status: string } | undefined;

        const isPrevCompleted =
          Boolean(prevCompleteTx) || (prevPm && String(prevPm.status) === 'Concluída');

        if (!isPrevCompleted) {
          rollbackIfManaged();
          return {
            ok: false,
            httpStatus: 403,
            status: 'MISSION_LOCKED' as const,
            message: `Bloqueio sequencial: conclua primeiro a Missão 0${seqOrder - 1} ("${prevMissionRow.title}") antes de realizar a Missão 0${seqOrder}.`,
          };
        }
      }
    }

    // Se veio de leitura de QR Code, registra em qr_scans e incrementa contador
    if (params.qrCodeRow) {
      const existingScan = activeDb
        .prepare(
          'SELECT id FROM qr_scans WHERE qr_code_id = ? AND participant_id = ? LIMIT 1'
        )
        .get(params.qrCodeRow.id, params.participantId) as { id: string } | undefined;

      if (existingScan) {
        rollbackIfManaged();
        return {
          ok: false,
          httpStatus: 409,
          status: 'ALREADY_USED' as const,
          alreadyUsed: true,
          alreadyCompleted: true,
          message: `Código ${params.qrCodeRow.code} já utilizado! Você já concluiu a missão "${mission.title}".`,
        };
      }

      activeDb.prepare('UPDATE qr_codes SET scans_count = scans_count + 1 WHERE id = ?').run(
        params.qrCodeRow.id
      );
      activeDb.prepare(
        'INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at) VALUES (?, ?, ?, ?)'
      ).run(
        `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        params.qrCodeRow.id,
        params.participantId,
        new Date().toISOString()
      );
    }

    const nowMs = Date.now();
    const completionSourceTitle = params.qrCodeRow
      ? `Conclusão (${params.qrCodeRow.code}): ${mission.title}`
      : `Conclusão: ${mission.title}`;

    const rawUnlock = missionRow.unlock_points;
    const rawCompletion = missionRow.completion_points;
    const rawBonus = missionRow.max_speed_bonus;

    if (
      rawUnlock === null || rawUnlock === undefined ||
      rawCompletion === null || rawCompletion === undefined ||
      rawBonus === null || rawBonus === undefined ||
      !Number.isInteger(Number(rawUnlock)) || Number(rawUnlock) < 0 ||
      !Number.isInteger(Number(rawCompletion)) || Number(rawCompletion) <= 0 ||
      !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0
    ) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 500,
        status: 'INVALID_CIRCUIT_SCORING' as const,
        message: `Erro contábil: a missão oficial "${mission.title}" (ID: ${mission.id}) não possui valores dinâmicos válidos de pontuação no banco (unlock: ${missionRow.unlock_points}, completion: ${missionRow.completion_points}, bonus: ${missionRow.max_speed_bonus}). Operação abortada e revertida integralmente.`,
      };
    }

    const missionUnlockPoints = Number(rawUnlock);
    const missionCompletionPoints = Number(rawCompletion);
    const missionMaxSpeedBonus = Number(rawBonus);

    const missionTimerEnabled =
      missionRow.timer_enabled === undefined || missionRow.timer_enabled === null
        ? true
        : Boolean(missionRow.timer_enabled);
    const startedAtMs = missionTimerEnabled && pmRow?.started_at_ms ? Number(pmRow.started_at_ms) : null;
    const submittedAtMs = pmRow?.submitted_at_ms ? Number(pmRow.submitted_at_ms) : null;
    const durationSeconds = !missionTimerEnabled
      ? 0
      : pmRow?.duration_seconds
      ? Number(pmRow.duration_seconds)
      : getMissionConfiguredDurationSeconds(mission.id);

    let elapsedSeconds = 0;
    let speedBonus = 0;

    if (missionTimerEnabled && startedAtMs && missionMaxSpeedBonus > 0) {
      // Se a evidência foi submetida antes da aprovação administrativa, usa submittedAtMs
      // para que o tempo de espera na fila de validação nunca penalize o participante.
      const effectiveEndMs = submittedAtMs ?? nowMs;
      elapsedSeconds = Math.max(0, Math.round((effectiveEndMs - startedAtMs) / 1000));
      const remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      if (remainingSeconds > 0 && durationSeconds > 0) {
        speedBonus = Math.round(missionMaxSpeedBonus * (remainingSeconds / durationSeconds));
        speedBonus = Math.max(0, Math.min(missionMaxSpeedBonus, speedBonus));
      }
    }

    // Regra definitiva: os pontos de desbloqueio (unlock_points) de CADA missão são creditados
    // exclusivamente na conclusão da própria missão, vinculados a source_completion_id.
    // Se já houver um crédito histórico ativo de desbloqueio (retrocompatibilidade), não duplica.
    let awardedUnlockPoints = 0;
    let newlyCreditedUnlockPoints = 0;
    {
      const legacyUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK:${params.participantId}:${mission.id}`,
          `UNLOCK:${params.participantId}:${mission.id}:POST_SIM_REV`,
        ],
        activeDb
      );
      const reversalTx = activeDb
        .prepare('SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1')
        .get(`REVERSAL:${params.participantId}:${mission.id}`) as { id: string } | undefined;
      const validatedUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`,
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}:POST_SIM_REV`,
        ],
        activeDb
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
          activeDb
        );

        const unlockCredit = creditPointsInSql({
          participantId: params.participantId,
          pointsDelta: missionUnlockPoints,
          sourceType: 'Missão',
          sourceTitle: `Desbloqueio: ${mission.title}`,
          incrementMissionCount: false,
          eventKey: unlockEventKey,
          missionId: mission.id,
          sourceCompletionId: params.sourceCompletionId,
          targetDb: activeDb,
        });
        newlyCreditedUnlockPoints = unlockCredit?.effectiveDelta ?? 0;
        awardedUnlockPoints = newlyCreditedUnlockPoints;
      } else {
        awardedUnlockPoints = validatedUnlockTx
          ? Number(validatedUnlockTx.points_delta)
          : Number(legacyUnlockTx?.points_delta || missionUnlockPoints);
      }
    }

    // 1. Concede pontos dinâmicos pela conclusão válida da missão
    const completionCredit = creditPointsInSql({
      participantId: params.participantId,
      pointsDelta: missionCompletionPoints,
      sourceType: params.sourceType,
      sourceTitle: completionSourceTitle,
      visitedStartupId: mission.startupId,
      incrementMissionCount: true,
      eventKey: completeEventKey,
      missionId: mission.id,
      sourceCompletionId: params.sourceCompletionId,
      targetDb: activeDb,
    });

    const awardedCompletionPoints = completionCredit?.effectiveDelta ?? 0;

    // 1.5 Concede bônus de velocidade proporcional dinâmico (Etapa 3)
    let awardedSpeedBonus = 0;
    if (speedBonus > 0) {
      const speedBonusEventKey = resolveNextIdempotentEventKey(
        params.participantId,
        `SPEED_BONUS:${params.participantId}:${mission.id}`
      );
      const bonusCredit = creditPointsInSql({
        participantId: params.participantId,
        pointsDelta: speedBonus,
        sourceType: 'Missão',
        sourceTitle: `Bônus de Velocidade (+${speedBonus} pts): ${mission.title}`,
        incrementMissionCount: false,
        eventKey: speedBonusEventKey,
        missionId: mission.id,
        sourceCompletionId: params.sourceCompletionId,
        targetDb: activeDb,
      });
      awardedSpeedBonus = bonusCredit?.effectiveDelta ?? 0;
    }

    activeDb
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

    // 2. Desbloqueia funcionalmente a próxima missão na sequência (se houver) SEM crédito antecipado.
    // Os unlock_points da próxima missão serão creditados exclusivamente quando ela própria for concluída.
    let nextMissionUnlockedTitle: string | null = null;
    const awardedNextUnlockPoints = 0;

    const nextMissionRow = activeDb
      .prepare(
        "SELECT * FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      )
      .get(missionTrackKey, seqOrder + 1) as Record<string, unknown> | undefined;

    if (nextMissionRow) {
      const nextMissionId = String(nextMissionRow.id);
      const nextMissionTitle = String(nextMissionRow.title);
      const rawNextUnlock = nextMissionRow.unlock_points;

      if (
        rawNextUnlock === null || rawNextUnlock === undefined ||
        !Number.isInteger(Number(rawNextUnlock)) || Number(rawNextUnlock) < 0
      ) {
        rollbackIfManaged();
        return {
          ok: false,
          httpStatus: 500,
          status: 'INVALID_CIRCUIT_SCORING' as const,
          message: `Erro contábil: a próxima missão oficial "${nextMissionTitle}" (ID: ${nextMissionId}) não possui pontuação dinâmica de desbloqueio válida no banco (unlock: ${nextMissionRow.unlock_points}). Operação abortada e revertida integralmente.`,
        };
      }

      nextMissionUnlockedTitle = nextMissionTitle;

      activeDb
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
        .run(
          `pm-${params.participantId}-${nextMissionId}`,
          params.participantId,
          nextMissionId,
          seqOrder + 1,
          nowMs
        );
    }

    if (manageTx) {
      activeDb.exec('COMMIT;');
    }

    const updatedParticipant = activeDb
      .prepare('SELECT * FROM participants WHERE id = ?')
      .get(params.participantId) as Record<string, unknown>;

    const totalMissionPoints =
      newlyCreditedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;
    const bonusMsg =
      awardedSpeedBonus > 0
        ? ` com Bônus de Velocidade (+${awardedSpeedBonus} pts)! Total na missão: ${totalMissionPoints} pts.`
        : ' (sem bônus de velocidade adicional).';
    const unlockMsg = nextMissionUnlockedTitle
      ? ` Próxima missão "${nextMissionUnlockedTitle}" desbloqueada automaticamente!`
      : ' Você concluiu todas as missões desta etapa!';

    return {
      ok: true,
      httpStatus: 200,
      status: 'VALIDATED' as const,
      missionId: mission.id,
      missionTitle: mission.title,
      completionPointsAwarded: awardedCompletionPoints,
      speedBonusAwarded: awardedSpeedBonus,
      unlockPointsAwarded: awardedNextUnlockPoints,
      initialUnlockPointsAwarded: newlyCreditedUnlockPoints,
      missionPointsAwarded: totalMissionPoints,
      pointsAwarded: totalMissionPoints,
      nextMissionUnlocked: nextMissionUnlockedTitle,
      participant: mapParticipantRow(updatedParticipant),
      message: `Missão "${mission.title}" concluída (+${awardedCompletionPoints} pts)${
        newlyCreditedUnlockPoints > 0 ? ` +${newlyCreditedUnlockPoints} pts de desbloqueio` : ''
      }${bonusMsg}${unlockMsg}`,
    };
  } catch (err) {
    rollbackIfManaged();
    const errMsg = String((err as Error)?.message || '');
    if (errMsg.includes('UNIQUE constraint failed')) {
      return {
        ok: false,
        httpStatus: 409,
        status: 'ALREADY_USED' as const,
        alreadyUsed: true,
        alreadyCompleted: true,
        message: 'Esta operação já foi registrada anteriormente (proteção contra duplicidade).',
      };
    }
    throw err;
  }
}

// ============================================================================
// HOMOLOGAÇÃO DE VENCEDORES (GERAL E DIÁRIO) E CONCLUSÃO DE MISSÃO EXTRA ATÔMICA
// ============================================================================

function completeExtraMissionInExistingTx(params: {
  targetDb: DatabaseSync;
  participantId: string;
  missionRow: Record<string, unknown>;
  sourceCompletionId: string;
  nowMs: number;
}): { ok: true; pointsAwarded: number } | { ok: false; httpStatus: number; error: string } {
  const { targetDb, participantId, missionRow, sourceCompletionId, nowMs } = params;
  const missionId = String(missionRow.id);
  const missionTitle = String(missionRow.title || 'Missão Extra');
  const nowIso = new Date(nowMs).toISOString();

  const participantRow = targetDb
    .prepare(
      'SELECT id, name, status, points, completed_missions_count, visited_startups_json FROM participants WHERE id = ? LIMIT 1'
    )
    .get(participantId) as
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
    return { ok: false, httpStatus: 404, error: 'Participante não encontrado para conclusão.' };
  }
  if (String(participantRow.status) === 'Desclassificado') {
    return {
      ok: false,
      httpStatus: 403,
      error: 'Participante desclassificado não pode acumular pontos competitivos.',
    };
  }

  const baseEventKey = `COMPLETE:${participantId}:${missionId}`;
  const existingTx = findActiveTransactionByEventKeys(participantId, [
    baseEventKey,
    `${baseEventKey}:POST_SIM_REV`,
  ]);

  const prevPoints = Number(participantRow.points || 0);
  const requestedPts = Math.max(0, Math.trunc(Number(missionRow.points || 0)));
  const reservation = calculateParticipantReservedPoints(participantId);
  const maxAllowedByReserve = Math.max(0, reservation.freeMargin);
  const pointsDelta = existingTx
    ? 0
    : Math.max(0, Math.min(requestedPts, maxAllowedByReserve, MAX_PARTICIPANT_POINTS - prevPoints));
  const newPoints = prevPoints + pointsDelta;

  const existingPm = targetDb
    .prepare(
      'SELECT id FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
    )
    .get(participantId, missionId) as { id: string } | undefined;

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
        `pm-${participantId}-${missionId}`,
        participantId,
        missionId,
        nowMs,
        nowMs,
        pointsDelta,
        pointsDelta
      );
  }

  if (pointsDelta > 0) {
    const eventKey = resolveNextIdempotentEventKey(participantId, baseEventKey);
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
      .run(newPoints, JSON.stringify(visitedList), participantId);

    targetDb
      .prepare(
        `INSERT INTO points_transactions (
           id, participant_id, participant_name, source_type, source_title,
           points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key, mission_id, source_completion_id
         ) VALUES (?, ?, ?, 'Missão', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `tx-${nowMs}-${Math.floor(Math.random() * 10000)}`,
        participantId,
        participantRow.name,
        `Missão Extra: ${missionTitle}`,
        pointsDelta,
        prevPoints,
        newPoints,
        nowIso,
        nowMs,
        eventKey,
        missionId,
        sourceCompletionId
      );
  }

  return { ok: true, pointsAwarded: pointsDelta };
}

function computeHomologationSnapshot(
  targetDb: DatabaseSync,
  scope: 'GERAL' | 'DIARIO',
  eventDate: string | null
) {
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
      scope,
      eventDate: null,
      leader,
      evidenceSummary,
      dataFingerprint,
    };
  }

  // Escopo DIARIO (independente por dia oficial)
  const dayConfig = DAILY_AWARD_DAYS.find((d) => d.eventDate === eventDate);
  if (!dayConfig) {
    return {
      scope,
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

  // Evidências do líder referentes às missões que pontuaram naquele dia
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
    scope,
    eventDate: dayConfig.eventDate,
    leader,
    evidenceSummary,
    dataFingerprint,
  };
}

/**
 * Revalida de forma independente todas as homologações ativas ('Homologado').
 * Invalida SOMENTE aquelas cujo data_fingerprint efetivamente mudou, preservando o histórico.
 */
function revalidateActiveHomologationsInDb(targetDb: DatabaseSync, triggerReason: string): number {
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
    const currentSnapshot = computeHomologationSnapshot(targetDb, scope, eventDate);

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
      invalidatedCount++;
    }
  }

  return invalidatedCount;
}

// ============================================================================
// 1. HEALTH & BOOTSTRAP — registrados em `server/http/migratedRoutes.ts` (Etapa 3.7)
// ============================================================================

// ============================================================================
// ROTAS MIGRADAS DUAL-DRIVER (ETAPAS 3.2, 3.3, 3.4A/B/C, 3.5, 3.6 e 3.7)
// Registradas via módulo compartilhado `server/http/migratedRoutes.ts`
// ============================================================================
registerMigratedRoutes(app, {
  getAuthRepo: () => getAuthRepository(),
  getCatalogAdminRepo: () => getCatalogAdminRepository(),
  getMissionEngineRepo: () => getMissionEngineRepository(),
  getEvidenceValidationRepo: () =>
    getEvidenceValidationRepository(process.env, {
      onPostMutation: (reason) => revalidateActiveHomologationsInDb(db, reason),
    }),
  getRankingHomologationRepo: () => getRankingHomologationRepository(),
  getParticipantsBootstrapRepo: () => getParticipantsBootstrapRepository(),
  authMiddlewares: { requireAuth, requireParticipant, requireAdmin },
  loginRateLimiter,
  adminLoginRateLimiter,
  registerRateLimiter,
  recoverPasswordRateLimiter,
  evidenceUploadRateLimiter,
  onSqliteLoginRefresh: () => {
    if (isSqliteDriver()) {
      recalculateRankingsInDb();
    }
  },
});

export function normalizeAndValidateBrazilianPhone(raw: unknown):
  | { ok: true; normalized: string }
  | { ok: false; code: 'PHONE_REQUIRED' | 'INVALID_PHONE'; error: string } {
  const rawStr = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
  let digits = rawStr.replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  if (!digits) {
    return {
      ok: false,
      code: 'PHONE_REQUIRED',
      error: 'Informe seu telefone ou WhatsApp com DDD.',
    };
  }
  if (digits.length !== 10 && digits.length !== 11) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Informe um telefone brasileiro válido com DDD (10 dígitos para fixo ou 11 para celular).',
    };
  }
  if (/^(\d)\1+$/.test(digits)) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Número de telefone inválido.',
    };
  }
  if (!VALID_BRAZILIAN_DDDS.has(digits.slice(0, 2))) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'DDD inválido. Informe um DDD brasileiro válido.',
    };
  }
  if (digits.length === 11 && digits[2] !== '9') {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Números de celular com 11 dígitos devem começar com 9 após o DDD.',
    };
  }
  if (digits.length === 10 && !/[2-5]/.test(digits[2])) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Número de telefone fixo inválido após o DDD.',
    };
  }
  return { ok: true, normalized: digits };
}

export function registerParticipantInDb(
  targetDb: typeof db,
  payload: {
    name?: string;
    email?: string;
    phone?: string;
    password?: string;
    role?: string;
    privacyNoticeAccepted?: boolean;
    privacyNoticeVersion?: string;
  },
  hooks?: {
    onAfterInsert?: (participantId: string) => void;
    createSession?: (params: { userId: string; email: string; role: 'PARTICIPANT' }) => {
      token: string;
      expiresAt: number;
    };
  }
):
  | {
      ok: true;
      httpStatus: 201;
      token?: string;
      expiresAt?: number;
      user: ReturnType<typeof mapParticipantRow>;
      message: string;
    }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      error: string;
    } {
  const { name, email, phone, password, role, privacyNoticeAccepted, privacyNoticeVersion } = payload;

  // Bloqueia tentativa de criar conta já como ADMIN via endpoint de cadastro
  if (role && String(role).toUpperCase() === 'ADMIN') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'PRIVILEGE_ESCALATION_BLOCKED',
      error:
        'Operação bloqueada (HTTP 403): não é permitido atribuir papel ADMIN pelo cadastro de participantes.',
    };
  }

  // Validação obrigatória de ciência do Aviso de Privacidade no cadastro (backend)
  const privacyCheck = validatePrivacyNoticeAcceptance({
    privacyNoticeAccepted,
    privacyNoticeVersion,
  });
  if (!privacyCheck.ok) {
    return privacyCheck;
  }

  const effectivePrivacyVersion = privacyCheck.version;
  const privacyNoticeAcceptedAt = privacyCheck.acceptedAt;

  // Validação obrigatória de telefone brasileiro (backend)
  const phoneCheck = normalizeAndValidateBrazilianPhone(phone);
  if (!phoneCheck.ok) {
    return {
      ok: false,
      httpStatus: 400,
      code: phoneCheck.code,
      error: phoneCheck.error,
    };
  }
  const normalizedPhone = phoneCheck.normalized;

  const cleanName = (name || 'Participante Summit').trim();
  const cleanEmail = (email || `visitante.${Date.now()}@summit2026.br`).trim().toLowerCase();
  const nickname = cleanName.split(/\s+/)[0];
  const initials = cleanName
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const passwordHash = password ? hashPassword(password) : hashPassword(crypto.randomUUID());
  const newId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowStr = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // BEGIN IMMEDIATE serializa verificações e inserções concorrentes no SQLite
  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const existing = targetDb
      .prepare('SELECT id FROM participants WHERE LOWER(email) = ? LIMIT 1')
      .get(cleanEmail) as { id: string } | undefined;

    if (existing) {
      targetDb.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 409,
        code: 'EMAIL_ALREADY_REGISTERED',
        error: 'Este e-mail já possui cadastro. Faça login para acessar sua conta.',
      };
    }

    targetDb
      .prepare("UPDATE participants SET is_current_session = 0 WHERE UPPER(role) = 'PARTICIPANT'")
      .run();
    targetDb
      .prepare(`
        INSERT INTO participants (
          id, name, nickname, email, phone, password_hash, role, avatar, points, ranking_position,
          completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session,
          privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
        ) VALUES (?, ?, ?, ?, ?, ?, 'PARTICIPANT', ?, 0, 1, 0, '[]', ?, 'Ativo', 1, 1, 0, 1, 1, ?, ?)
      `)
      .run(
        newId,
        cleanName,
        nickname,
        cleanEmail,
        normalizedPhone,
        passwordHash,
        initials || 'PS',
        nowStr,
        privacyNoticeAcceptedAt,
        effectivePrivacyVersion
      );

    if (hooks?.onAfterInsert) {
      hooks.onAfterInsert(newId);
    }

    targetDb.exec('COMMIT;');
  } catch (err: unknown) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch (_) {
      // transação já revertida
    }
    const errMsg = err instanceof Error ? err.message : String(err);
    if (errMsg.includes('UNIQUE constraint failed') && errMsg.includes('email')) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'EMAIL_ALREADY_REGISTERED',
        error: 'Este e-mail já possui cadastro. Faça login para acessar sua conta.',
      };
    }
    throw err;
  }

  const createdRow = targetDb
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get(newId) as Record<string, unknown>;
  const user = mapParticipantRow(createdRow);
  const sessionToken = hooks?.createSession
    ? hooks.createSession({
        userId: user.id,
        email: user.email,
        role: 'PARTICIPANT',
      })
    : undefined;

  return {
    ok: true,
    httpStatus: 201,
    token: sessionToken?.token,
    expiresAt: sessionToken?.expiresAt,
    user,
    message: 'Cadastro gravado com sucesso no banco de dados SQLite!',
  };
}

// Rotas /api/auth/register, /api/auth/recover-password, /api/participants e /api/participants/me
// registradas em `server/http/migratedRoutes.ts` (Etapa 3.7).

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

function computeInitialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function updateParticipantProfileInDb(
  targetDb: typeof db,
  participantId: string,
  rawBody: Record<string, unknown>,
  options?: { allowAdminFields?: boolean }
):
  | { ok: true; participant: ReturnType<typeof mapParticipantRow>; passwordChanged: boolean; message: string }
  | { ok: false; httpStatus: number; code: string; error: string } {
  // Bloqueia tentativa de alterar outro participante pelo payload
  if (
    (rawBody.id !== undefined && String(rawBody.id) !== participantId) ||
    (rawBody.participantId !== undefined && String(rawBody.participantId) !== participantId)
  ) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'FORBIDDEN_OTHER_PARTICIPANT',
      error: 'Operação bloqueada (HTTP 403): você só pode atualizar os seus próprios dados cadastrais.',
    };
  }

  // Bloqueia explicitamente alteração de privilégios, pontos, missões ou campos administrativos
  if (
    !options?.allowAdminFields &&
    (rawBody.role !== undefined ||
      rawBody.isAdmin !== undefined ||
      rawBody.permissions !== undefined ||
      rawBody.points !== undefined ||
      rawBody.completedMissionsCount !== undefined ||
      rawBody.completed_missions_count !== undefined ||
      rawBody.rankingPosition !== undefined ||
      rawBody.ranking_position !== undefined ||
      rawBody.status !== undefined ||
      rawBody.visitedStartupsIds !== undefined)
  ) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'PROTECTED_FIELD_MUTATION_BLOCKED',
      error:
        'Operação bloqueada (HTTP 403): não é permitido alterar papel, permissões, pontuação ou progresso por esta rota.',
    };
  }

  const currentRow = targetDb
    .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
    .get(participantId) as Record<string, unknown> | undefined;

  if (!currentRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'PARTICIPANT_NOT_FOUND',
      error: 'Participante não encontrado.',
    };
  }

  const current = mapParticipantRow(currentRow);

  // 1. Validação de Nome
  const rawName = rawBody.name !== undefined ? String(rawBody.name).trim() : current.name;
  if (!rawName || rawName.length < 2) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_NAME',
      error: 'Informe um nome completo válido (mínimo 2 caracteres).',
    };
  }

  // 2. Validação de E-mail + Unicidade
  const rawEmail =
    rawBody.email !== undefined ? String(rawBody.email).trim().toLowerCase() : current.email.toLowerCase();
  if (!rawEmail || !EMAIL_VALIDATION_REGEX.test(rawEmail)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_EMAIL',
      error: 'Informe um endereço de e-mail válido.',
    };
  }

  const emailOwner = targetDb
    .prepare('SELECT id FROM participants WHERE LOWER(email) = ? AND id != ? LIMIT 1')
    .get(rawEmail, participantId) as { id: string } | undefined;

  if (emailOwner) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'EMAIL_ALREADY_IN_USE',
      error: 'Este e-mail já está cadastrado para outro participante.',
    };
  }

  // 2.5. Validação de Telefone (quando enviado)
  let nextPhone: string | null = current.phone ?? null;
  if (rawBody.phone !== undefined) {
    const phoneCheck = normalizeAndValidateBrazilianPhone(rawBody.phone);
    if (!phoneCheck.ok) {
      return {
        ok: false,
        httpStatus: 400,
        code: phoneCheck.code,
        error: phoneCheck.error,
      };
    }
    nextPhone = phoneCheck.normalized;
  }

  // 3. Validação opcional de Senha
  const currentPassword =
    typeof rawBody.currentPassword === 'string' ? rawBody.currentPassword : '';
  const newPassword = typeof rawBody.newPassword === 'string' ? rawBody.newPassword : '';
  const confirmNewPassword =
    typeof rawBody.confirmNewPassword === 'string' ? rawBody.confirmNewPassword : '';

  const wantsPasswordChange = Boolean(currentPassword || newPassword || confirmNewPassword);
  let nextPasswordHash: string | null = null;

  if (wantsPasswordChange) {
    if (!currentPassword) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'CURRENT_PASSWORD_REQUIRED',
        error: 'Informe sua senha atual para definir uma nova senha.',
      };
    }
    if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'WEAK_PASSWORD',
        error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      };
    }
    if (newPassword !== confirmNewPassword) {
      return {
        ok: false,
        httpStatus: 400,
        code: 'PASSWORD_MISMATCH',
        error: 'A nova senha e a confirmação não coincidem.',
      };
    }

    const storedHash = currentRow.password_hash ? String(currentRow.password_hash) : null;
    if (!verifyPassword(currentPassword, storedHash)) {
      return {
        ok: false,
        httpStatus: 401,
        code: 'INVALID_CURRENT_PASSWORD',
        error: 'A senha atual informada está incorreta.',
      };
    }

    nextPasswordHash = hashPassword(newPassword);
  }

  const nextNickname =
    rawBody.nickname !== undefined && String(rawBody.nickname).trim().length > 0
      ? String(rawBody.nickname).trim()
      : rawName.split(/\s+/)[0];
  const nextAvatar = computeInitialsFromName(rawName);

  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    if (nextPasswordHash) {
      targetDb
        .prepare(
          'UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ?, password_hash = ? WHERE id = ?'
        )
        .run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, nextPasswordHash, participantId);
    } else {
      targetDb
        .prepare('UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ? WHERE id = ?')
        .run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, participantId);
    }

    if (rawEmail !== current.email.toLowerCase()) {
      targetDb
        .prepare('UPDATE auth_sessions SET user_email = ? WHERE user_id = ? AND revoked = 0')
        .run(rawEmail, participantId);
    }

    targetDb.exec('COMMIT;');
  } catch (err) {
    targetDb.exec('ROLLBACK;');
    throw err;
  }

  const updatedRow = targetDb
    .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
    .get(participantId) as Record<string, unknown>;

  return {
    ok: true,
    participant: mapParticipantRow(updatedRow),
    passwordChanged: Boolean(nextPasswordHash),
    message: nextPasswordHash
      ? 'Dados cadastrais e senha atualizados com sucesso.'
      : 'Dados cadastrais atualizados com sucesso.',
  };
}

// Rotas PUT /api/participants/me, GET/PUT /api/participants/me/image-consent,
// PATCH /api/participants/:id/role e PATCH /api/participants/:id/status
// registradas em `server/http/migratedRoutes.ts` (Etapa 3.7).

export function resetParticipantPasswordInDb(
  targetDb: typeof db,
  params: {
    adminId: string;
    participantId: string;
    newPassword: unknown;
    confirmPassword: unknown;
  }
):
  | {
      ok: true;
      httpStatus: 200;
      participantId: string;
      sessionsRevoked: number;
      updatedAt: string;
      message: string;
    }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      error: string;
    } {
  const newPassword = typeof params.newPassword === 'string' ? params.newPassword : '';
  const confirmPassword = typeof params.confirmPassword === 'string' ? params.confirmPassword : '';

  if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'WEAK_PASSWORD',
      error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    };
  }

  if (newPassword !== confirmPassword) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'PASSWORD_MISMATCH',
      error: 'A nova senha e a confirmação não coincidem.',
    };
  }

  const targetRow = targetDb
    .prepare('SELECT id, role FROM participants WHERE id = ? LIMIT 1')
    .get(params.participantId) as { id: string; role: string } | undefined;

  if (!targetRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'PARTICIPANT_NOT_FOUND',
      error: 'Participante não encontrado.',
    };
  }

  if (String(targetRow.role || '').toUpperCase() !== 'PARTICIPANT') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'ADMIN_PASSWORD_RESET_FORBIDDEN',
      error: 'Operação negada: não é permitido redefinir senha de contas administrativas por este endpoint.',
    };
  }

  const nextPasswordHash = hashPassword(newPassword);
  const updatedAt = new Date().toISOString();
  let sessionsRevoked = 0;

  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const updateRes = targetDb
      .prepare("UPDATE participants SET password_hash = ? WHERE id = ? AND UPPER(role) = 'PARTICIPANT'")
      .run(nextPasswordHash, targetRow.id);

    if (Number(updateRes.changes) !== 1) {
      throw new Error('PARTICIPANT_PASSWORD_UPDATE_FAILED');
    }

    const revokeRes = targetDb
      .prepare('UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?')
      .run(targetRow.id);
    sessionsRevoked = Number(revokeRes.changes || 0);

    targetDb.exec('COMMIT;');
  } catch (err) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // transação já revertida
    }
    throw err;
  }

  console.log(
    `[AdminAudit] Redefinição administrativa de senha executada: adminId=${params.adminId} targetParticipantId=${targetRow.id} sessionsRevoked=${sessionsRevoked} timestamp=${updatedAt}`
  );

  return {
    ok: true,
    httpStatus: 200,
    participantId: targetRow.id,
    sessionsRevoked,
    updatedAt,
    message: 'Senha do participante redefinida com sucesso e sessões anteriores revogadas.',
  };
}

// Rotas /api/participants/:id/reset-password, /api/startups*, /api/missions (GET/POST/PUT)
// registradas em `server/http/migratedRoutes.ts` (Etapas 3.2, 3.3 e 3.4A).

// Helper centralizado para iniciar a missão com controle de cronômetro e idempotência
function startMissionForParticipant(participantId: string, missionId: string) {
  db.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const eligibility = assertParticipantEligibleForCompetition(db, participantId);
    if (!eligibility.ok) {
      db.exec('ROLLBACK;');
      return {
        ok: false as const,
        httpStatus: eligibility.httpStatus,
        errorCode: eligibility.code,
        error: eligibility.error,
      };
    }

    ensureParticipantFirstMissionUnlockedInDb(participantId);

    const missionRow = db
      .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .get(missionId) as Record<string, unknown> | undefined;

    if (!missionRow || !missionRow.active || missionRow.sequence_order === null) {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 404,
        errorCode: 'MISSION_NOT_FOUND',
        error: 'Missão não encontrada ou inativa.',
      };
    }

    const seqOrder = Number(missionRow.sequence_order);
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';

    // Se for missão > 1 na mesma trilha, exige que a missão anterior da MESMA trilha esteja Concluída
    if (seqOrder > 1) {
      const prevMission = db
        .prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        )
        .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(participantId, [
          `COMPLETE:${participantId}:${prevMission.id}`,
          `COMPLETE:${participantId}:${prevMission.id}:POST_SIM_REV`,
        ]);
        const prevPm = db
          .prepare(
            'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(participantId, prevMission.id) as { status: string } | undefined;

        const isPrevCompleted =
          Boolean(prevCompleteTx) || (prevPm && String(prevPm.status) === 'Concluída');
        if (!isPrevCompleted) {
          db.exec('ROLLBACK;');
          return {
            ok: false,
            httpStatus: 403,
            errorCode: 'MISSION_LOCKED',
            error: `Missão bloqueada: conclua e aguarde a aprovação da Missão 0${seqOrder - 1} ("${prevMission.title}") para desbloquear esta missão.`,
          };
        }
      }
    }

    const nowMs = Date.now();

    // BLOQUEIO POR DATA/HORÁRIO DE LIBERAÇÃO (ex.: Check-in liberado apenas durante o workshop)
    const availabilityCheck = isMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
    if (availabilityCheck.blocked) {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 403,
        errorCode: 'MISSION_NOT_AVAILABLE_YET',
        error: `Esta missão estará disponível somente a partir do horário autorizado (${availabilityCheck.availableFromIso}).`,
      };
    }

    // Se a missão possui cronômetro desativado (timer_enabled = 0), não exige nem inicia contagem regressiva
    const isTimerEnabled =
      missionRow.timer_enabled === undefined || missionRow.timer_enabled === null
        ? true
        : Boolean(missionRow.timer_enabled);
    if (!isTimerEnabled) {
      db.exec('COMMIT;');
      return {
        ok: true as const,
        mission: {
          missionId,
          status: 'Disponível' as const,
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

    // CRONÔMETRO GLOBAL ÚNICO: impede iniciar outra missão enquanto existir uma missão em andamento (não expirada)
    const otherActivePm = db
      .prepare(`
        SELECT pm.mission_id, pm.target_end_at_ms, m.title
        FROM participant_missions pm
        INNER JOIN missions m ON m.id = pm.mission_id
        WHERE pm.participant_id = ?
          AND pm.status = 'Em andamento'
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
        db.exec('ROLLBACK;');
        return {
          ok: false,
          httpStatus: 409,
          errorCode: 'ACTIVE_TIMER_CONFLICT',
          error: `Você já possui uma missão em andamento ("${otherActivePm.title}"). Envie a evidência dela antes de iniciar outra missão.`,
        };
      }
    }

    const currentPm = db
      .prepare(
        'SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(participantId, missionId) as Record<string, unknown> | undefined;

    if (currentPm && String(currentPm.status) === 'Concluída') {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 409,
        errorCode: 'ALREADY_COMPLETED',
        error: 'Esta missão já foi concluída anteriormente.',
      };
    }

    if (currentPm && String(currentPm.status) === 'Aguardando validação') {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 409,
        errorCode: 'AWAITING_VALIDATION',
        error: 'Sua evidência já foi enviada e está aguardando análise administrativa.',
      };
    }

    const durationSeconds = currentPm?.duration_seconds
      ? Number(currentPm.duration_seconds)
      : getMissionConfiguredDurationSeconds(missionId);
    const targetEndAtMs = currentPm?.target_end_at_ms
      ? Number(currentPm.target_end_at_ms)
      : nowMs + durationSeconds * 1000;

    // Atualiza com COALESCE: se já foi iniciada, NÃO reinicia os timestamps nem a duração!
    db.prepare(`
      UPDATE participant_missions
      SET status = 'Em andamento',
          started_at_ms = COALESCE(started_at_ms, ?),
          duration_seconds = COALESCE(duration_seconds, ?),
          target_end_at_ms = COALESCE(target_end_at_ms, ?)
      WHERE participant_id = ? AND mission_id = ?
    `).run(nowMs, durationSeconds, targetEndAtMs, participantId, missionId);

    const updatedPm = db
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
      rawBonus === null || rawBonus === undefined ||
      !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0
    ) {
      db.exec('ROLLBACK;');
      return {
        ok: false,
        httpStatus: 500,
        errorCode: 'INVALID_CIRCUIT_SCORING',
        error: `Erro contábil: a missão oficial "${missionRow.title}" não possui max_speed_bonus dinâmico válido no banco.`,
      };
    }
    const missionMaxBonus = Number(rawBonus);

    const potentialSpeedBonus = isExpired
      ? 0
      : Math.max(
          0,
          Math.min(missionMaxBonus, Math.round(missionMaxBonus * (remainingSeconds / effectiveDurationSeconds)))
        );

    db.exec('COMMIT;');

    return {
      ok: true,
      httpStatus: 200,
      data: {
        success: true,
        missionId,
        status: 'Em andamento' as const,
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
    db.exec('ROLLBACK;');
    throw err;
  }
}

// Rotas /api/missions/:id/(start|timer|status|complete|toggle) e DELETE /api/missions/:id
// registradas em `server/http/migratedRoutes.ts` (Etapas 3.3 e 3.4A/B/C).

export function submitEvidenceUploadInDb(
  targetDb: typeof db,
  params: {
    participantId: string;
    participantName: string;
    missionId: string;
    buffer: Buffer;
    originalName: string;
    declaredMimeType: string;
    description?: string;
    storageDir?: string;
  }
):
  | { ok: true; httpStatus: 201; validation: ReturnType<typeof mapValidationRow> }
  | { ok: false; httpStatus: number; code: string; error: string } {
  const storageDir = params.storageDir || EVIDENCE_STORAGE_DIR;

  const missionRow = targetDb
    .prepare('SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1')
    .get(params.missionId) as Record<string, unknown> | undefined;

  if (!missionRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'MISSION_NOT_FOUND',
      error: 'Missão não encontrada ou inativa.',
    };
  }

  const uploadAvailCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
  if (uploadAvailCheck.blocked) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MISSION_NOT_AVAILABLE_YET',
      error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${uploadAvailCheck.availableFromIso}).`,
    };
  }

  if (!Boolean(missionRow.requires_evidence)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EVIDENCE_NOT_REQUIRED',
      error: 'Esta missão não exige o envio de evidência por arquivo.',
    };
  }

  const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
  if (requiredEvidenceCount > 1) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'MULTIPLE_EVIDENCE_REQUIRED',
      error: `Esta missão exige o envio de exatamente ${requiredEvidenceCount} imagens na mesma submissão.`,
    };
  }

  const rawEvType = String(missionRow.evidence_type || 'photo').toLowerCase();
  const validEvTypes: EvidenceRequirementType[] = [
    'photo',
    'print',
    'video',
    'photo_or_video',
    'text',
    'file',
    'both',
  ];
  const requiredType: EvidenceRequirementType = validEvTypes.includes(
    rawEvType as EvidenceRequirementType
  )
    ? (rawEvType as EvidenceRequirementType)
    : 'photo';

  if (requiredType === 'text') {
    return {
      ok: false,
      httpStatus: 400,
      code: 'TEXT_EVIDENCE_ONLY',
      error: 'Esta missão exige resposta em texto pela rota de submissão de texto.',
    };
  }

  const maxVideoSeconds =
    missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== undefined
      ? Number(missionRow.max_video_seconds)
      : null;

  const isOfficial =
    missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;

  // Valida pontuação dinâmica da missão oficial antes de aceitar arquivo
  let completionPoints = 0;
  if (isOfficial) {
    const rawComp = missionRow.completion_points;
    if (
      rawComp === null ||
      rawComp === undefined ||
      !Number.isInteger(Number(rawComp)) ||
      Number(rawComp) <= 0
    ) {
      return {
        ok: false,
        httpStatus: 500,
        code: 'INVALID_CIRCUIT_SCORING',
        error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
      };
    }
    completionPoints = Number(rawComp);
  } else {
    completionPoints = Number(missionRow.points || 0);
  }

  // Validação completa do arquivo no backend (extensão, MIME, magic bytes, tamanho, duração de vídeo)
  const fileCheck = validateAndDetectEvidenceFile({
    buffer: params.buffer,
    originalName: params.originalName,
    declaredMimeType: params.declaredMimeType,
    requiredType,
    maxVideoSeconds,
  });
  if (!fileCheck.ok) {
    return fileCheck;
  }

  // Grava arquivo em armazenamento privado com nome interno UUID seguro
  saveEvidenceFileToDisk(params.buffer, fileCheck.storedName, storageDir);

  const newId = `val-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const evidenceCode = `EV-${Date.now().toString().slice(-6)}`;
  const nowMs = Date.now();
  const nowStr = new Date(nowMs).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const description =
    (params.description || '').trim() || `Arquivo enviado: ${fileCheck.safeDisplayName}`;

  const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
  const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);

  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    // Verifica bloqueio sequencial dentro da mesma trilha (elimina TOCTOU)
    if (isOfficial && Number(missionRow.sequence_order) > 1) {
      const seqOrder = Number(missionRow.sequence_order);
      const prevMission = targetDb
        .prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        )
        .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMission.id}`,
            `COMPLETE:${params.participantId}:${prevMission.id}:POST_SIM_REV`,
          ],
          targetDb
        );
        const prevPm = targetDb
          .prepare(
            'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(params.participantId, prevMission.id) as { status: string } | undefined;

        if (!prevCompleteTx && (!prevPm || prevPm.status !== 'Concluída')) {
          targetDb.exec('ROLLBACK;');
          deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
          return {
            ok: false,
            httpStatus: 403,
            code: 'MISSION_LOCKED',
            error: `Bloqueio sequencial: conclua e aguarde a aprovação da Missão 0${seqOrder - 1} antes de enviar evidências desta missão.`,
          };
        }
      }
    }

    // Impede envio duplicado dentro da mesma transação (elimina TOCTOU)
    const existingCompleteTx = findActiveTransactionByEventKeys(
      params.participantId,
      [
        `COMPLETE:${params.participantId}:${params.missionId}`,
        `COMPLETE:${params.participantId}:${params.missionId}:POST_SIM_REV`,
      ],
      targetDb
    );
    const existingPm = targetDb
      .prepare(
        'SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(params.participantId, params.missionId) as
      | { status: string; started_at_ms: number | null; target_end_at_ms: number | null }
      | undefined;
    const existingSubmission = targetDb
      .prepare(
        "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
      )
      .get(params.participantId, params.missionId) as { id: string; status: string } | undefined;

    if (
      existingCompleteTx ||
      (existingPm && existingPm.status === 'Concluída') ||
      existingSubmission
    ) {
      targetDb.exec('ROLLBACK;');
      deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
      return {
        ok: false,
        httpStatus: 409,
        code: 'EVIDENCE_ALREADY_SUBMITTED',
        error:
          existingSubmission?.status === 'Pendente'
            ? 'Você já enviou uma evidência para esta missão e ela está aguardando validação.'
            : 'Esta missão já foi concluída e validada anteriormente.',
      };
    }

    // Cronômetro é critério exclusivo de bônus de velocidade (calculado em completeSequentialMissionInSql);
    // a expiração zera o bônus, mas não impede envio, conclusão ou desbloqueio.

    // Proteção contra duplicidade de arquivo via SHA-256
    // 1. Mesmo participante jamais pode reutilizar o mesmo arquivo em qualquer missão ativa
    const sameParticipantReuse = (targetDb
      .prepare(
        `SELECT id, mission_id, mission_title
         FROM mission_completions
         WHERE evidence_sha256 = ?
           AND participant_id = ?
           AND status IN ('Pendente', 'Aprovada')
         LIMIT 1`
      )
      .get(fileCheck.sha256, params.participantId) ||
      targetDb
        .prepare(
          `SELECT mc.id, mc.mission_id, mc.mission_title
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = ?
             AND mc.participant_id = ?
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`
        )
        .get(fileCheck.sha256, params.participantId)) as
      | { id: string; mission_id: string; mission_title: string }
      | undefined;

    if (sameParticipantReuse) {
      targetDb.exec('ROLLBACK;');
      deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
      return {
        ok: false,
        httpStatus: 409,
        code: 'DUPLICATE_EVIDENCE_FILE',
        error: `Este arquivo já foi utilizado por você na missão "${sameParticipantReuse.mission_title}". Envie uma evidência inédita.`,
      };
    }

    // 2. Outro participante usando o mesmo arquivo: bloqueado em todas as missões,
    // EXCETO quando allow_shared_evidence = 1 na MESMA missão (ex.: Trio de inovação)
    const otherParticipantReuse = (targetDb
      .prepare(
        `SELECT id, mission_id, mission_title, participant_id
         FROM mission_completions
         WHERE evidence_sha256 = ?
           AND participant_id != ?
           AND status IN ('Pendente', 'Aprovada')
         LIMIT 1`
      )
      .get(fileCheck.sha256, params.participantId) ||
      targetDb
        .prepare(
          `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = ?
             AND mc.participant_id != ?
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`
        )
        .get(fileCheck.sha256, params.participantId)) as
      | { id: string; mission_id: string; mission_title: string; participant_id: string }
      | undefined;

    if (otherParticipantReuse) {
      const isAllowedCollectivePhoto =
        allowSharedEvidence && otherParticipantReuse.mission_id === String(missionRow.id);
      if (!isAllowedCollectivePhoto) {
        targetDb.exec('ROLLBACK;');
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        return {
          ok: false,
          httpStatus: 409,
          code: 'DUPLICATE_EVIDENCE_FILE',
          error:
            'Este arquivo já foi enviado anteriormente em outra submissão. Utilize um registro inédito para esta missão.',
        };
      }
    }

    targetDb
      .prepare(`
        INSERT INTO mission_completions (
          id, participant_id, participant_name, mission_id, mission_title,
          startup_id, startup_name, submitted_at, evidence_description,
          evidence_code, evidence_file_name, evidence_stored_name,
          evidence_mime_type, evidence_size_bytes, evidence_sha256,
          evidence_duration_seconds, points_awarded, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
      `)
      .run(
        newId,
        params.participantId,
        params.participantName,
        String(missionRow.id),
        String(missionRow.title),
        String(missionRow.startup_id),
        String(missionRow.startup_name),
        nowStr,
        description,
        evidenceCode,
        fileCheck.safeDisplayName,
        fileCheck.storedName,
        fileCheck.mimeType,
        fileCheck.sizeBytes,
        fileCheck.sha256,
        fileCheck.durationSeconds,
        completionPoints
      );

    if (isOfficial) {
      const frozenElapsed = existingPm?.started_at_ms
        ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1000))
        : 0;
      targetDb
        .prepare(
          `UPDATE participant_missions
           SET status = 'Em andamento',
               submitted_at_ms = ?,
               elapsed_seconds = ?
           WHERE participant_id = ? AND mission_id = ?`
        )
        .run(nowMs, frozenElapsed, params.participantId, String(missionRow.id));

      const seqResult = completeSequentialMissionInSql({
        participantId: params.participantId,
        missionId: String(missionRow.id),
        sourceType: 'Missão',
        useExistingTransaction: true,
        targetDb,
        sourceCompletionId: newId,
      });

      if (!seqResult.ok) {
        targetDb.exec('ROLLBACK;');
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        return {
          ok: false,
          httpStatus: seqResult.httpStatus,
          code: seqResult.status,
          error: seqResult.message,
        };
      }

      targetDb
        .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
        .run(seqResult.missionPointsAwarded, newId);
    } else {
      const extraRes = completeExtraMissionInExistingTx({
        targetDb,
        participantId: params.participantId,
        missionRow,
        sourceCompletionId: newId,
        nowMs,
      });
      if (!extraRes.ok) {
        targetDb.exec('ROLLBACK;');
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        return {
          ok: false,
          httpStatus: extraRes.httpStatus,
          code: 'EXTRA_MISSION_ERROR',
          error: extraRes.error,
        };
      }
      targetDb
        .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
        .run(extraRes.pointsAwarded, newId);
    }

    targetDb.exec('COMMIT;');
  } catch (err: any) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // transação já revertida
    }
    deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'EVIDENCE_ALREADY_SUBMITTED',
        error: 'Você já possui uma evidência ativa ou aprovada para esta missão.',
      };
    }
    throw err;
  }

  if (targetDb === db) {
    recalculateRankingsInDb();
  }
  revalidateActiveHomologationsInDb(targetDb, 'Novo envio de evidência com pontuação contabilizada');

  const created = targetDb
    .prepare('SELECT * FROM mission_completions WHERE id = ?')
    .get(newId) as Record<string, unknown>;

  return {
    ok: true,
    httpStatus: 201,
    validation: mapValidationRow(created),
  };
}

// Rota POST /api/evidences/upload registrada em `server/http/migratedRoutes.ts` (Etapa 3.5).

export function submitEvidenceBatchInDb(
  targetDb: typeof db,
  params: {
    participantId: string;
    participantName: string;
    missionId: string;
    files: Array<{
      buffer: Buffer;
      originalName: string;
      declaredMimeType: string;
    }>;
    description?: string;
    storageDir?: string;
  }
):
  | { ok: true; httpStatus: 201; validation: ReturnType<typeof mapValidationRow> }
  | { ok: false; httpStatus: number; code: string; error: string } {
  const storageDir = params.storageDir || EVIDENCE_STORAGE_DIR;

  const missionRow = targetDb
    .prepare('SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1')
    .get(params.missionId) as Record<string, unknown> | undefined;

  if (!missionRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'MISSION_NOT_FOUND',
      error: 'Missão não encontrada ou inativa.',
    };
  }

  const uploadAvailCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
  if (uploadAvailCheck.blocked) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MISSION_NOT_AVAILABLE_YET',
      error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${uploadAvailCheck.availableFromIso}).`,
    };
  }

  if (!Boolean(missionRow.requires_evidence)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EVIDENCE_NOT_REQUIRED',
      error: 'Esta missão não exige o envio de evidência por arquivo.',
    };
  }

  const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
  if (requiredEvidenceCount <= 1) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'SINGLE_EVIDENCE_ONLY',
      error: 'Esta missão aceita apenas 1 arquivo de evidência pela rota padrão de envio.',
    };
  }

  if (!Array.isArray(params.files) || params.files.length !== requiredEvidenceCount) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_EVIDENCE_COUNT',
      error: `Esta missão exige exatamente ${requiredEvidenceCount} imagens na mesma submissão (recebido: ${Array.isArray(params.files) ? params.files.length : 0}).`,
    };
  }

  const rawEvType = String(missionRow.evidence_type || 'print').toLowerCase();
  const validEvTypes: EvidenceRequirementType[] = [
    'photo',
    'print',
    'video',
    'photo_or_video',
    'text',
    'file',
    'both',
  ];
  const requiredType: EvidenceRequirementType = validEvTypes.includes(
    rawEvType as EvidenceRequirementType
  )
    ? (rawEvType as EvidenceRequirementType)
    : 'print';

  if (requiredType === 'text') {
    return {
      ok: false,
      httpStatus: 400,
      code: 'TEXT_EVIDENCE_ONLY',
      error: 'Esta missão exige resposta em texto pela rota de submissão de texto.',
    };
  }

  const maxVideoSeconds =
    missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== undefined
      ? Number(missionRow.max_video_seconds)
      : null;

  const isOfficial =
    missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;

  let completionPoints = 0;
  if (isOfficial) {
    const rawComp = missionRow.completion_points;
    if (
      rawComp === null ||
      rawComp === undefined ||
      !Number.isInteger(Number(rawComp)) ||
      Number(rawComp) <= 0
    ) {
      return {
        ok: false,
        httpStatus: 500,
        code: 'INVALID_CIRCUIT_SCORING',
        error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
      };
    }
    completionPoints = Number(rawComp);
  } else {
    completionPoints = Number(missionRow.points || 0);
  }

  // Valida todas as imagens antes de gravar qualquer arquivo no disco
  const validatedFiles: Array<{
    buffer: Buffer;
    safeDisplayName: string;
    storedName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    durationSeconds: number | null;
  }> = [];
  const seenBatchHashes = new Set<string>();

  for (let i = 0; i < params.files.length; i += 1) {
    const item = params.files[i];
    const check = validateAndDetectEvidenceFile({
      buffer: item.buffer,
      originalName: item.originalName,
      declaredMimeType: item.declaredMimeType,
      requiredType,
      maxVideoSeconds,
    });
    if (!check.ok) {
      return {
        ok: false,
        httpStatus: check.httpStatus,
        code: check.code,
        error: `Imagem ${i + 1}: ${check.error}`,
      };
    }

    if (seenBatchHashes.has(check.sha256)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'DUPLICATE_EVIDENCE_FILE_IN_BATCH',
        error:
          'As 3 imagens enviadas devem ser diferentes entre si (envie um print distinto para cada perfil: @exdevedor, @signedu e @editoraescreva).',
      };
    }
    seenBatchHashes.add(check.sha256);

    validatedFiles.push({
      buffer: item.buffer,
      safeDisplayName: check.safeDisplayName,
      storedName: check.storedName,
      mimeType: check.mimeType,
      sizeBytes: check.sizeBytes,
      sha256: check.sha256,
      durationSeconds: check.durationSeconds,
    });
  }

  // Grava os arquivos no disco com limpeza compensatória em caso de erro de escrita
  const writtenStoredNames: string[] = [];
  const cleanupWrittenFiles = () => {
    for (const storedName of writtenStoredNames) {
      deleteEvidenceFileIfExists(storedName, storageDir);
    }
  };

  try {
    for (const vf of validatedFiles) {
      saveEvidenceFileToDisk(vf.buffer, vf.storedName, storageDir);
      writtenStoredNames.push(vf.storedName);
    }
  } catch (writeErr: any) {
    cleanupWrittenFiles();
    return {
      ok: false,
      httpStatus: 500,
      code: 'STORAGE_WRITE_ERROR',
      error: `Falha ao armazenar os arquivos de evidência: ${writeErr?.message || 'erro de escrita'}.`,
    };
  }

  const newId = `val-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const evidenceCode = `EV-${Date.now().toString().slice(-6)}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowStr = new Date(nowMs).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const firstFile = validatedFiles[0];
  const description =
    (params.description || '').trim() ||
    `Conjunto com ${validatedFiles.length} imagens enviadas: ${validatedFiles
      .map((f) => f.safeDisplayName)
      .join(', ')}`;

  const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
  const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);

  targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    // 1. Bloqueio sequencial dentro da trilha
    if (isOfficial && Number(missionRow.sequence_order) > 1) {
      const seqOrder = Number(missionRow.sequence_order);
      const prevMission = targetDb
        .prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        )
        .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMission.id}`,
            `COMPLETE:${params.participantId}:${prevMission.id}:POST_SIM_REV`,
          ],
          targetDb
        );
        const prevPm = targetDb
          .prepare(
            'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(params.participantId, prevMission.id) as { status: string } | undefined;

        if (!prevCompleteTx && (!prevPm || prevPm.status !== 'Concluída')) {
          targetDb.exec('ROLLBACK;');
          cleanupWrittenFiles();
          return {
            ok: false,
            httpStatus: 403,
            code: 'MISSION_LOCKED',
            error: `Bloqueio sequencial: conclua a etapa 0${seqOrder - 1} antes de enviar evidências desta missão.`,
          };
        }
      }
    }

    // 2. Impede envio duplicado da mesma missão
    const existingCompleteTx = findActiveTransactionByEventKeys(
      params.participantId,
      [
        `COMPLETE:${params.participantId}:${params.missionId}`,
        `COMPLETE:${params.participantId}:${params.missionId}:POST_SIM_REV`,
      ],
      targetDb
    );
    const existingPm = targetDb
      .prepare(
        'SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
      )
      .get(params.participantId, params.missionId) as
      | { status: string; started_at_ms: number | null; target_end_at_ms: number | null }
      | undefined;
    const existingSubmission = targetDb
      .prepare(
        "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
      )
      .get(params.participantId, params.missionId) as { id: string; status: string } | undefined;

    if (
      existingCompleteTx ||
      (existingPm && existingPm.status === 'Concluída') ||
      existingSubmission
    ) {
      targetDb.exec('ROLLBACK;');
      cleanupWrittenFiles();
      return {
        ok: false,
        httpStatus: 409,
        code: 'EVIDENCE_ALREADY_SUBMITTED',
        error:
          existingSubmission?.status === 'Pendente'
            ? 'Você já enviou evidências para esta missão e elas estão aguardando conferência.'
            : 'Esta missão já foi concluída anteriormente.',
      };
    }

    // 3. Cronômetro é critério exclusivo de bônus de velocidade (calculado em completeSequentialMissionInSql);
    // a expiração zera o bônus, mas não impede envio, conclusão ou desbloqueio.

    // 4. Proteção anti-duplicidade SHA-256 para cada uma das 3 imagens (tabela pai e tabela filha)
    for (let i = 0; i < validatedFiles.length; i += 1) {
      const vf = validatedFiles[i];

      const sameParticipantReuse = (targetDb
        .prepare(
          `SELECT id, mission_id, mission_title
           FROM mission_completions
           WHERE evidence_sha256 = ?
             AND participant_id = ?
             AND status IN ('Pendente', 'Aprovada')
           LIMIT 1`
        )
        .get(vf.sha256, params.participantId) ||
        targetDb
          .prepare(
            `SELECT mc.id, mc.mission_id, mc.mission_title
             FROM mission_completion_files mcf
             INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
             WHERE mcf.sha256 = ?
               AND mc.participant_id = ?
               AND mc.status IN ('Pendente', 'Aprovada')
             LIMIT 1`
          )
          .get(vf.sha256, params.participantId)) as
        | { id: string; mission_id: string; mission_title: string }
        | undefined;

      if (sameParticipantReuse) {
        targetDb.exec('ROLLBACK;');
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: 409,
          code: 'DUPLICATE_EVIDENCE_FILE',
          error: `A imagem ${i + 1} já foi utilizada por você na missão "${sameParticipantReuse.mission_title}". Envie evidências inéditas.`,
        };
      }

      const otherParticipantReuse = (targetDb
        .prepare(
          `SELECT id, mission_id, mission_title, participant_id
           FROM mission_completions
           WHERE evidence_sha256 = ?
             AND participant_id != ?
             AND status IN ('Pendente', 'Aprovada')
           LIMIT 1`
        )
        .get(vf.sha256, params.participantId) ||
        targetDb
          .prepare(
            `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
             FROM mission_completion_files mcf
             INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
             WHERE mcf.sha256 = ?
               AND mc.participant_id != ?
               AND mc.status IN ('Pendente', 'Aprovada')
             LIMIT 1`
          )
          .get(vf.sha256, params.participantId)) as
        | { id: string; mission_id: string; mission_title: string; participant_id: string }
        | undefined;

      if (otherParticipantReuse) {
        const isAllowedCollectivePhoto =
          allowSharedEvidence && otherParticipantReuse.mission_id === String(missionRow.id);
        if (!isAllowedCollectivePhoto) {
          targetDb.exec('ROLLBACK;');
          cleanupWrittenFiles();
          return {
            ok: false,
            httpStatus: 409,
            code: 'DUPLICATE_EVIDENCE_FILE',
            error: `A imagem ${i + 1} já foi enviada anteriormente em outra submissão. Utilize registros inéditos.`,
          };
        }
      }
    }

    // 5. Insere UMA única conclusão em mission_completions espelhando a 1ª imagem nas colunas legadas
    targetDb
      .prepare(`
        INSERT INTO mission_completions (
          id, participant_id, participant_name, mission_id, mission_title,
          startup_id, startup_name, submitted_at, evidence_description,
          evidence_code, evidence_file_name, evidence_stored_name,
          evidence_mime_type, evidence_size_bytes, evidence_sha256,
          evidence_duration_seconds, points_awarded, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
      `)
      .run(
        newId,
        params.participantId,
        params.participantName,
        String(missionRow.id),
        String(missionRow.title),
        String(missionRow.startup_id),
        String(missionRow.startup_name),
        nowStr,
        description,
        evidenceCode,
        firstFile.safeDisplayName,
        firstFile.storedName,
        firstFile.mimeType,
        firstFile.sizeBytes,
        firstFile.sha256,
        firstFile.durationSeconds,
        completionPoints
      );

    // 6. Insere os 3 registros na tabela filha mission_completion_files
    const insertChildStmt = targetDb.prepare(`
      INSERT INTO mission_completion_files (
        id, completion_id, file_order, file_name, stored_name,
        mime_type, size_bytes, sha256, duration_seconds, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < validatedFiles.length; i += 1) {
      const vf = validatedFiles[i];
      const childId = `evf-${nowMs}-${i + 1}-${Math.random().toString(36).slice(2, 6)}`;
      insertChildStmt.run(
        childId,
        newId,
        i + 1,
        vf.safeDisplayName,
        vf.storedName,
        vf.mimeType,
        vf.sizeBytes,
        vf.sha256,
        vf.durationSeconds,
        nowIso
      );
    }

    // 7. Registra conclusão única e credita pontos imediatos uma única vez
    if (isOfficial) {
      const frozenElapsed = existingPm?.started_at_ms
        ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1000))
        : 0;
      targetDb
        .prepare(
          `UPDATE participant_missions
           SET status = 'Em andamento',
               submitted_at_ms = ?,
               elapsed_seconds = ?
           WHERE participant_id = ? AND mission_id = ?`
        )
        .run(nowMs, frozenElapsed, params.participantId, String(missionRow.id));

      const seqResult = completeSequentialMissionInSql({
        participantId: params.participantId,
        missionId: String(missionRow.id),
        sourceType: 'Missão',
        useExistingTransaction: true,
        targetDb,
        sourceCompletionId: newId,
      });

      if (!seqResult.ok) {
        targetDb.exec('ROLLBACK;');
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: seqResult.httpStatus,
          code: seqResult.status,
          error: seqResult.message,
        };
      }

      targetDb
        .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
        .run(seqResult.missionPointsAwarded, newId);
    } else {
      const extraRes = completeExtraMissionInExistingTx({
        targetDb,
        participantId: params.participantId,
        missionRow,
        sourceCompletionId: newId,
        nowMs,
      });
      if (!extraRes.ok) {
        targetDb.exec('ROLLBACK;');
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: extraRes.httpStatus,
          code: 'EXTRA_MISSION_ERROR',
          error: extraRes.error,
        };
      }
      targetDb
        .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
        .run(extraRes.pointsAwarded, newId);
    }

    targetDb.exec('COMMIT;');
  } catch (err: any) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // transação já revertida
    }
    cleanupWrittenFiles();
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'EVIDENCE_ALREADY_SUBMITTED',
        error: 'Você já possui uma evidência ativa ou aprovada para esta missão.',
      };
    }
    throw err;
  }

  if (targetDb === db) {
    recalculateRankingsInDb();
  }
  revalidateActiveHomologationsInDb(
    targetDb,
    'Novo envio em lote de evidências com pontuação contabilizada'
  );

  const created = targetDb
    .prepare('SELECT * FROM mission_completions WHERE id = ?')
    .get(newId) as Record<string, unknown>;
  const filesMap = getEvidenceFilesForCompletions([newId], targetDb);

  return {
    ok: true,
    httpStatus: 201,
    validation: mapValidationRow(created, filesMap.get(newId)),
  };
}

// Rotas /api/evidences/upload-batch, /api/evidences/me, /api/evidences/:id/file,
// /api/evidences/:id/files/:fileId, /api/validations (GET/POST) e /api/validations/:id/review
// registradas em `server/http/migratedRoutes.ts` (Etapa 3.5).

// ============================================================================
// 6, 7B e 8. RANKING, TRANSAÇÕES, RESERVAS, AJUSTES, DESCLASSIFICAÇÃO,
// HOMOLOGAÇÕES, RANKING DIÁRIO E MÉTRICAS (ETAPA 3.6 — DUAL-DRIVER)
// Registradas em `server/http/migratedRoutes.ts`.
// ============================================================================

// Rotas /api/admin/settings, /api/admin/timers e /api/admin/governance*
// registradas em `server/http/migratedRoutes.ts` (Etapas 3.3 e 3.4A).

// Garante resposta JSON 404 para rotas /api/* inexistentes antes do fallback do frontend
app.use('/api', apiNotFoundHandler);

// Serve o frontend compilado (dist/) em produção / deploy único na Hostinger
const DIST_DIR = [
  path.resolve(SERVER_ENTRY_DIR, 'dist'),
  path.resolve(SERVER_ENTRY_DIR, '..', 'dist'),
  path.resolve(process.cwd(), 'dist'),
].find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || path.resolve(process.cwd(), 'dist');
const DIST_INDEX_FILE = path.join(DIST_DIR, 'index.html');
if (fs.existsSync(DIST_INDEX_FILE)) {
  // Cache em memória dos assets estáticos já comprimidos em Gzip (~150 KB totais em RAM):
  // evita reler disco e recomprimir sob alta concorrência na Hostinger.
  const staticGzipCache = new Map<
    string,
    { mtimeMs: number; contentType: string; compressed: Buffer }
  >();

  // Compressão Gzip sob demanda com cache em memória para JS/CSS/HTML em dist/
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!acceptEncoding.includes('gzip')) {
      next();
      return;
    }
    if (!/\.(js|css|svg|html|json)$/i.test(req.path)) {
      next();
      return;
    }

    const normalizedRel = req.path.replace(/^\/+/, '');
    const fullPath = path.resolve(DIST_DIR, normalizedRel);
    if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath)) {
      next();
      return;
    }

    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size < 1024) {
        next();
        return;
      }

      let entry = staticGzipCache.get(fullPath);
      if (!entry || entry.mtimeMs !== stat.mtimeMs) {
        const ext = path.extname(fullPath).toLowerCase();
        const contentType =
          ext === '.js'
            ? 'application/javascript; charset=utf-8'
            : ext === '.css'
            ? 'text/css; charset=utf-8'
            : ext === '.svg'
            ? 'image/svg+xml'
            : ext === '.json'
            ? 'application/json; charset=utf-8'
            : 'text/html; charset=utf-8';
        const compressed = zlib.gzipSync(fs.readFileSync(fullPath));
        entry = { mtimeMs: stat.mtimeMs, contentType, compressed };
        if (staticGzipCache.size < 100) {
          staticGzipCache.set(fullPath, entry);
        }
      }

      res.setHeader('Content-Type', entry.contentType);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(entry.compressed.length));
      if (req.path.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(entry.compressed);
      }
      return;
    } catch {
      next();
    }
  });

  app.use(
    express.static(DIST_DIR, {
      index: 'index.html',
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(DIST_INDEX_FILE);
  });
}

// Middleware global de tratamento de erros (JSON padronizado, sem exposição de stack trace ou caminhos físicos)
app.use(globalApiErrorHandler);

let server: ReturnType<typeof app.listen> | null = null;
let dailyCloseTimer: ReturnType<typeof setInterval> | null = null;
let isDailyCloseRunning = false;
let inFlightDailyClosePromise: Promise<void> | null = null;

function triggerDailyCloseTick(): Promise<void> {
  if (isShuttingDown || isDailyCloseRunning) {
    return inFlightDailyClosePromise || Promise.resolve();
  }
  isDailyCloseRunning = true;
  const runPromise = (async () => {
    try {
      const repo = getRankingHomologationRepository();
      const { closedDates } = await repo.ensureDailyRankingsClosedUpTo();
      if (closedDates.length > 0) {
        console.log(
          `[DailyRanking:${repo.driver}] Encerramento automático concluído para: ${closedDates.join(', ')}`
        );
      }
    } catch (err) {
      console.error('[DailyRanking] Erro na rotina automática de encerramento diário:', err);
    } finally {
      isDailyCloseRunning = false;
      inFlightDailyClosePromise = null;
    }
  })();
  inFlightDailyClosePromise = runPromise;
  return runPromise;
}

async function startHttpServer(): Promise<void> {
  if (!isSqliteDriver()) {
    try {
      const health = await checkPgHealth(getPgPool());
      if (!health.ok) {
        throw new Error('PostgreSQL healthcheck retornou ok=false');
      }
      console.log(
        `[API + PostgreSQL + RBAC] Conexão PostgreSQL validada (db=${health.database}, latency=${health.latencyMs}ms)`
      );
    } catch (err) {
      console.error(
        '[API + PostgreSQL + RBAC] Falha crítica ao conectar no PostgreSQL. Inicialização abortada.',
        err
      );
      process.exit(1);
    }
  }

  const httpServer = app.listen(PORT);
  server = httpServer;

  httpServer.on('listening', () => {
    console.log(`[API + RBAC] Servidor Express rodando em http://localhost:${PORT}`);
    if (isSqliteDriver()) {
      console.log(`[API + SQLite + RBAC] Arquivo SQLite ativo: ${DB_FILE_PATH}`);
    }

    dailyCloseTimer = setInterval(() => {
      void triggerDailyCloseTick();
    }, 15_000);
    dailyCloseTimer.unref();
  });

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[API + RBAC] Erro EADDRINUSE: A porta ${PORT} já está em uso por outra instância do servidor.`
      );
    } else {
      console.error(`[API + RBAC] Falha ao iniciar o servidor HTTP na porta ${PORT}:`, err);
    }
    process.exitCode = 1;
  });
}

void startHttpServer();

const GRACEFUL_SHUTDOWN_TIMEOUT_MS = 10_000;

function gracefulShutdown(signal: string): void {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Shutdown] Sinal ${signal} recebido. Iniciando encerramento controlado...`);

  if (dailyCloseTimer) {
    clearInterval(dailyCloseTimer);
    dailyCloseTimer = null;
  }

  const forceTimer = setTimeout(() => {
    console.error('[Shutdown] Timeout de encerramento atingido. Finalizando recursos de banco.');
    try {
      if (isSqliteDriver()) {
        closeDatabaseGracefully();
      }
    } finally {
      process.exit(1);
    }
  }, GRACEFUL_SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  const finalize = async (closeErr?: Error) => {
    let exitCode = 0;
    if (closeErr) {
      console.error('[Shutdown] Erro ao encerrar servidor HTTP:', closeErr);
      exitCode = 1;
    }

    try {
      if (inFlightDailyClosePromise) {
        await inFlightDailyClosePromise;
      }
      const repo = getRankingHomologationRepository();
      await repo.ensureDailyRankingsClosedUpTo();
    } catch (err) {
      console.error('[Shutdown] Erro ao verificar snapshots diários no encerramento:', err);
    }

    if (isSqliteDriver()) {
      const dbCloseResult = closeDatabaseGracefully();
      if (!dbCloseResult.closed) {
        exitCode = 1;
      }
      clearTimeout(forceTimer);
      console.log(
        `[Shutdown] Encerramento concluído (driver=sqlite, wal_checkpoint=${dbCloseResult.checkpointed}, db_closed=${dbCloseResult.closed}).`
      );
    } else {
      const pgCloseResult = await closePgPoolGracefully();
      if (!pgCloseResult.closed) {
        exitCode = 1;
      }
      clearTimeout(forceTimer);
      console.log(
        `[Shutdown] Encerramento concluído (driver=postgres, pool_closed=${pgCloseResult.closed}).`
      );
    }

    process.exit(exitCode);
  };

  if (server) {
    server.close((closeErr) => {
      void finalize(closeErr);
    });
  } else {
    void finalize();
  }
}

process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.once('SIGINT', () => gracefulShutdown('SIGINT'));
