import '../env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import type { Mission } from '../../src/types';
import { resolveDbDriver } from '../db/dbDriver';
import { runPgMigrations } from '../db/migratePg';
import { createPgPool } from '../db/pgClient';
import type { PgClientLike } from '../db/pgHelpers';
import {
  TOTAL_CIRCUIT_POINTS,
  TOTAL_COMPLETION_POINTS,
  TOTAL_SPEED_BONUS_POINTS,
  TOTAL_UNLOCK_POINTS,
} from '../domain/circuitScoringMath';
import { asyncHandler } from '../http/asyncHandler';
import {
  type AuthRepository,
  createPgAuthRepository,
  createSqliteAuthRepository,
} from '../repositories/auth/authRepository';
import {
  createPgMissionEngineRepository,
  createSqliteMissionEngineRepository,
  getMissionEngineRepository,
  type MissionEngineRepository,
} from '../repositories/missionEngine/missionEngineRepository';
import { createAuthMiddlewares, hashPassword } from '../security/auth';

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

interface NormalizedCircuitItem {
  title: string;
  active: boolean;
  sequenceOrder: number | null;
  relativeWeight: number;
  unlockPoints: number;
  completionPoints: number;
  maxSpeedBonus: number;
  points: number;
}

function normalizeOfficialCircuit(missions: Mission[]): NormalizedCircuitItem[] {
  return missions
    .filter((m) => m.active && m.sequenceOrder !== undefined)
    .map((m) => ({
      title: m.title,
      active: m.active,
      sequenceOrder: m.sequenceOrder ?? null,
      relativeWeight: m.relativeWeight ?? 10,
      unlockPoints: m.unlockPoints ?? 0,
      completionPoints: m.completionPoints ?? 0,
      maxSpeedBonus: m.maxSpeedBonus ?? 0,
      points: m.points,
    }));
}

function assertValidCircuit1000(missions: Mission[], expectedCount: number): void {
  const official = missions.filter((m) => m.active && m.sequenceOrder !== undefined);
  assert.equal(official.length, expectedCount);
  assert.deepEqual(
    official.map((m) => m.sequenceOrder),
    Array.from({ length: expectedCount }, (_, i) => i + 1)
  );
  const sumUnlock = official.reduce((a, m) => a + (m.unlockPoints ?? 0), 0);
  const sumCompletion = official.reduce((a, m) => a + (m.completionPoints ?? 0), 0);
  const sumBonus = official.reduce((a, m) => a + (m.maxSpeedBonus ?? 0), 0);
  assert.equal(sumUnlock, TOTAL_UNLOCK_POINTS);
  assert.equal(sumCompletion, TOTAL_COMPLETION_POINTS);
  assert.equal(sumBonus, TOTAL_SPEED_BONUS_POINTS);
  assert.equal(sumUnlock + sumCompletion + sumBonus, TOTAL_CIRCUIT_POINTS);
  for (const m of official) {
    assert.equal(m.points, m.completionPoints);
  }
}

function createExpress34aApp(
  authRepo: AuthRepository,
  missionRepo: MissionEngineRepository
): express.Express {
  const app = express();
  app.use(express.json());
  const { requireAdmin } = createAuthMiddlewares(() => authRepo);

  app.post(
    '/api/missions',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await missionRepo.createMission(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.status(result.httpStatus).json(result.data);
    })
  );

  app.put(
    '/api/missions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await missionRepo.updateMission(String(req.params.id), req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.delete(
    '/api/missions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await missionRepo.deleteMission(String(req.params.id));
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/timers',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await missionRepo.getAdminTimers());
    })
  );

  app.put(
    '/api/admin/timers',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await missionRepo.updateAdminTimers(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: err.message, code: 'INTERNAL_TEST_ERROR' });
  });

  return app;
}

