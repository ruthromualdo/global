import '../env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import { resolveDbDriver } from '../db/dbDriver';
import { runPgMigrations } from '../db/migratePg';
import { createPgPool } from '../db/pgClient';
import type { PgPoolLike } from '../db/pgHelpers';
import { asyncHandler } from '../http/asyncHandler';
import {
  type AuthRepository,
  createPgAuthRepository,
  createSqliteAuthRepository,
} from '../repositories/auth/authRepository';
import {
  type CatalogAdminRepository,
  createPgCatalogAdminRepository,
  createSqliteCatalogAdminRepository,
  getCatalogAdminRepository,
  normalizeAdminUserRoleValue,
} from '../repositories/catalogAdmin/catalogAdminRepository';
import {
  createAuthMiddlewares,
  hashPassword,
  type RequestWithAuth,
  resolveSessionFromRequestAsync,
} from '../security/auth';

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

function createCatalogAdminApp(
  authRepo: AuthRepository,
  catalogRepo: CatalogAdminRepository
): express.Express {
  const app = express();
  app.use(express.json());

  const { requireAdmin } = createAuthMiddlewares(() => authRepo);

  app.get(
    '/api/startups',
    asyncHandler(async (req, res) => {
      const session = await resolveSessionFromRequestAsync(req, authRepo);
      res.json(await catalogRepo.listStartups(session?.role === 'ADMIN'));
    })
  );

  app.post(
    '/api/startups',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.status(201).json(await catalogRepo.createStartup(req.body));
    })
  );

  app.put(
    '/api/startups/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.updateStartup(String(req.params.id), req.body);
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.patch(
    '/api/startups/:id/toggle',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.toggleStartupActive(String(req.params.id));
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }
      res.json(result.data);
    })
  );

  app.delete(
    '/api/startups/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.deleteStartup(String(req.params.id));
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/missions',
    asyncHandler(async (req, res) => {
      const session = await resolveSessionFromRequestAsync(req, authRepo);
      if (session?.role === 'ADMIN') {
        res.json(await catalogRepo.listAllMissions());
        return;
      }
      res.json(await catalogRepo.listActiveMissions());
    })
  );

  app.patch(
    '/api/missions/:id/toggle',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.toggleMissionActive(String(req.params.id));
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/settings',
    asyncHandler(async (_req, res) => {
      const settings = await catalogRepo.getEventSettings();
      if (!settings) {
        res.status(404).json({ error: 'Configurações do evento não encontradas.' });
        return;
      }
      res.json(settings);
    })
  );

  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.updateEventSettings(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/governance',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await catalogRepo.listGovernancePlans());
    })
  );

  app.put(
    '/api/admin/governance/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.updateGovernancePlan(String(req.params.id), req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }
      res.json(result.data);
    })
  );

  app.get(
    '/api/admin/users',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const roleFilter = req.query.role ? normalizeAdminUserRoleValue(req.query.role) : null;
      if (req.query.role && !roleFilter) {
        res.status(400).json({ error: 'Filtro de perfil inválido.', code: 'INVALID_ROLE_FILTER' });
        return;
      }
      res.json(await catalogRepo.listAdminUsers(roleFilter));
    })
  );

  app.post(
    '/api/admin/users',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await catalogRepo.createAdminUser(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.status(result.httpStatus).json(result.data);
    })
  );

  app.put(
    '/api/admin/users/:id',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const result = await catalogRepo.updateAdminUser(
        String(req.params.id),
        req.authSession?.userId,
        req.body || {}
      );
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error, code: result.code });
        return;
      }
      res.json(result.data);
    })
  );

  app.delete(
    '/api/admin/users/:id',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const result = await catalogRepo.deleteAdminUser(
        String(req.params.id),
        req.authSession?.userId
      );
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

async function runDriverSuite(
  label: string,
  authRepo: AuthRepository,
  catalogRepo: CatalogAdminRepository,
  hooks: {
    startActiveTimerForDefaultMission: () => Promise<void>;
    clearActiveTimer: () => Promise<void>;
    recordOfficialMissionActivity: () => Promise<void>;
    recordStartupAuditHistory: (startupId: string) => Promise<void>;
    recordUserAuditHistory: (userId: string) => Promise<void>;
  }
): Promise<void> {
  const app = createCatalogAdminApp(authRepo, catalogRepo);
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const port = addr.port;

    const adminSession = await authRepo.createSession({
      userId: 'adm-1',
      email: 'admin1@test.local',
      role: 'ADMIN',
    });
    const partSession = await authRepo.createSession({
      userId: 'part-1',
      email: 'part@test.local',
      role: 'PARTICIPANT',
    });

    // 1. RBAC
    await runTest(`[${label}] RBAC bloqueia anônimo (401) e PARTICIPANT (403) em rotas admin`, async () => {
      const noAuth = await httpRequestJson(port, 'GET', '/api/admin/governance');
      assert.equal(noAuth.status, 401);

      const partForbidden = await httpRequestJson(port, 'GET', '/api/admin/users', {
        token: partSession.token,
      });
      assert.equal(partForbidden.status, 403);
      assert.equal((partForbidden.body as Record<string, unknown>).code, 'FORBIDDEN_ADMIN_ONLY');
    });

    // 2. Settings
    await runTest(`[${label}] Leitura e atualização de configurações + bloqueio por cronômetro ativo`, async () => {
      const getRes = await httpRequestJson(port, 'GET', '/api/admin/settings');
      assert.equal(getRes.status, 200);
      assert.equal((getRes.body as Record<string, unknown>).eventName, 'Evento Teste');

      const updRes = await httpRequestJson(port, 'PUT', '/api/admin/settings', {
        token: adminSession.token,
        body: {
          eventName: 'Evento Atualizado 3.3',
          rewardsEnabled: true,
          scoringRules: [{ id: 'r1', title: 'Regra 1' }],
          defaultMissionTimerMinutes: 8,
        },
      });
      assert.equal(updRes.status, 200);
      assert.equal((updRes.body as Record<string, unknown>).eventName, 'Evento Atualizado 3.3');
      assert.equal((updRes.body as Record<string, unknown>).defaultMissionTimerMinutes, 8);

      // Com cronômetro ativo, alterar defaultMissionTimerMinutes retorna 409
      await hooks.startActiveTimerForDefaultMission();
      const lockedRes = await httpRequestJson(port, 'PUT', '/api/admin/settings', {
        token: adminSession.token,
        body: { defaultMissionTimerMinutes: 10 },
      });
      assert.equal(lockedRes.status, 409);
      assert.equal((lockedRes.body as Record<string, unknown>).code, 'MISSION_TIMER_IN_PROGRESS');
      await hooks.clearActiveTimer();
    });

    // 3. Startups
    await runTest(`[${label}] CRUD de startups, visibilidade público vs ADMIN e conflito FK`, async () => {
      const pubBefore = await httpRequestJson(port, 'GET', '/api/startups');
      assert.equal(pubBefore.status, 200);
      assert.equal((pubBefore.body as unknown[]).length, 1);

      const admBefore = await httpRequestJson(port, 'GET', '/api/startups', {
        token: adminSession.token,
      });
      assert.equal((admBefore.body as unknown[]).length, 2);

      const created = await httpRequestJson(port, 'POST', '/api/startups', {
        token: adminSession.token,
        body: { name: 'Startup Nova', shortName: 'Nova', availablePoints: 300 },
      });
      assert.equal(created.status, 201);
      const createdId = String((created.body as Record<string, unknown>).id);

      const notFoundUpd = await httpRequestJson(port, 'PUT', '/api/startups/st-inexistente', {
        token: adminSession.token,
        body: { name: 'X' },
      });
      assert.equal(notFoundUpd.status, 404);

      const updated = await httpRequestJson(port, 'PUT', `/api/startups/${createdId}`, {
        token: adminSession.token,
        body: { name: 'Startup Nova Editada' },
      });
      assert.equal(updated.status, 200);

      const toggled = await httpRequestJson(port, 'PATCH', `/api/startups/${createdId}/toggle`, {
        token: adminSession.token,
      });
      assert.equal(toggled.status, 200);
      const foundToggled = (toggled.body as Array<Record<string, unknown>>).find(
        (s) => s.id === createdId
      );
      assert.equal(foundToggled?.active, false);

      const deleted = await httpRequestJson(port, 'DELETE', `/api/startups/${createdId}`, {
        token: adminSession.token,
      });
      assert.equal(deleted.status, 200);
      assert.equal(
        (deleted.body as Array<Record<string, unknown>>).some((s) => s.id === createdId),
        false
      );

      // No PostgreSQL, tentar excluir startup vinculada a histórico auditável (ON DELETE RESTRICT) gera 409 STARTUP_IN_USE
      if (catalogRepo.driver === 'postgres') {
        await hooks.recordStartupAuditHistory('st-active');
        const fkConflict = await httpRequestJson(port, 'DELETE', '/api/startups/st-active', {
          token: adminSession.token,
        });
        assert.equal(fkConflict.status, 409);
        assert.equal((fkConflict.body as Record<string, unknown>).code, 'STARTUP_IN_USE');
      }
    });

    // 4. Catálogo de Missões
    await runTest(`[${label}] Listagem público vs ADMIN e toggle de missões com proteção CIRCUIT_LOCKED`, async () => {
      const pubMissions = await httpRequestJson(port, 'GET', '/api/missions');
      assert.equal(pubMissions.status, 200);
      assert.equal((pubMissions.body as unknown[]).length, 2); // 1 oficial ativa + 1 extra ativa

      const admMissions = await httpRequestJson(port, 'GET', '/api/missions', {
        token: adminSession.token,
      });
      assert.equal((admMissions.body as unknown[]).length, 3); // inclui 1 inativa

      const notFound = await httpRequestJson(port, 'PATCH', '/api/missions/ms-nao-existe/toggle', {
        token: adminSession.token,
      });
      assert.equal(notFound.status, 404);

      // Toggle missão extra funciona
      const toggleExtra = await httpRequestJson(port, 'PATCH', '/api/missions/ms-extra/toggle', {
        token: adminSession.token,
      });
      assert.equal(toggleExtra.status, 200);
      const extraAfter = (toggleExtra.body as Array<Record<string, unknown>>).find(
        (m) => m.id === 'ms-extra'
      );
      assert.equal(extraAfter?.active, false);

      // Após atividade em missão oficial, toggle de missão oficial é bloqueado com 409 CIRCUIT_LOCKED
      await hooks.recordOfficialMissionActivity();
      const lockedOfficial = await httpRequestJson(
        port,
        'PATCH',
        '/api/missions/ms-official-1/toggle',
        { token: adminSession.token }
      );
      assert.equal(lockedOfficial.status, 409);
      assert.equal((lockedOfficial.body as Record<string, unknown>).code, 'CIRCUIT_LOCKED');
    });

    // 5. Governança
    await runTest(`[${label}] Leitura e atualização de planos de governança (JSONB e 404)`, async () => {
      const listRes = await httpRequestJson(port, 'GET', '/api/admin/governance', {
        token: adminSession.token,
      });
      assert.equal(listRes.status, 200);
      assert.equal((listRes.body as unknown[]).length, 1);

      const notFound = await httpRequestJson(port, 'PUT', '/api/admin/governance/gov-404', {
        token: adminSession.token,
        body: { status: 'Concluído' },
      });
      assert.equal(notFound.status, 404);

      const updRes = await httpRequestJson(port, 'PUT', '/api/admin/governance/gov-1', {
        token: adminSession.token,
        body: {
          status: 'Em andamento',
          relatedDocuments: ['doc-a.pdf', 'doc-b.pdf'],
        },
      });
      assert.equal(updRes.status, 200);
      const plan = (updRes.body as Array<Record<string, unknown>>)[0];
      assert.equal(plan.status, 'Em andamento');
      assert.deepEqual(plan.relatedDocuments, ['doc-a.pdf', 'doc-b.pdf']);
    });

    // 6. Usuários Administrativos
    await runTest(`[${label}] CRUD de usuários administrativos, proteções de admin, conflito e revogação`, async () => {
      const invalidFilter = await httpRequestJson(port, 'GET', '/api/admin/users?role=INVALID', {
        token: adminSession.token,
      });
      assert.equal(invalidFilter.status, 400);
      assert.equal((invalidFilter.body as Record<string, unknown>).code, 'INVALID_ROLE_FILTER');

      const adminsOnly = await httpRequestJson(port, 'GET', '/api/admin/users?role=ADMIN', {
        token: adminSession.token,
      });
      assert.equal(adminsOnly.status, 200);
      assert.equal((adminsOnly.body as unknown[]).length, 1);

      // Criar novo usuário STARTUP com startup válida
      const created = await httpRequestJson(port, 'POST', '/api/admin/users', {
        token: adminSession.token,
        body: {
          name: 'Gestor Startup',
          email: 'gestor@startup.local',
          role: 'STARTUP',
          startupId: 'st-active',
          password: 'StartupPassword123',
        },
      });
      assert.equal(created.status, 201);
      const createdUserId = String((created.body as Record<string, unknown>).id);

      // E-mail duplicado -> 409
      const dupEmail = await httpRequestJson(port, 'POST', '/api/admin/users', {
        token: adminSession.token,
        body: {
          name: 'Duplicado',
          email: 'gestor@startup.local',
          role: 'PARTICIPANT',
          password: 'StartupPassword123',
        },
      });
      assert.equal(dupEmail.status, 409);

      // Auto-rebaixamento bloqueado -> 400
      const selfDemote = await httpRequestJson(port, 'PUT', '/api/admin/users/adm-1', {
        token: adminSession.token,
        body: { role: 'PARTICIPANT' },
      });
      assert.equal(selfDemote.status, 400);

      // Auto-exclusão bloqueada -> 400
      const selfDel = await httpRequestJson(port, 'DELETE', '/api/admin/users/adm-1', {
        token: adminSession.token,
      });
      assert.equal(selfDel.status, 400);

      // Editar usuário criado e verificar revogação de sessão ao trocar senha
      const userSess = await authRepo.createSession({
        userId: createdUserId,
        email: 'gestor@startup.local',
        role: 'STARTUP',
      });
      const updUser = await httpRequestJson(port, 'PUT', `/api/admin/users/${createdUserId}`, {
        token: adminSession.token,
        body: { name: 'Gestor Startup Editado', password: 'NewStartupPassword999' },
      });
      assert.equal(updUser.status, 200);
      assert.equal(await authRepo.resolveSessionByRawToken(userSess.token), null);

      // Excluir usuário sem histórico -> 200
      const delUser = await httpRequestJson(port, 'DELETE', `/api/admin/users/${createdUserId}`, {
        token: adminSession.token,
      });
      assert.equal(delUser.status, 200);

      // No PostgreSQL, tentar excluir usuário com histórico auditável retorna 409 USER_HAS_AUDIT_HISTORY
      if (catalogRepo.driver === 'postgres') {
        await hooks.recordUserAuditHistory('part-1');
        const fkUser = await httpRequestJson(port, 'DELETE', '/api/admin/users/part-1', {
          token: adminSession.token,
        });
        assert.equal(fkUser.status, 409);
        assert.equal((fkUser.body as Record<string, unknown>).code, 'USER_HAS_AUDIT_HISTORY');
      }
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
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
  addCol('startups', 'instagram_url', 'TEXT');
  addCol('startups', 'logo_path', 'TEXT');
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
      ) VALUES (1, 'Evento Teste', 2026, '05/12/2026', 'Local', 'SP', 'Desc', 'Manhã', '[]', '[]', 0, 'Nota', 'Desc', 5)
    `)
    .run();

  memDb
    .prepare(`
      INSERT INTO startups (
        id, name, short_name, tagline, description, category, solution_presentation,
        booth_number, logo_text, available_points, active, is_configurable_guest
      ) VALUES
        ('st-active', 'Startup Ativa', 'Ativa', 'Tag', 'Desc', 'Cat', 'Sol', 'B1', 'AT', 500, 1, 0),
        ('st-inactive', 'Startup Inativa', 'Inat', 'Tag', 'Desc', 'Cat', 'Sol', 'B2', 'IN', 500, 0, 0)
    `)
    .run();

  memDb
    .prepare(`
      INSERT INTO missions (
        id, title, description, startup_id, startup_name, category, points,
        estimated_time, status, period, completion_criteria, active, sequence_order,
        unlock_points, completion_points, max_speed_bonus
      ) VALUES
        ('ms-official-1', 'Missão Oficial 1', 'Desc', 'st-active', 'Startup Ativa', 'Visita', 720, '5 min', 'Disponível', 'Dia 1', 'Crit', 1, 1, 80, 720, 200),
        ('ms-extra', 'Missão Extra', 'Desc', 'st-active', 'Startup Ativa', 'Extra', 50, '5 min', 'Disponível', 'Dia 1', 'Crit', 1, NULL, 0, 50, 0),
        ('ms-inactive', 'Missão Inativa', 'Desc', 'st-active', 'Startup Ativa', 'Extra', 50, '5 min', 'Disponível', 'Dia 1', 'Crit', 0, NULL, 0, 50, 0)
    `)
    .run();

  memDb
    .prepare(`
      INSERT INTO governance_plans (
        id, code, name, objective, description, responsible, indicators, status, related_documents_json
      ) VALUES ('gov-1', 'G-01', 'Plano 1', 'Obj', 'Desc', 'Resp', 'Ind', 'Planejado', '[]')
    `)
    .run();

  const insertUser = memDb.prepare(`
    INSERT INTO participants (
      id, name, nickname, email, password_hash, role, avatar, points,
      ranking_position, completed_missions_count, visited_startups_json,
      registered_at, status, show_nickname_in_public_ranking,
      allow_activity_notifications, share_startup_interests, is_current_session
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 0, '[]', '04/12/2026', 'Ativo', 1, 1, 0, 0)
  `);
  insertUser.run('adm-1', 'Admin 1', 'Adm1', 'admin1@test.local', hashPassword('AdminPassword123'), 'ADMIN', 'A1');
  insertUser.run('part-1', 'Participante 1', 'Part1', 'part@test.local', hashPassword('PartPassword123'), 'PARTICIPANT', 'P1');

  return memDb;
}

async function runConnectionFailureTest(): Promise<void> {
  await runTest('[PG-Mock] Falha de conexão/transação é encaminhada ao error handler do Express 4', async () => {
    const failingPool: PgPoolLike & { query: () => Promise<never> } = {
      async connect() {
        throw new Error('PG_POOL_CONNECT_FAILURE_33');
      },
      async query() {
        throw new Error('PG_QUERY_FAILURE_33');
      },
    };
    const authRepo = createPgAuthRepository(failingPool);
    const catalogRepo = createPgCatalogAdminRepository(failingPool);
    const app = createCatalogAdminApp(authRepo, catalogRepo);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const res = await httpRequestJson(addr.port, 'GET', '/api/admin/settings');
      assert.equal(res.status, 500);
      assert.equal((res.body as Record<string, unknown>).code, 'INTERNAL_TEST_ERROR');
      assert.match(String((res.body as Record<string, unknown>).error), /PG_QUERY_FAILURE_33/);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
}

async function runRealSupabasePgTests(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL não configurada no ambiente local para o teste isolado PostgreSQL.');
  }

  const schemaName = `test_pg_catadm_${Date.now()}`;
  assert.match(schemaName, /^test_pg_catadm_[0-9]+$/);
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
  console.log(`ISOLATED_CATADM_PG_SCHEMA=${schemaName}`);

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
      INSERT INTO event_settings (
        id, event_id, event_name, edition_year, dates, location, city, description,
        active_period, scoring_rules_json, tie_breaker_criteria_json,
        rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
      ) VALUES (1, 'default', 'Evento Teste', 2026, '05/12/2026', 'Local', 'SP', 'Desc', 'Manhã', '[]'::jsonb, '[]'::jsonb, FALSE, 'Nota', 'Desc', 5)
    `);

    await execInSchema(`
      INSERT INTO startups (
        id, event_id, name, short_name, tagline, description, category, solution_presentation,
        booth_number, logo_text, available_points, active, is_configurable_guest
      ) VALUES
        ('st-active', 'default', 'Startup Ativa', 'Ativa', 'Tag', 'Desc', 'Cat', 'Sol', 'B1', 'AT', 500, TRUE, FALSE),
        ('st-inactive', 'default', 'Startup Inativa', 'Inat', 'Tag', 'Desc', 'Cat', 'Sol', 'B2', 'IN', 500, FALSE, FALSE)
    `);

    await execInSchema(`
      INSERT INTO missions (
        id, event_id, title, description, startup_id, startup_name, category, points,
        estimated_time, status, period, completion_criteria, active, sequence_order,
        unlock_points, completion_points, max_speed_bonus
      ) VALUES
        ('ms-official-1', 'default', 'Missão Oficial 1', 'Desc', 'st-active', 'Startup Ativa', 'Visita', 720, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, 1, 80, 720, 200),
        ('ms-extra', 'default', 'Missão Extra', 'Desc', 'st-active', 'Startup Ativa', 'Extra', 50, '5 min', 'Disponível', 'Dia 1', 'Crit', TRUE, NULL, 0, 50, 0),
        ('ms-inactive', 'default', 'Missão Inativa', 'Desc', 'st-active', 'Startup Ativa', 'Extra', 50, '5 min', 'Disponível', 'Dia 1', 'Crit', FALSE, NULL, 0, 50, 0)
    `);

    await execInSchema(`
      INSERT INTO governance_plans (
        id, event_id, code, name, objective, description, responsible, indicators, status, related_documents_json
      ) VALUES ('gov-1', 'default', 'G-01', 'Plano 1', 'Obj', 'Desc', 'Resp', 'Ind', 'Planejado', '[]'::jsonb)
    `);

    await execInSchema(
      `
        INSERT INTO participants (
          id, event_id, name, nickname, email, password_hash, role, avatar, points,
          ranking_position, completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session
        ) VALUES
          ('adm-1', 'default', 'Admin 1', 'Adm1', 'admin1@test.local', $1, 'ADMIN', 'A1', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE),
          ('part-1', 'default', 'Participante 1', 'Part1', 'part@test.local', $2, 'PARTICIPANT', 'P1', 0, 1, 0, '[]'::jsonb, '04/12/2026', 'Ativo', TRUE, TRUE, FALSE, FALSE)
      `,
      [hashPassword('AdminPassword123'), hashPassword('PartPassword123')]
    );

    const authRepo = createPgAuthRepository(pool, { schemaName });
    const catalogRepo = createPgCatalogAdminRepository(pool, { schemaName });

    await runDriverSuite('PostgreSQL-17.12', authRepo, catalogRepo, {
      async startActiveTimerForDefaultMission() {
        const now = Date.now();
        await execInSchema(
          `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, started_at_ms, target_end_at_ms
           ) VALUES ('pm-timer', 'part-1', 'ms-official-1', 1, 'Em andamento', $1, $2)`,
          [now, now + 300_000]
        );
      },
      async clearActiveTimer() {
        await execInSchema("DELETE FROM participant_missions WHERE id = 'pm-timer'");
      },
      async recordOfficialMissionActivity() {
        await execInSchema(
          `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, started_at_ms
           ) VALUES ('pm-act', 'part-1', 'ms-official-1', 1, 'Em andamento', $1)`,
          [Date.now()]
        );
      },
      async recordStartupAuditHistory(startupId: string) {
        await execInSchema(
          `INSERT INTO mission_completions (
             id, event_id, participant_id, participant_name, mission_id, mission_title,
             startup_id, startup_name, submitted_at, evidence_description, evidence_code,
             points_awarded, status
           ) VALUES (
             'mc-audit-1', 'default', 'part-1', 'Participante 1', 'ms-extra', 'Missão Extra',
             $1, 'Startup Ativa', '04/12/2026, 10:00', 'Evidência teste', 'EV-001',
             50, 'Aprovada'
           )`,
          [startupId]
        );
      },
      async recordUserAuditHistory(userId: string) {
        await execInSchema(
          `INSERT INTO points_transactions (
             id, event_id, participant_id, participant_name, source_type, source_title,
             points_delta, previous_balance, new_balance, created_at, created_at_ms
           ) VALUES ('tx-audit-1', 'default', $1, 'Participante 1', 'Missão', 'Histórico', 20, 0, 20, '04/12/2026', $2)`,
          [userId, Date.now()]
        );
      },
    });
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    const checkExists = await pool.query<{ schema_name: string }>(
      'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
      [schemaName]
    );
    assert.equal(checkExists.rowCount, 0);
    const publicAfter = await capturePublicSnapshot();
    assert.equal(publicAfter, publicBefore);
    await pool.end();
  }

  await runTest('[PostgreSQL-17.12] Schema temporário removido e schema public 100% intacto', () => {
    assert.ok(true);
  });
}

