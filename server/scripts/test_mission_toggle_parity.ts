import '../env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type { QueryResult, QueryResultRow } from 'pg';
import type { Mission } from '../../src/types';
import {
  TOTAL_CIRCUIT_POINTS,
  TOTAL_COMPLETION_POINTS,
  TOTAL_SPEED_BONUS_POINTS,
  TOTAL_UNLOCK_POINTS,
} from '../db/circuitScoring';
import { runPgMigrations } from '../db/migratePg';
import { createPgPool } from '../db/pgClient';
import type { PgClientLike } from '../db/pgHelpers';
import {
  createPgCatalogAdminRepository,
  createSqliteCatalogAdminRepository,
} from '../repositories/catalogAdmin/catalogAdminRepository';
import { createPgMissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository';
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

interface NormalizedMissionState {
  id: string;
  active: boolean;
  sequenceOrder: number | null;
  unlockPoints: number;
  completionPoints: number;
  maxSpeedBonus: number;
  points: number;
}

function normalizeMissions(missions: Mission[]): NormalizedMissionState[] {
  return missions.map((m) => ({
    id: m.id,
    active: m.active,
    sequenceOrder: m.sequenceOrder ?? null,
    unlockPoints: m.unlockPoints ?? 0,
    completionPoints: m.completionPoints ?? 0,
    maxSpeedBonus: m.maxSpeedBonus ?? 0,
    points: m.points,
  }));
}

function assertValidCircuitTotals(missions: Mission[], expectedOfficialCount: number): void {
  const activeOfficial = missions.filter((m) => m.active && m.sequenceOrder !== undefined);
  assert.equal(activeOfficial.length, expectedOfficialCount);

  // Sequência contígua 1..N
  const seqs = activeOfficial.map((m) => m.sequenceOrder);
  const expectedSeqs = Array.from({ length: expectedOfficialCount }, (_, i) => i + 1);
  assert.deepEqual(seqs, expectedSeqs);

  // Soma exata: 80 + 720 + 200 = 1.000
  const sumUnlock = activeOfficial.reduce((acc, m) => acc + (m.unlockPoints ?? 0), 0);
  const sumCompletion = activeOfficial.reduce((acc, m) => acc + (m.completionPoints ?? 0), 0);
  const sumBonus = activeOfficial.reduce((acc, m) => acc + (m.maxSpeedBonus ?? 0), 0);

  assert.equal(sumUnlock, TOTAL_UNLOCK_POINTS);
  assert.equal(sumCompletion, TOTAL_COMPLETION_POINTS);
  assert.equal(sumBonus, TOTAL_SPEED_BONUS_POINTS);
  assert.equal(sumUnlock + sumCompletion + sumBonus, TOTAL_CIRCUIT_POINTS);

  for (const m of activeOfficial) {
    assert.equal(m.points, m.completionPoints);
  }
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
  addCol('points_transactions', 'mission_id', 'TEXT');

  memDb
    .prepare(`
      INSERT INTO startups (
        id, name, short_name, tagline, description, category, solution_presentation,
        booth_number, logo_text, available_points, active, is_configurable_guest
      ) VALUES ('st-1', 'Startup 1', 'S1', 'Tag', 'Desc', 'Cat', 'Sol', 'B1', 'S1', 1000, 1, 0)
    `)
    .run();

  memDb
    .prepare(`
      INSERT INTO participants (
        id, name, nickname, email, password_hash, role, avatar, points,
        ranking_position, completed_missions_count, visited_startups_json,
        registered_at, status, show_nickname_in_public_ranking,
        allow_activity_notifications, share_startup_interests, is_current_session
      ) VALUES ('part-1', 'Participante 1', 'P1', 'p1@test.local', ?, 'PARTICIPANT', 'P1', 0, 1, 0, '[]', '04/12/2026', 'Ativo', 1, 1, 0, 0)
    `)
    .run(hashPassword('Password123'));

  const insMission = memDb.prepare(`
    INSERT INTO missions (
      id, title, description, startup_id, startup_name, category, points,
      estimated_time, status, period, completion_criteria, active, sequence_order,
      track_id, relative_weight, unlock_points, completion_points, max_speed_bonus
    ) VALUES (?, ?, 'Desc', 'st-1', 'Startup 1', 'Visita', ?, '5 min', 'Disponível', 'Dia 1', 'Crit', 1, ?, ?, ?, ?, ?, ?)
  `);

  insMission.run('ms-01', 'Missão 1', 180, 1, 'trilha-a', 10, 20, 180, 50);
  insMission.run('ms-02', 'Missão 2', 180, 2, 'trilha-a', 20, 20, 180, 50);
  insMission.run('ms-03', 'Missão 3', 180, 3, 'trilha-a', 30, 20, 180, 50);
  insMission.run('ms-04', 'Missão 4', 180, 4, 'trilha-a', 40, 20, 180, 50);
  insMission.run('ms-extra', 'Missão Extra', 50, null, null, 10, 0, 50, 0);

  return memDb;
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL não configurada no ambiente local para teste isolado PostgreSQL.');
  }

  const schemaName = `test_pg_toggle_${Date.now()}`;
  assert.match(schemaName, /^test_pg_toggle_[0-9]+$/);
  assert.ok(!PROTECTED_SCHEMAS.has(schemaName));

  const sqliteDb = createSeededSqliteDb();
  const sqliteRepo = createSqliteCatalogAdminRepository(sqliteDb);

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
  console.log(`ISOLATED_TOGGLE_PG_SCHEMA=${schemaName}`);

  const execInSchema = async (sql: string, params: unknown[] = []) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      await client.query(sql, params);
      await client.query('COMMIT');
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
      INSERT INTO startups (
        id, event_id, name, short_name, tagline, description, category, solution_presentation,
        booth_number, logo_text, available_points, active, is_configurable_guest
      ) VALUES ('st-1', 'default', 'Startup 1', 'S1', 'Tag', 'Desc', 'Cat', 'Sol', 'B1', 'S1', 1000, TRUE, FALSE)
    `);

    await execInSchema(
      `
        INSERT INTO participants (
          id, event_id, name, nickname, email, password_hash, role, avatar, points,
          ranking_position, completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session
        ) VALUES ('part-1', 'default', 'Participante 1', 'P1', 'p1@test.local', $1, 'PARTICIPANT', 'P1', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE)
      `,
      [hashPassword('Password123')]
    );

    const seedPgMissions = [
      ['ms-01', 'Missão 1', 180, 1, 'trilha-a', 10, 20, 180, 50],
      ['ms-02', 'Missão 2', 180, 2, 'trilha-a', 20, 20, 180, 50],
      ['ms-03', 'Missão 3', 180, 3, 'trilha-a', 30, 20, 180, 50],
      ['ms-04', 'Missão 4', 180, 4, 'trilha-a', 40, 20, 180, 50],
      ['ms-extra', 'Missão Extra', 50, null, null, 10, 0, 50, 0],
    ];
    for (const m of seedPgMissions) {
      await execInSchema(
        `
          INSERT INTO missions (
            id, event_id, title, description, startup_id, startup_name, category, points,
            estimated_time, status, period, completion_criteria, active, sequence_order,
            track_id, relative_weight, unlock_points, completion_points, max_speed_bonus
          ) VALUES ($1, 'default', $2, 'Desc', 'st-1', 'Startup 1', 'Visita', $3, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, $4, $5, $6, $7, $8, $9)
        `,
        m
      );
    }

    const pgRepo = createPgCatalogAdminRepository(pool, { schemaName });

    // 1. Paridade: desativar missão oficial intermediária (ms-02) compacta 1..3 e redistribui 1.000 pts com pesos 10/30/40
    await runTest('Paridade SQLite vs PG: desativar missão oficial compacta sequência (1..3) e redistribui 1.000 pts', async () => {
      const sqlRes = await sqliteRepo.toggleMissionActive('ms-02');
      const pgRes = await pgRepo.toggleMissionActive('ms-02');

      assert.equal(sqlRes.ok, true);
      assert.equal(pgRes.ok, true);
      if (!sqlRes.ok || !pgRes.ok) return;

      assertValidCircuitTotals(sqlRes.data, 3);
      assertValidCircuitTotals(pgRes.data, 3);

      const normSql = normalizeMissions(sqlRes.data);
      const normPg = normalizeMissions(pgRes.data);
      assert.deepEqual(normPg, normSql);

      const ms02Pg = normPg.find((m) => m.id === 'ms-02');
      assert.equal(ms02Pg?.active, false);
      assert.equal(ms02Pg?.sequenceOrder, null);
    });

    // 2. Paridade: toggle em missão extra preserva sequência e 1.000 pts das oficiais
    await runTest('Paridade SQLite vs PG: toggle de missão extra preserva circuito oficial intacto', async () => {
      const sqlOff = await sqliteRepo.toggleMissionActive('ms-extra');
      const pgOff = await pgRepo.toggleMissionActive('ms-extra');
      assert.equal(sqlOff.ok, true);
      assert.equal(pgOff.ok, true);
      if (!sqlOff.ok || !pgOff.ok) return;

      assertValidCircuitTotals(pgOff.data, 3);
      assert.deepEqual(normalizeMissions(pgOff.data), normalizeMissions(sqlOff.data));

      const sqlOn = await sqliteRepo.toggleMissionActive('ms-extra');
      const pgOn = await pgRepo.toggleMissionActive('ms-extra');
      assert.equal(sqlOn.ok, true);
      assert.equal(pgOn.ok, true);
      if (!sqlOn.ok || !pgOn.ok) return;

      assert.deepEqual(normalizeMissions(pgOn.data), normalizeMissions(sqlOn.data));
    });

    // 3. Rollback integral em falha no meio da redistribuição no PostgreSQL real
    await runTest('PostgreSQL rollback integral: falha durante recálculo reverte active, sequence_order e pontos', async () => {
      const beforeState = normalizeMissions(await pgRepo.listAllMissions());

      const faultInjectingPool = {
        async query<R extends QueryResultRow = QueryResultRow>(
          text: string,
          values?: unknown[]
        ): Promise<QueryResult<R>> {
          return pool.query<R>(text, values);
        },
        async connect(): Promise<PgClientLike> {
          const realClient = await pool.connect();
          return {
            async query<R extends QueryResultRow = QueryResultRow>(
              text: string,
              values?: unknown[]
            ): Promise<QueryResult<R>> {
              if (text.includes('SET unlock_points = $1')) {
                throw new Error('SIMULATED_MID_RECALC_FAILURE');
              }
              return realClient.query<R>(text, values);
            },
            release(err?: Error | boolean) {
              realClient.release(err);
            },
          };
        },
      };

      const faultyPgRepo = createPgCatalogAdminRepository(faultInjectingPool, { schemaName });
      await assert.rejects(
        () => faultyPgRepo.toggleMissionActive('ms-03'),
        /SIMULATED_MID_RECALC_FAILURE/
      );

      const afterState = normalizeMissions(await pgRepo.listAllMissions());
      assert.deepEqual(afterState, beforeState);
    });

    // 3B. Concorrência real no PostgreSQL 17.12: Toggle concorrente com POST, PUT e DELETE (mesmo pg_advisory_xact_lock)
    const pgMissionRepo = createPgMissionEngineRepository(pool, { schemaName });

    await runTest('Concorrência PG (lock compartilhado): Toggle concorrente com POST sem deadlock e soma 1.000 pts', async () => {
      // Estado atual: 3 oficiais ativas (ms-01, ms-03, ms-04).
      // Dispara toggle em ms-extra + POST de nova missão oficial simultaneamente.
      const [toggleRes, postRes] = await Promise.all([
        pgRepo.toggleMissionActive('ms-extra'),
        pgMissionRepo.createMission({
          missionType: 'official',
          title: 'Missão Concorrente POST',
          description: 'Criada em paralelo ao toggle',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 10,
          trackId: 'trilha-a',
          relativeWeight: 20,
        }),
      ]);

      assert.equal(toggleRes.ok, true);
      assert.equal(postRes.ok, true);
      const afterAll = await pgRepo.listAllMissions();
      assertValidCircuitTotals(afterAll, 4);
    });

    await runTest('Concorrência PG (lock compartilhado): Toggle concorrente com PUT sem deadlock e soma 1.000 pts', async () => {
      // Dispara toggle em ms-04 (desativa) + PUT alterando peso de ms-03 simultaneamente.
      const [toggleRes, putRes] = await Promise.all([
        pgRepo.toggleMissionActive('ms-04'),
        pgMissionRepo.updateMission('ms-03', { relativeWeight: 50 }),
      ]);

      assert.equal(toggleRes.ok, true);
      assert.equal(putRes.ok, true);
      const afterAll = await pgRepo.listAllMissions();
      assertValidCircuitTotals(afterAll, 3);
    });

    await runTest('Concorrência PG (lock compartilhado): Toggle concorrente com DELETE sem deadlock e soma 1.000 pts', async () => {
      const beforeAll = await pgRepo.listAllMissions();
      const postCreated = beforeAll.find((m) => m.title === 'Missão Concorrente POST');
      assert.ok(postCreated);

      // Dispara toggle em ms-extra + DELETE da missão oficial criada no teste anterior simultaneamente.
      const [toggleRes, delRes] = await Promise.all([
        pgRepo.toggleMissionActive('ms-extra'),
        pgMissionRepo.deleteMission(postCreated.id),
      ]);

      assert.equal(toggleRes.ok, true);
      assert.equal(delRes.ok, true);
      const afterAll = await pgRepo.listAllMissions();
      assertValidCircuitTotals(afterAll, 2);
    });

    // 4. Paridade: 409 CIRCUIT_LOCKED após início do circuito oficial
    await runTest('Paridade SQLite vs PG: bloqueio 409 CIRCUIT_LOCKED preserva estado quando circuito já iniciou', async () => {
      const now = Date.now();
      sqliteDb
        .prepare(
          `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, started_at_ms
           ) VALUES ('pm-lock', 'part-1', 'ms-01', 1, 'Em andamento', ?)`
        )
        .run(now);
      await execInSchema(
        `INSERT INTO participant_missions (
           id, participant_id, mission_id, sequence_order, status, started_at_ms
         ) VALUES ('pm-lock', 'part-1', 'ms-01', 1, 'Em andamento', $1)`,
        [now]
      );

      const sqlLocked = await sqliteRepo.toggleMissionActive('ms-01');
      const pgLocked = await pgRepo.toggleMissionActive('ms-01');

      assert.equal(sqlLocked.ok, false);
      assert.equal(pgLocked.ok, false);
      if (sqlLocked.ok || pgLocked.ok) return;

      assert.equal(sqlLocked.httpStatus, 409);
      assert.equal(pgLocked.httpStatus, 409);
      assert.equal(sqlLocked.code, 'CIRCUIT_LOCKED');
      assert.equal(pgLocked.code, 'CIRCUIT_LOCKED');
    });
  } finally {
    sqliteDb.close();
    await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    const existsRes = await pool.query<{ schema_name: string }>(
      'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
      [schemaName]
    );
    assert.equal(existsRes.rowCount, 0);
    const publicAfter = await capturePublicSnapshot();
    assert.equal(publicAfter, publicBefore);
    await pool.end();
  }

  await runTest('Schema temporário removido e schema public 100% intacto', () => {
    assert.ok(true);
  });

  console.log(`\nALL_MISSION_TOGGLE_PARITY_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('TEST_MISSION_TOGGLE_PARITY_FAILED:', err);
  process.exit(1);
});