async function httpRequestJson(
  port: number,
  method: string,
  pathname: string,
  options?: { token?: string; body?: unknown }
): Promise<{ status: number; body: unknown }> {
  const payload = options?.body !== undefined ? JSON.stringify(options.body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers: {
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...(options?.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode || 0,
            body: text ? JSON.parse(text) : {},
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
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
  addCol('points_transactions', 'mission_id', 'TEXT');

  memDb
    .prepare(`
      INSERT INTO event_settings (
        id, event_name, edition_year, dates, location, city, description,
        active_period, scoring_rules_json, tie_breaker_criteria_json,
        rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
      ) VALUES (1, 'Evento 3.4A', 2026, '05/12/2026', 'Local', 'SP', 'Desc', 'Manhã', '[]', '[]', 0, 'Nota', 'Desc', 5)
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
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 0, '[]', '04/12/2026', 'Ativo', 1, 1, 0, 0)
  `);
  insUser.run('adm-1', 'Admin 1', 'Adm1', 'admin@test.local', hashPassword('AdminPassword123'), 'ADMIN', 'A1');
  insUser.run('part-1', 'Part 1', 'P1', 'part@test.local', hashPassword('PartPassword123'), 'PARTICIPANT', 'P1');

  const insMission = memDb.prepare(`
    INSERT INTO missions (
      id, title, description, startup_id, startup_name, category, points,
      estimated_time, status, period, completion_criteria, active, sequence_order,
      track_id, relative_weight, unlock_points, completion_points, max_speed_bonus
    ) VALUES (?, ?, 'Desc', 'st-1', 'Startup 1', 'Visita', ?, '5 min', 'Disponível', 'Dia 1', 'Crit', 1, ?, ?, ?, ?, ?, ?)
  `);
  insMission.run('ms-01', 'Oficial 1', 360, 1, 'trilha-a', 10, 40, 360, 100);
  insMission.run('ms-02', 'Oficial 2', 360, 2, 'trilha-a', 20, 40, 360, 100);
  insMission.run('ms-extra', 'Extra 1', 50, null, null, 10, 0, 50, 0);

  return memDb;
}

async function runCrudAndTimersSuite(
  label: string,
  authRepo: AuthRepository,
  missionRepo: MissionEngineRepository,
  hooks: {
    startActiveTimer: (missionId: string, durationSec: number) => Promise<void>;
    getStartedTimerDuration: (missionId: string) => Promise<number | null>;
    clearTimersAndActivity: () => Promise<void>;
    recordOfficialActivity: (missionId: string) => Promise<void>;
    recordExtraMissionHistory: (missionId: string) => Promise<void>;
  }
): Promise<{ circuitAfterCrud: NormalizedCircuitItem[] }> {
  const app = createExpress34aApp(authRepo, missionRepo);
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const port = addr.port;

    const adminSession = await authRepo.createSession({
      userId: 'adm-1',
      email: 'admin@test.local',
      role: 'ADMIN',
    });

    let createdOfficialId = '';
    let circuitAfterCrud: NormalizedCircuitItem[] = [];

    // 1. CRUD antes do início + compactação + redistribuição 1.000 pts
    await runTest(`[${label}] POST/PUT/DELETE de missões oficiais compactam sequência e mantêm soma 1.000 pts`, async () => {
      // Criar 3ª missão oficial na posição 5 (com lacuna) -> deve compactar para 1, 2, 3 e somar 1.000 pts
      const createRes = await httpRequestJson(port, 'POST', '/api/missions', {
        token: adminSession.token,
        body: {
          missionType: 'official',
          title: 'Oficial 3',
          description: 'Desc 3',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 5,
          trackId: 'trilha-a',
          relativeWeight: 30,
        },
      });
      assert.equal(createRes.status, 201);
      createdOfficialId = String((createRes.body as Record<string, unknown>).id);
      assert.equal((createRes.body as Record<string, unknown>).sequenceOrder, 3);

      // Posição duplicada -> 409 SEQUENCE_ORDER_DUPLICATE
      const dupRes = await httpRequestJson(port, 'POST', '/api/missions', {
        token: adminSession.token,
        body: {
          missionType: 'official',
          title: 'Dup',
          description: 'Desc',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 2,
          trackId: 'trilha-a',
        },
      });
      assert.equal(dupRes.status, 409);
      assert.equal((dupRes.body as Record<string, unknown>).code, 'SEQUENCE_ORDER_DUPLICATE');

      // Editar peso da 3ª missão oficial (30 -> 50) -> redistribui 1.000 pts
      const putRes = await httpRequestJson(port, 'PUT', `/api/missions/${createdOfficialId}`, {
        token: adminSession.token,
        body: { relativeWeight: 50, title: 'Oficial 3 Editada' },
      });
      assert.equal(putRes.status, 200);
      assertValidCircuit1000(putRes.body as Mission[], 3);

      // Criar 4ª oficial e excluí-la -> volta para 3 oficiais com soma 1.000 pts
      const createTemp = await httpRequestJson(port, 'POST', '/api/missions', {
        token: adminSession.token,
        body: {
          missionType: 'official',
          title: 'Oficial Temp',
          description: 'Temp',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 4,
          trackId: 'trilha-a',
          relativeWeight: 10,
        },
      });
      assert.equal(createTemp.status, 201);
      const tempId = String((createTemp.body as Record<string, unknown>).id);

      const delTemp = await httpRequestJson(port, 'DELETE', `/api/missions/${tempId}`, {
        token: adminSession.token,
      });
      assert.equal(delTemp.status, 200);
      assertValidCircuit1000(delTemp.body as Mission[], 3);
      circuitAfterCrud = normalizeOfficialCircuit(delTemp.body as Mission[]);
    });

    // 2. Timers administrativos: GET/PUT sem timer ativo e com timer ativo (409 + atomicidade + duração já iniciada preservada)
    await runTest(`[${label}] Timers administrativos: consulta, atualização, bloqueio 409 e preservação de timer iniciado`, async () => {
      const getRes = await httpRequestJson(port, 'GET', '/api/admin/timers', {
        token: adminSession.token,
      });
      assert.equal(getRes.status, 200);
      assert.equal((getRes.body as Record<string, unknown>).defaultTimerMinutes, 5);

      const putOk = await httpRequestJson(port, 'PUT', '/api/admin/timers', {
        token: adminSession.token,
        body: { defaultTimerMinutes: 7, missionTimers: { 'ms-02': 12 } },
      });
      assert.equal(putOk.status, 200);
      assert.equal((putOk.body as Record<string, unknown>).defaultTimerMinutes, 7);

      // Inicia timer ativo na ms-01 (herda global) com duration_seconds = 420
      await hooks.startActiveTimer('ms-01', 420);

      // Tentar mudar global com timer ativo em missão que herda global -> 409 MISSION_TIMER_IN_PROGRESS
      const putGlobalBlocked = await httpRequestJson(port, 'PUT', '/api/admin/timers', {
        token: adminSession.token,
        body: { defaultTimerMinutes: 9 },
      });
      assert.equal(putGlobalBlocked.status, 409);
      assert.equal(
        (putGlobalBlocked.body as Record<string, unknown>).code,
        'MISSION_TIMER_IN_PROGRESS'
      );

      // Tentar mudar individual da ms-01 com timer ativo -> 409 e NÃO altera defaultTimerMinutes nem ms-01
      const putIndBlocked = await httpRequestJson(port, 'PUT', '/api/admin/timers', {
        token: adminSession.token,
        body: { missionTimers: { 'ms-01': 15 } },
      });
      assert.equal(putIndBlocked.status, 409);
      assert.equal(
        (putIndBlocked.body as Record<string, unknown>).code,
        'MISSION_TIMER_IN_PROGRESS'
      );

      // Alterar timer de ms-02 (que NÃO está em andamento) é permitido e NÃO altera duration_seconds da ms-01 iniciada
      const putOtherOk = await httpRequestJson(port, 'PUT', '/api/admin/timers', {
        token: adminSession.token,
        body: { missionTimers: { 'ms-02': 15 } },
      });
      assert.equal(putOtherOk.status, 200);
      assert.equal(await hooks.getStartedTimerDuration('ms-01'), 420);

      await hooks.clearTimersAndActivity();
    });

    // 3. Bloqueio CIRCUIT_LOCKED após atividade oficial + edição permitida de título/descrição/timer
    await runTest(`[${label}] Bloqueio CIRCUIT_LOCKED em POST/PUT/DELETE e permissão controlada de título/timer`, async () => {
      await hooks.recordOfficialActivity('ms-01');

      const postLocked = await httpRequestJson(port, 'POST', '/api/missions', {
        token: adminSession.token,
        body: {
          missionType: 'official',
          title: 'Bloqueada',
          description: 'Desc',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 4,
          trackId: 'trilha-a',
        },
      });
      assert.equal(postLocked.status, 409);
      assert.equal((postLocked.body as Record<string, unknown>).code, 'CIRCUIT_LOCKED');

      const putPointsLocked = await httpRequestJson(port, 'PUT', '/api/missions/ms-01', {
        token: adminSession.token,
        body: { points: 999 },
      });
      assert.equal(putPointsLocked.status, 409);
      assert.equal((putPointsLocked.body as Record<string, unknown>).code, 'CIRCUIT_LOCKED');

      const delLocked = await httpRequestJson(port, 'DELETE', '/api/missions/ms-01', {
        token: adminSession.token,
      });
      assert.equal(delLocked.status, 409);
      assert.equal((delLocked.body as Record<string, unknown>).code, 'CIRCUIT_LOCKED');

      // Edição de título/descrição/timer em oficial sem timer ativo continua permitida
      const putTitleOk = await httpRequestJson(port, 'PUT', '/api/missions/ms-02', {
        token: adminSession.token,
        body: { title: 'Oficial 2 Renomeada', timerMinutes: 10 },
      });
      assert.equal(putTitleOk.status, 200);
      const renamed = (putTitleOk.body as Mission[]).find((m) => m.id === 'ms-02');
      assert.equal(renamed?.title, 'Oficial 2 Renomeada');
      assert.equal(renamed?.timerMinutes, 10);

      // No PostgreSQL, excluir missão extra com histórico vinculado retorna 409 MISSION_HAS_AUDIT_HISTORY
      if (missionRepo.driver === 'postgres') {
        await hooks.recordExtraMissionHistory('ms-extra');
        const delHistory = await httpRequestJson(port, 'DELETE', '/api/missions/ms-extra', {
          token: adminSession.token,
        });
        assert.equal(delHistory.status, 409);
        assert.equal(
          (delHistory.body as Record<string, unknown>).code,
          'MISSION_HAS_AUDIT_HISTORY'
        );
      }
    });

    return { circuitAfterCrud };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL não configurada no ambiente local para teste isolado PostgreSQL.');
  }

  await runTest('DB_DRIVER padrão continua sqlite e getMissionEngineRepository seleciona sqlite', () => {
    assert.equal(resolveDbDriver({}), 'sqlite');
    assert.equal(getMissionEngineRepository({}).driver, 'sqlite');
  });

  // 1. SQLite (:memory:)
  const memDb = createSeededSqliteDb();
  let sqliteCircuit: NormalizedCircuitItem[] = [];
  try {
    const authSqlite = createSqliteAuthRepository(memDb);
    const missionSqlite = createSqliteMissionEngineRepository(memDb);
    const res = await runCrudAndTimersSuite('SQLite', authSqlite, missionSqlite, {
      async startActiveTimer(missionId, durationSec) {
        const now = Date.now();
        memDb
          .prepare(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, started_at_ms, duration_seconds, target_end_at_ms
             ) VALUES ('pm-t1', 'part-1', ?, 1, 'Em andamento', ?, ?, ?)`
          )
          .run(missionId, now, durationSec, now + durationSec * 1000);
      },
      async getStartedTimerDuration(missionId) {
        const r = memDb
          .prepare('SELECT duration_seconds FROM participant_missions WHERE mission_id = ? LIMIT 1')
          .get(missionId) as { duration_seconds: number | null } | undefined;
        return r?.duration_seconds ?? null;
      },
      async clearTimersAndActivity() {
        memDb.prepare('DELETE FROM participant_missions').run();
      },
      async recordOfficialActivity(missionId) {
        memDb
          .prepare(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, started_at_ms, completed_at_ms
             ) VALUES ('pm-done', 'part-1', ?, 1, 'Concluída', ?, ?)`
          )
          .run(missionId, Date.now() - 10_000, Date.now());
      },
      async recordExtraMissionHistory() {
        // validado no PostgreSQL (ON DELETE RESTRICT)
      },
    });
    sqliteCircuit = res.circuitAfterCrud;
  } finally {
    memDb.close();
  }

  // 2. PostgreSQL 17.12 real em schema temporário isolado
  const schemaName = `test_pg_m34a_${Date.now()}`;
  assert.match(schemaName, /^test_pg_m34a_[0-9]+$/);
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
  console.log(`ISOLATED_34A_PG_SCHEMA=${schemaName}`);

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
      ) VALUES (1, 'default', 'Evento 3.4A', 2026, '05/12/2026', 'Local', 'SP', 'Desc', 'Manhã', '[]'::jsonb, '[]'::jsonb, FALSE, 'Nota', 'Desc', 5)
    `);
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
        ) VALUES
          ('adm-1', 'default', 'Admin 1', 'Adm1', 'admin@test.local', $1, 'ADMIN', 'A1', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE),
          ('part-1', 'default', 'Part 1', 'P1', 'part@test.local', $2, 'PARTICIPANT', 'P1', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE)
      `,
      [hashPassword('AdminPassword123'), hashPassword('PartPassword123')]
    );
    await execInSchema(`
      INSERT INTO missions (
        id, event_id, title, description, startup_id, startup_name, category, points,
        estimated_time, status, period, completion_criteria, active, sequence_order,
        track_id, relative_weight, unlock_points, completion_points, max_speed_bonus
      ) VALUES
        ('ms-01', 'default', 'Oficial 1', 'Desc', 'st-1', 'Startup 1', 'Visita', 360, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 1, 'trilha-a', 10, 40, 360, 100),
        ('ms-02', 'default', 'Oficial 2', 'Desc', 'st-1', 'Startup 1', 'Visita', 360, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 2, 'trilha-a', 20, 40, 360, 100),
        ('ms-extra', 'default', 'Extra 1', 'Desc', 'st-1', 'Startup 1', 'Visita', 50, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, NULL, NULL, 10, 0, 50, 0)
    `);

    const authPg = createPgAuthRepository(pool, { schemaName });
    const missionPg = createPgMissionEngineRepository(pool, { schemaName });

    // Concorrência administrativa (antes de iniciar o circuito): 2 criações concorrentes com mesma posição -> 1 sucesso (201) + 1 conflito (409)
    await runTest('[PostgreSQL-17.12] Concorrência administrativa: pg_advisory_xact_lock serializa POSTs concorrentes sem inconsistência', async () => {
      const [r1, r2] = await Promise.all([
        missionPg.createMission({
          missionType: 'official',
          title: 'Concorrente A',
          description: 'A',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 3,
          trackId: 'trilha-a',
          relativeWeight: 15,
        }),
        missionPg.createMission({
          missionType: 'official',
          title: 'Concorrente B',
          description: 'B',
          startupId: 'st-1',
          startupName: 'Startup 1',
          category: 'Visita',
          sequenceOrder: 3,
          trackId: 'trilha-a',
          relativeWeight: 15,
        }),
      ]);

      const statuses = [r1.httpStatus, r2.httpStatus].sort();
      assert.deepEqual(statuses, [201, 409]);

      const winner = r1.ok ? r1.data : r2.ok ? r2.data : null;
      assert.ok(winner);
      const delWinner = await missionPg.deleteMission(winner.id);
      assert.equal(delWinner.ok, true);
      if (delWinner.ok) {
        assertValidCircuit1000(delWinner.data, 2);
      }
    });

    // Rollback integral em falha intermediária no PostgreSQL real
    await runTest('[PostgreSQL-17.12] Rollback integral: falha no meio do recálculo em POST reverte inserção e pontuações', async () => {
      const beforeRows = (await execInSchema('SELECT id, title, sequence_order, points FROM missions ORDER BY id')).rows;
      const faultyPool = {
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
                throw new Error('SIMULATED_34A_RECALC_ERROR');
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
        () =>
          faultyRepo.createMission({
            missionType: 'official',
            title: 'Deve Reverter',
            description: 'Desc',
            startupId: 'st-1',
            startupName: 'Startup 1',
            category: 'Visita',
            sequenceOrder: 3,
            trackId: 'trilha-a',
            relativeWeight: 25,
          }),
        /SIMULATED_34A_RECALC_ERROR/
      );

      const afterRows = (await execInSchema('SELECT id, title, sequence_order, points FROM missions ORDER BY id')).rows;
      assert.deepEqual(afterRows, beforeRows);
    });

    // Suíte completa HTTP + paridade com SQLite
    const pgRes = await runCrudAndTimersSuite('PostgreSQL-17.12', authPg, missionPg, {
      async startActiveTimer(missionId, durationSec) {
        const now = Date.now();
        await execInSchema(
          `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, started_at_ms, duration_seconds, target_end_at_ms
           ) VALUES ('pm-t1', 'part-1', $1, 1, 'Em andamento', $2, $3, $4)`,
          [missionId, now, durationSec, now + durationSec * 1000]
        );
      },
      async getStartedTimerDuration(missionId) {
        const r = await execInSchema(
          'SELECT duration_seconds FROM participant_missions WHERE mission_id = $1 LIMIT 1',
          [missionId]
        );
        const val = (r.rows[0] as { duration_seconds?: number | null } | undefined)?.duration_seconds;
        return val !== undefined && val !== null ? Number(val) : null;
      },
      async clearTimersAndActivity() {
        await execInSchema('DELETE FROM participant_missions');
      },
      async recordOfficialActivity(missionId) {
        await execInSchema(
          `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, started_at_ms, completed_at_ms
           ) VALUES ('pm-done', 'part-1', $1, 1, 'Concluída', $2, $3)`,
          [missionId, Date.now() - 10_000, Date.now()]
        );
      },
      async recordExtraMissionHistory(missionId) {
        await execInSchema(
          `INSERT INTO mission_completions (
             id, event_id, participant_id, participant_name, mission_id, mission_title,
             startup_id, startup_name, submitted_at, evidence_description, evidence_code,
             points_awarded, status
           ) VALUES (
             'mc-hist-34a', 'default', 'part-1', 'Part 1', $1, 'Extra 1',
             'st-1', 'Startup 1', '04/12/2026', 'Evidência histórica', 'EV-34A',
             50, 'Aprovada'
           )`,
          [missionId]
        );
      },
    });

    await runTest('Paridade exata SQLite vs PostgreSQL-17.12: compactação e distribuição dos 1.000 pts idênticas', () => {
      assert.deepEqual(pgRes.circuitAfterCrud, sqliteCircuit);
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

  console.log(`\nALL_MISSION_ENGINE_34A_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('TEST_MISSION_ENGINE_34A_FAILED:', err);
  process.exit(1);
});
