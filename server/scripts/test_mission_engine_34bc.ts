import '../env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type { QueryResult, QueryResultRow } from 'pg';
import type { QRCode } from '../../src/types';
import { runPgMigrations } from '../db/migratePg';
import { createPgPool } from '../db/pgClient';
import type { PgClientLike } from '../db/pgHelpers';
import {
  createPgMissionEngineRepository,
  createSqliteMissionEngineRepository,
  MAX_PARTICIPANT_POINTS_LIMIT,
  type MissionEngineRepository,
} from '../repositories/missionEngine/missionEngineRepository';
import { hashPassword } from '../security/authCrypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROTECTED_SCHEMAS = new Set([
  'public',
  'auth',
  'storage',
  'realtime',
  'extensions',
  'pg_catalog',
  'information_schema',
]);

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

interface ParitySnapshot {
  afterUnlockPoints: number;
  afterStartRemaining: number;
  awaitingValidationElapsedFromList: number;
  awaitingValidationElapsedFromTimer: number;
  ms1TotalAwarded: number;
  ms1SpeedBonus: number;
  ms2ExpiredSpeedBonus: number;
  ms3NoTimerDuration: number;
  extraAwarded: number;
  finalReservationFreeMargin: number;
}

function createSeededSqliteDb(): DatabaseSync {
  const memDb = new DatabaseSync(':memory:');
  const schemaPath = path.resolve(__dirname, '../db/schema.sql');
  memDb.exec(fs.readFileSync(schemaPath, 'utf-8'));

  const addCol = (table: string, col: string, def: string) => {
    const cols = (memDb.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
      (c) => c.name
    );
    if (!cols.includes(col)) {
      memDb.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  };

  addCol('event_settings', 'default_mission_timer_minutes', 'INTEGER NOT NULL DEFAULT 5');
  addCol('participants', 'phone', 'TEXT');
  addCol('participants', 'startup_id', 'TEXT');
  addCol('participants', 'disqualified_at', 'TEXT');
  addCol('participants', 'disqualified_by', 'TEXT');
  addCol('participants', 'disqualification_reason', 'TEXT');
  addCol('participants', 'image_publicity_consent', 'INTEGER NOT NULL DEFAULT 0');
  addCol('participants', 'image_publicity_consent_updated_at', 'TEXT');
  addCol('participants', 'image_publicity_consent_version', 'TEXT');
  addCol('participants', 'privacy_notice_accepted', 'INTEGER NOT NULL DEFAULT 0');
  addCol('participants', 'privacy_notice_accepted_at', 'TEXT');
  addCol('participants', 'privacy_notice_version', 'TEXT');
  addCol('missions', 'unlock_points', 'INTEGER NOT NULL DEFAULT 20');
  addCol('missions', 'completion_points', 'INTEGER NOT NULL DEFAULT 180');
  addCol('missions', 'max_speed_bonus', 'INTEGER NOT NULL DEFAULT 50');
  addCol('missions', 'sequence_order', 'INTEGER');
  addCol('missions', 'track_id', 'TEXT');
  addCol('missions', 'relative_weight', 'INTEGER NOT NULL DEFAULT 10');
  addCol('missions', 'timer_minutes', 'INTEGER');
  addCol('missions', 'timer_enabled', 'INTEGER NOT NULL DEFAULT 1');
  addCol('missions', 'requires_evidence', 'INTEGER NOT NULL DEFAULT 0');
  addCol('missions', 'evidence_type', 'TEXT');
  addCol('missions', 'required_evidence_count', 'INTEGER NOT NULL DEFAULT 1');
  addCol('missions', 'max_video_seconds', 'INTEGER');
  addCol('missions', 'allow_shared_evidence', 'INTEGER NOT NULL DEFAULT 0');
  addCol('missions', 'external_link', 'TEXT');
  addCol('missions', 'available_from', 'TEXT');
  addCol('participant_missions', 'duration_seconds', 'INTEGER');
  addCol('participant_missions', 'target_end_at_ms', 'INTEGER');
  addCol('participant_missions', 'submitted_at_ms', 'INTEGER');
  addCol('points_transactions', 'event_key', 'TEXT');
  addCol('points_transactions', 'mission_id', 'TEXT');
  addCol('points_transactions', 'created_at_ms', 'INTEGER');
  addCol('points_transactions', 'source_completion_id', 'TEXT');
  memDb.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_event ON points_transactions(event_key) WHERE event_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_scans_unique_participant ON qr_scans(qr_code_id, participant_id);
  `);

  memDb
    .prepare(`
      INSERT INTO event_settings (
        id, event_name, edition_year, dates, location, city, description,
        active_period, scoring_rules_json, tie_breaker_criteria_json,
        rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
      ) VALUES (1, 'Evento 3.4BC', 2026, '05/12/2026', 'Local', 'SP', 'Desc', 'Manhã', '[]', '[]', 0, 'Nota', 'Desc', 5)
    `)
    .run();

  memDb
    .prepare(`
      INSERT INTO startups (
        id, name, short_name, tagline, description, category, solution_presentation,
        booth_number, logo_text, available_points, active, is_configurable_guest
      ) VALUES ('st-1', 'Startup 1', 'S1', 'Tag', 'Desc', 'Cat', 'Sol', 'B1', 'S1', 1000, 1, 0)
    `)
    .run();

  const insUser = memDb.prepare(`
    INSERT INTO participants (
      id, name, nickname, email, password_hash, role, avatar, points,
      ranking_position, completed_missions_count, visited_startups_json,
      registered_at, status, show_nickname_in_public_ranking,
      allow_activity_notifications, share_startup_interests, is_current_session
    ) VALUES (?, ?, ?, ?, ?, 'PARTICIPANT', ?, 0, 1, 0, '[]', '04/12/2026', 'Ativo', 1, 1, 0, 0)
  `);
  insUser.run('p1', 'Participante 1', 'P1', 'p1@test.local', hashPassword('Pass12345'), 'P1');
  insUser.run('p2', 'Participante 2', 'P2', 'p2@test.local', hashPassword('Pass12345'), 'P2');
  insUser.run('p3', 'Participante 3', 'P3', 'p3@test.local', hashPassword('Pass12345'), 'P3');

  const insMission = memDb.prepare(`
    INSERT INTO missions (
      id, title, description, startup_id, startup_name, category, points,
      estimated_time, status, period, completion_criteria, active, sequence_order,
      track_id, relative_weight, unlock_points, completion_points, max_speed_bonus,
      timer_minutes, timer_enabled
    ) VALUES (?, ?, 'Desc', 'st-1', 'Startup 1', 'Visita', ?, '5 min', 'Disponível', 'Dia 1', 'Crit', 1, ?, ?, 10, ?, ?, ?, ?, ?)
  `);
  // Trilha A: ms-01 (20/180/50, 5min), ms-02 (20/180/50, 5min)
  // Trilha B: ms-b1 (20/180/50, 5min) — permite testar cronômetro global único entre trilhas
  // Trilha C: ms-notimer (20/180/0, timer_enabled = 0)
  // Extra: ms-extra (50 pts)
  insMission.run('ms-01', 'Oficial A1', 180, 1, 'trilha-a', 20, 180, 50, 5, 1);
  insMission.run('ms-02', 'Oficial A2', 180, 2, 'trilha-a', 20, 180, 50, 5, 1);
  insMission.run('ms-b1', 'Oficial B1', 180, 1, 'trilha-b', 20, 180, 50, 5, 1);
  insMission.run('ms-notimer', 'Oficial Sem Timer', 180, 1, 'trilha-c', 20, 180, 0, null, 0);
  insMission.run('ms-extra', 'Missão Extra', 50, null, null, 0, 50, 0, null, 1);

  memDb
    .prepare(`
      INSERT INTO qr_codes (
        id, code, label, startup_id, startup_name, mission_id, mission_title,
        points, scans_count, active, created_at
      ) VALUES ('qr-01', 'QR-MS01', 'QR A1', 'st-1', 'Startup 1', 'ms-01', 'Oficial A1', 180, 0, 1, '04/12/2026')
    `)
    .run();

  return memDb;
}

const SAMPLE_QR_01: QRCode = {
  id: 'qr-01',
  code: 'QR-MS01',
  label: 'QR A1',
  startupId: 'st-1',
  startupName: 'Startup 1',
  missionId: 'ms-01',
  missionTitle: 'Oficial A1',
  points: 180,
  scansCount: 0,
  active: true,
  createdAt: '04/12/2026',
};

async function runCoreParityFlow(
  label: string,
  repo: MissionEngineRepository,
  hooks: {
    getParticipantPoints: (id: string) => Promise<number>;
    setAwaitingValidationSubmittedAt: (participantId: string, missionId: string, submittedAtMs: number) => Promise<void>;
    getQrScansCount: (qrId: string) => Promise<number>;
  }
): Promise<ParitySnapshot> {
  const baseNow = 1_796_400_000_000;

  // 1. Desbloqueio inicial sem crédito antecipado
  await repo.ensureParticipantFirstMissionUnlocked('p1');
  const afterUnlockPoints = await hooks.getParticipantPoints('p1');
  assert.equal(afterUnlockPoints, 0);

  // 2. Reserva de pontos inicial (4 oficiais = 80 + 720 + 150 = 950 -> freeMargin = 50)
  const initialRes = await repo.calculateParticipantReservedPoints('p1');
  assert.equal(initialRes.currentPoints, 0);
  assert.equal(initialRes.totalReservedPoints, 950);
  assert.equal(initialRes.freeMargin, 50);

  // 3. Início e retomada idempotente de cronômetro (não reinicia started_at_ms)
  const start1 = await repo.startMissionForParticipant('p1', 'ms-01', baseNow);
  assert.equal(start1.ok, true);
  if (!start1.ok) throw new Error('start1 failed');
  assert.equal(start1.data.startedAtMs, baseNow);
  assert.equal(start1.data.durationSeconds, 300);

  const startResume = await repo.startMissionForParticipant('p1', 'ms-01', baseNow + 60_000);
  assert.equal(startResume.ok, true);
  if (!startResume.ok) throw new Error('startResume failed');
  assert.equal(startResume.data.startedAtMs, baseNow); // preservado!
  assert.equal(startResume.data.remainingSeconds, 240);

  // 4. Cronômetro global único por participante (tentar iniciar ms-b1 enquanto ms-01 roda -> 409 ACTIVE_TIMER_CONFLICT)
  const conflictStart = await repo.startMissionForParticipant('p1', 'ms-b1', baseNow + 70_000);
  assert.equal(conflictStart.ok, false);
  if (!conflictStart.ok) {
    assert.equal(conflictStart.httpStatus, 409);
    assert.equal(conflictStart.errorCode, 'ACTIVE_TIMER_CONFLICT');
  }

  // 5. Missão sem cronômetro (timer_enabled = false)
  const noTimerStart = await repo.startMissionForParticipant('p1', 'ms-notimer', baseNow + 75_000);
  assert.equal(noTimerStart.ok, true);
  if (!noTimerStart.ok) throw new Error('noTimerStart failed');
  assert.equal(noTimerStart.data.durationSeconds, 0);
  assert.equal(noTimerStart.data.startedAtMs, null);

  // 6. Bloqueio de status direto != 'Em andamento'
  const directForbidden = await repo.updateParticipantMissionStatus('p1', 'ms-02', 'Concluída', baseNow + 80_000);
  assert.equal(directForbidden.ok, false);
  if (!directForbidden.ok) {
    assert.equal(directForbidden.httpStatus, 403);
    assert.equal(directForbidden.code, 'DIRECT_UNLOCK_FORBIDDEN');
  }

  // 7. Congelamento do tempo em Aguardando validação (paridade entre getParticipantMissions e getMissionTimer!)
  await hooks.setAwaitingValidationSubmittedAt('p1', 'ms-01', baseNow + 120_000); // 120s decorridos, 180s restantes
  const laterNow = baseNow + 500_000; // muito depois do prazo, mas congelado em submitted_at_ms!
  const listView = await repo.getParticipantMissions('p1', laterNow);
  const ms01FromList = listView.find((m) => m.id === 'ms-01');
  const timerRes = await repo.getMissionTimer('p1', 'ms-01', laterNow);
  assert.equal(timerRes.ok, true);
  if (!timerRes.ok) throw new Error('timerRes failed');
  assert.equal(ms01FromList?.elapsedSeconds, 120);
  assert.equal(timerRes.data.elapsedSeconds, 120);
  assert.equal(timerRes.data.remainingSeconds, 180);
  assert.equal(timerRes.data.isExpired, false);
  assert.equal(timerRes.data.potentialSpeedBonus, 30); // round(50 * 180 / 300) = 30

  // 8. Conclusão sequencial com QR Code + bônus congelado (30) + desbloqueio da ms-02 sem crédito antecipado
  const comp1 = await repo.completeSequentialMission({
    participantId: 'p1',
    missionId: 'ms-01',
    sourceType: 'QR Code',
    qrCodeRow: SAMPLE_QR_01,
    nowMs: laterNow,
  });
  assert.equal(comp1.ok, true);
  if (!comp1.ok) throw new Error('comp1 failed');
  assert.equal(comp1.initialUnlockPointsAwarded, 20);
  assert.equal(comp1.completionPointsAwarded, 180);
  assert.equal(comp1.speedBonusAwarded, 30);
  assert.equal(comp1.unlockPointsAwarded, 0); // zero crédito antecipado na próxima!
  assert.equal(comp1.nextMissionUnlocked, 'Oficial A2');
  assert.equal(await hooks.getQrScansCount('qr-01'), 1);

  // 9. Repetição / QR scan duplicado -> 409 ALREADY_USED sem incrementar scans_count
  const dupComp1 = await repo.completeSequentialMission({
    participantId: 'p1',
    missionId: 'ms-01',
    sourceType: 'QR Code',
    qrCodeRow: SAMPLE_QR_01,
    nowMs: laterNow + 1_000,
  });
  assert.equal(dupComp1.ok, false);
  if (!dupComp1.ok) {
    assert.equal(dupComp1.httpStatus, 409);
    assert.equal(dupComp1.status, 'ALREADY_USED');
  }
  assert.equal(await hooks.getQrScansCount('qr-01'), 1);

  // 10. Expiração de cronômetro na ms-02: permite conclusão com bônus = 0
  const start2 = await repo.startMissionForParticipant('p1', 'ms-02', laterNow + 2_000);
  assert.equal(start2.ok, true);
  // Preservação de MISSION_TIMER_IN_PROGRESS enquanto ms-02 está ativa
  const timerBlocked = await repo.updateAdminTimers(
    { missionTimers: { 'ms-02': 10 } },
    laterNow + 10_000
  );
  assert.equal(timerBlocked.ok, false);
  if (!timerBlocked.ok) {
    assert.equal(timerBlocked.httpStatus, 409);
    assert.equal(timerBlocked.code, 'MISSION_TIMER_IN_PROGRESS');
  }
  // Preservação de CIRCUIT_LOCKED após atividade
  const circuitBlocked = await repo.deleteMission('ms-01');
  assert.equal(circuitBlocked.ok, false);
  if (!circuitBlocked.ok) {
    assert.equal(circuitBlocked.httpStatus, 409);
    assert.equal(circuitBlocked.code, 'CIRCUIT_LOCKED');
  }

  const expiredNow = laterNow + 2_000 + 400_000; // > 300s -> expirado!
  const comp2 = await repo.completeSequentialMission({
    participantId: 'p1',
    missionId: 'ms-02',
    sourceType: 'Missão',
    nowMs: expiredNow,
  });
  assert.equal(comp2.ok, true);
  if (!comp2.ok) throw new Error('comp2 failed');
  assert.equal(comp2.speedBonusAwarded, 0);
  assert.equal(comp2.completionPointsAwarded, 180);
  assert.equal(comp2.initialUnlockPointsAwarded, 20);

  // 11. Conclusão de missão extra respeitando reserva de pontos
  const extraRes = await repo.completeExtraMission({
    participantId: 'p1',
    missionId: 'ms-extra',
    nowMs: expiredNow + 1_000,
  });
  assert.equal(extraRes.ok, true);
  if (!extraRes.ok) throw new Error('extraRes failed');
  assert.equal(extraRes.pointsAwarded, 50);

  // Idempotência de crédito por event_key
  const credit1 = await repo.creditPoints({
    participantId: 'p1',
    pointsDelta: 10,
    sourceType: 'Ajuste Administrativo',
    sourceTitle: 'Teste Idempotência',
    eventKey: 'TEST_IDEMP_KEY_1',
    nowMs: expiredNow + 2_000,
  });
  const credit2 = await repo.creditPoints({
    participantId: 'p1',
    pointsDelta: 10,
    sourceType: 'Ajuste Administrativo',
    sourceTitle: 'Teste Idempotência',
    eventKey: 'TEST_IDEMP_KEY_1',
    nowMs: expiredNow + 3_000,
  });
  assert.equal(credit1?.effectiveDelta, 10);
  assert.equal(credit2?.alreadyProcessed, true);
  assert.equal(credit2?.effectiveDelta, 0);

  const finalRes = await repo.calculateParticipantReservedPoints('p1');

  await runTest(`[${label}] Fluxo completo 3.4B+3.4C (unlock, timers, freeze, expiração, QR, extra, idempotência, locks)`, () => {
    assert.ok(true);
  });

  return {
    afterUnlockPoints,
    afterStartRemaining: startResume.data.remainingSeconds,
    awaitingValidationElapsedFromList: ms01FromList?.elapsedSeconds ?? -1,
    awaitingValidationElapsedFromTimer: timerRes.data.elapsedSeconds,
    ms1TotalAwarded: comp1.pointsAwarded,
    ms1SpeedBonus: comp1.speedBonusAwarded,
    ms2ExpiredSpeedBonus: comp2.speedBonusAwarded,
    ms3NoTimerDuration: noTimerStart.data.durationSeconds,
    extraAwarded: extraRes.pointsAwarded,
    finalReservationFreeMargin: finalRes.freeMargin,
  };
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL não configurada no ambiente local para o teste isolado PostgreSQL.');
  }

  // 1. SQLite (:memory:)
  const memDb = createSeededSqliteDb();
  let sqliteSnapshot: ParitySnapshot;
  try {
    const sqliteRepo = createSqliteMissionEngineRepository(memDb);
    sqliteSnapshot = await runCoreParityFlow('SQLite', sqliteRepo, {
      async getParticipantPoints(id) {
        const r = memDb.prepare('SELECT points FROM participants WHERE id = ?').get(id) as { points: number };
        return Number(r.points);
      },
      async setAwaitingValidationSubmittedAt(participantId, missionId, submittedAtMs) {
        memDb
          .prepare(
            "UPDATE participant_missions SET status = 'Aguardando validação', submitted_at_ms = ? WHERE participant_id = ? AND mission_id = ?"
          )
          .run(submittedAtMs, participantId, missionId);
      },
      async getQrScansCount(qrId) {
        const r = memDb.prepare('SELECT scans_count FROM qr_codes WHERE id = ?').get(qrId) as { scans_count: number };
        return Number(r.scans_count);
      },
    });
  } finally {
    memDb.close();
  }

  // 2. PostgreSQL 17.12 real em schema temporário isolado
  const schemaName = `test_pg_m34bc_${Date.now()}`;
  assert.match(schemaName, /^test_pg_m34bc_[0-9]+$/);
  assert.ok(!PROTECTED_SCHEMAS.has(schemaName));

  const pool = createPgPool(process.env);
  const capturePublicSnapshot = async () => {
    const tables = await pool.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    const routines = await pool.query<{ routine_name: string }>(
      "SELECT routine_name FROM information_schema.routines WHERE routine_schema = 'public' ORDER BY routine_name"
    );
    return JSON.stringify({ tables: tables.rows, routines: routines.rows });
  };

  const publicBefore = await capturePublicSnapshot();
  console.log(`ISOLATED_34BC_PG_SCHEMA=${schemaName}`);

  const execInSchema = async (sql: string, params: unknown[] = []) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      const r = await client.query(sql, params);
      await client.query('COMMIT');
      return r;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  };

  try {
    await pool.query(`CREATE SCHEMA "${schemaName}"`);
    await runPgMigrations(pool, { schemaName });

    await execInSchema(`
      INSERT INTO event_settings (
        id, event_id, event_name, edition_year, dates, location, city, description,
        active_period, scoring_rules_json, tie_breaker_criteria_json,
        rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
      ) VALUES (1, 'default', 'Evento 3.4BC', 2026, '05/12/2026', 'Local', 'SP', 'Desc', 'Manhã', '[]'::jsonb, '[]'::jsonb, FALSE, 'Nota', 'Desc', 5)
    `);
    await execInSchema(`
      INSERT INTO startups (
        id, event_id, name, short_name, tagline, description, category, solution_presentation,
        booth_number, logo_text, available_points, active, is_configurable_guest
      ) VALUES ('st-1', 'default', 'Startup 1', 'S1', 'Tag', 'Desc', 'Cat', 'Sol', 'B1', 'S1', 1000, TRUE, FALSE)
    `);
    const pwdHash = hashPassword('Pass12345');
    await execInSchema(
      `
        INSERT INTO participants (
          id, event_id, name, nickname, email, password_hash, role, avatar, points,
          ranking_position, completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session
        ) VALUES
          ('p1', 'default', 'Participante 1', 'P1', 'p1@test.local', $1, 'PARTICIPANT', 'P1', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE),
          ('p2', 'default', 'Participante 2', 'P2', 'p2@test.local', $1, 'PARTICIPANT', 'P2', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE),
          ('p3', 'default', 'Participante 3', 'P3', 'p3@test.local', $1, 'PARTICIPANT', 'P3', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE)
      `,
      [pwdHash]
    );
    await execInSchema(`
      INSERT INTO missions (
        id, event_id, title, description, startup_id, startup_name, category, points,
        estimated_time, status, period, completion_criteria, active, sequence_order,
        track_id, relative_weight, unlock_points, completion_points, max_speed_bonus,
        timer_minutes, timer_enabled
      ) VALUES
        ('ms-01', 'default', 'Oficial A1', 'Desc', 'st-1', 'Startup 1', 'Visita', 180, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 1, 'trilha-a', 10, 20, 180, 50, 5, TRUE),
        ('ms-02', 'default', 'Oficial A2', 'Desc', 'st-1', 'Startup 1', 'Visita', 180, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 2, 'trilha-a', 10, 20, 180, 50, 5, TRUE),
        ('ms-b1', 'default', 'Oficial B1', 'Desc', 'st-1', 'Startup 1', 'Visita', 180, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 1, 'trilha-b', 10, 20, 180, 50, 5, TRUE),
        ('ms-notimer', 'default', 'Oficial Sem Timer', 'Desc', 'st-1', 'Startup 1', 'Visita', 180, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 1, 'trilha-c', 10, 20, 180, 0, NULL, FALSE),
        ('ms-extra', 'default', 'Missão Extra', 'Desc', 'st-1', 'Startup 1', 'Visita', 50, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, NULL, NULL, 10, 0, 50, 0, NULL, TRUE)
    `);
    await execInSchema(`
      INSERT INTO qr_codes (
        id, event_id, code, label, startup_id, startup_name, mission_id, mission_title,
        points, scans_count, active, created_at
      ) VALUES ('qr-01', 'default', 'QR-MS01', 'QR A1', 'st-1', 'Startup 1', 'ms-01', 'Oficial A1', 180, 0, TRUE, '04/12/2026')
    `);

    const pgRepo = createPgMissionEngineRepository(pool, { schemaName });

    // A. Concorrência PG: Duplo início simultâneo + cronômetro global único concorrente (participante p2)
    await runTest('[PostgreSQL-17.12] Duplo início simultâneo na mesma missão preserva started_at_ms único', async () => {
      const t0 = Date.now();
      const [s1, s2] = await Promise.all([
        pgRepo.startMissionForParticipant('p2', 'ms-01', t0),
        pgRepo.startMissionForParticipant('p2', 'ms-01', t0 + 500),
      ]);
      assert.equal(s1.ok, true);
      assert.equal(s2.ok, true);
      if (s1.ok && s2.ok) {
        assert.equal(s1.data.startedAtMs, s2.data.startedAtMs);
      }
    });

    // B. Concorrência PG: Dupla conclusão simultânea da mesma missão (p2) -> 1 sucesso (200) + 1 conflito (409 ALREADY_USED)
    await runTest('[PostgreSQL-17.12] Dupla conclusão simultânea da mesma missão: 1 sucesso + 1 409 ALREADY_USED, zero crédito duplicado', async () => {
      const [c1, c2] = await Promise.all([
        pgRepo.completeSequentialMission({ participantId: 'p2', missionId: 'ms-01', sourceType: 'Missão' }),
        pgRepo.completeSequentialMission({ participantId: 'p2', missionId: 'ms-01', sourceType: 'Missão' }),
      ]);

      const statuses = [c1.httpStatus, c2.httpStatus].sort();
      assert.deepEqual(statuses, [200, 409]);

      const ledgerRes = await execInSchema(
        "SELECT COALESCE(SUM(points_delta), 0) AS sum_pts FROM points_transactions WHERE participant_id = 'p2'"
      );
      const partRes = await execInSchema("SELECT points FROM participants WHERE id = 'p2'");
      assert.equal(Number(partRes.rows[0].points), Number(ledgerRes.rows[0].sum_pts));
      assert.ok(Number(partRes.rows[0].points) <= 250);
    });

    // C. Concorrência PG: Múltiplos créditos simultâneos respeitando limite absoluto de 1.000 pts (p3)
    await runTest('[PostgreSQL-17.12] Concorrência de pontuação + limite absoluto de 1.000 pts (FOR UPDATE no participante)', async () => {
      await Promise.all([
        pgRepo.creditPoints({ participantId: 'p3', pointsDelta: 400, sourceType: 'Ajuste Administrativo', sourceTitle: 'C1', eventKey: 'CONC_C1' }),
        pgRepo.creditPoints({ participantId: 'p3', pointsDelta: 400, sourceType: 'Ajuste Administrativo', sourceTitle: 'C2', eventKey: 'CONC_C2' }),
        pgRepo.creditPoints({ participantId: 'p3', pointsDelta: 400, sourceType: 'Ajuste Administrativo', sourceTitle: 'C3', eventKey: 'CONC_C3' }),
        pgRepo.creditPoints({ participantId: 'p3', pointsDelta: 400, sourceType: 'Ajuste Administrativo', sourceTitle: 'C4', eventKey: 'CONC_C4' }),
      ]);

      const partRes = await execInSchema("SELECT points FROM participants WHERE id = 'p3'");
      const ledgerRes = await execInSchema(
        "SELECT COALESCE(SUM(points_delta), 0) AS sum_pts FROM points_transactions WHERE participant_id = 'p3'"
      );
      assert.equal(Number(partRes.rows[0].points), MAX_PARTICIPANT_POINTS_LIMIT);
      assert.equal(Number(ledgerRes.rows[0].sum_pts), MAX_PARTICIPANT_POINTS_LIMIT);
    });

    // D. Concorrência PG: Conclusão concorrente com mutação estrutural do circuito (shared vs exclusive advisory lock)
    await runTest('[PostgreSQL-17.12] Concorrência conclusão x mutação estrutural do circuito: zero deadlock e integridade preservada', async () => {
      const [compRes, editRes] = await Promise.all([
        pgRepo.completeSequentialMission({ participantId: 'p2', missionId: 'ms-b1', sourceType: 'Missão' }),
        pgRepo.updateMission('ms-b1', { title: 'Oficial B1 Editada Concorrente' }),
      ]);
      assert.equal(compRes.ok, true);
      assert.equal(editRes.ok, true);
    });

    // E. Rollback integral no PostgreSQL real quando falha intermediária ocorre após crédito de pontos
    await runTest('[PostgreSQL-17.12] Rollback integral em falha intermediária reverte créditos, ledger e participant_missions', async () => {
      const beforePts = Number((await execInSchema("SELECT points FROM participants WHERE id = 'p2'")).rows[0].points);
      const beforeTxCnt = Number((await execInSchema("SELECT COUNT(*) AS cnt FROM points_transactions WHERE participant_id = 'p2'")).rows[0].cnt);

      const faultyPool = {
        async query<R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<R>> {
          return pool.query<R>(text, values);
        },
        async connect(): Promise<PgClientLike> {
          const realClient = await pool.connect();
          return {
            async query<R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<R>> {
              if (text.includes("SET status = 'Concluída'")) {
                throw new Error('SIMULATED_34C_MID_COMPLETION_FAILURE');
              }
              return realClient.query<R>(text, values);
            },
            release(err?: Error | boolean) {
              realClient.release(err);
            },
          };
        },
      };
      const faultyRepo = createPgMissionEngineRepository(faultyPool, { schemaName });
      await assert.rejects(
        () => faultyRepo.completeSequentialMission({ participantId: 'p2', missionId: 'ms-02', sourceType: 'Missão' }),
        /SIMULATED_34C_MID_COMPLETION_FAILURE/
      );

      const afterPts = Number((await execInSchema("SELECT points FROM participants WHERE id = 'p2'")).rows[0].points);
      const afterTxCnt = Number((await execInSchema("SELECT COUNT(*) AS cnt FROM points_transactions WHERE participant_id = 'p2'")).rows[0].cnt);
      assert.equal(afterPts, beforePts);
      assert.equal(afterTxCnt, beforeTxCnt);
    });

    // F. Fluxo completo de paridade no PG com p1 e comparação exata com SQLite
    const pgSnapshot = await runCoreParityFlow('PostgreSQL-17.12', pgRepo, {
      async getParticipantPoints(id) {
        const r = await execInSchema('SELECT points FROM participants WHERE id = $1', [id]);
        return Number(r.rows[0].points);
      },
      async setAwaitingValidationSubmittedAt(participantId, missionId, submittedAtMs) {
        await execInSchema(
          "UPDATE participant_missions SET status = 'Aguardando validação', submitted_at_ms = $1 WHERE participant_id = $2 AND mission_id = $3",
          [submittedAtMs, participantId, missionId]
        );
      },
      async getQrScansCount(qrId) {
        const r = await execInSchema('SELECT scans_count FROM qr_codes WHERE id = $1', [qrId]);
        return Number(r.rows[0].scans_count);
      },
    });

    await runTest('Paridade funcional exata SQLite vs PostgreSQL-17.12 em todos os cenários 3.4B + 3.4C', () => {
      assert.deepEqual(pgSnapshot, sqliteSnapshot);
    });
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    const existsRes = await pool.query<{ schema_name: string }>(
      'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
      [schemaName]
    );
    if (existsRes.rowCount !== 0) {
      await pool.end();
      throw new Error(`CRITICAL_CLEANUP_FAILED: Schema temporário "${schemaName}" não foi removido.`);
    }
    const publicAfter = await capturePublicSnapshot();
    assert.equal(publicAfter, publicBefore, 'Schema public deve permanecer 100% intacto');
    await pool.end();
  }

  await runTest('[PostgreSQL-17.12] Schema temporário removido e schema public 100% intacto', () => {
    assert.ok(true);
  });

  console.log(`\nALL_MISSION_ENGINE_34BC_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('TEST_MISSION_ENGINE_34BC_FAILED:', err);
  process.exit(1);
});