async function main(): Promise<void> {
  await runTest('DB_DRIVER padrão é sqlite e getCatalogAdminRepository seleciona sqlite por padrão', () => {
    assert.equal(resolveDbDriver({}), 'sqlite');
    assert.equal(getCatalogAdminRepository({}).driver, 'sqlite');
  });

  // 1. SQLite (:memory:)
  const memDb = createSeededSqliteDb();
  try {
    const authRepo = createSqliteAuthRepository(memDb);
    const catalogRepo = createSqliteCatalogAdminRepository(memDb);
    await runDriverSuite('SQLite', authRepo, catalogRepo, {
      async startActiveTimerForDefaultMission() {
        const now = Date.now();
        memDb
          .prepare(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, started_at_ms, target_end_at_ms
             ) VALUES ('pm-timer', 'part-1', 'ms-official-1', 1, 'Em andamento', ?, ?)`
          )
          .run(now, now + 300_000);
      },
      async clearActiveTimer() {
        memDb.prepare("DELETE FROM participant_missions WHERE id = 'pm-timer'").run();
      },
      async recordOfficialMissionActivity() {
        memDb
          .prepare(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, started_at_ms
             ) VALUES ('pm-act', 'part-1', 'ms-official-1', 1, 'Em andamento', ?)`
          )
          .run(Date.now());
      },
      async recordStartupAuditHistory() {
        // testado no PostgreSQL onde ON DELETE RESTRICT protege o histórico
      },
      async recordUserAuditHistory() {
        // testado no PostgreSQL onde ON DELETE RESTRICT protege o histórico
      },
    });
  } finally {
    memDb.close();
  }

  // 2. Falha de conexão / transação
  await runConnectionFailureTest();

  // 3. PostgreSQL 17.12 real (schema isolado)
  await runRealSupabasePgTests();

  console.log(`\nALL_CATALOG_ADMIN_MIGRATION_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('TEST_CATALOG_ADMIN_MIGRATION_FAILED:', err);
  process.exit(1);
});
