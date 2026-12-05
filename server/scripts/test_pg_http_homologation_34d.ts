import '../env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {
  checkPgHealth,
  createPgPool,
  resolvePgSslConfig,
} from '../db/pgClient';
import { withPgTransaction } from '../db/pgHelpers';
import { asyncHandler } from '../http/asyncHandler';
import {
  apiNotFoundHandler,
  globalApiErrorHandler,
  registerMigratedRoutes,
} from '../http/migratedRoutes';
import { createPgAuthRepository } from '../repositories/auth/authRepository.pg';
import { createPgCatalogAdminRepository } from '../repositories/catalogAdmin/catalogAdminRepository.pg';
import { createPgMissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository.pg';
import { hashPassword } from '../security/authCrypto';
import {
  createAuthMiddlewares,
  type RequestWithAuth,
} from '../security/authMiddlewares';

const TEMP_SCHEMA_PATTERN = /^test_pg_http_[0-9]+$/;
const RESERVED_SCHEMAS = new Set([
  'public',
  'auth',
  'storage',
  'realtime',
  'extensions',
  'pg_catalog',
  'information_schema',
]);

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  rawBody: string;
  json: any;
}

interface PublicInventory {
  tables: string[];
  routines: string[];
  triggers: string[];
  indexes: string[];
}

function assertSafeTempSchema(schemaName: string): void {
  if (RESERVED_SCHEMAS.has(schemaName.toLowerCase())) {
    throw new Error(`Bloqueio de segurança: schema reservado proibido (${schemaName}).`);
  }
  if (!TEMP_SCHEMA_PATTERN.test(schemaName)) {
    throw new Error(
      `Bloqueio de segurança: schema "${schemaName}" não corresponde ao padrão obrigatório ^test_pg_http_[0-9]+$.`
    );
  }
}

async function httpRequest(
  port: number,
  method: string,
  urlPath: string,
  options?: {
    token?: string;
    body?: unknown;
    rawBody?: string;
    contentType?: string;
  }
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const payload =
      options?.rawBody !== undefined
        ? options.rawBody
        : options?.body !== undefined
        ? JSON.stringify(options.body)
        : undefined;

    const headers: Record<string, string> = {};
    if (options?.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (payload !== undefined) {
      headers['Content-Type'] = options?.contentType || 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload, 'utf8'));
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let json: any = null;
          try {
            json = rawBody ? JSON.parse(rawBody) : null;
          } catch {
            json = null;
          }
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            rawBody,
            json,
          });
        });
      }
    );

    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

async function capturePublicInventory(pool: ReturnType<typeof createPgPool>): Promise<PublicInventory> {
  const [tablesRes, routinesRes, triggersRes, indexesRes] = await Promise.all([
    pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
    ),
    pool.query<{ routine_name: string }>(
      `SELECT routine_name FROM information_schema.routines WHERE routine_schema = 'public' ORDER BY routine_name`
    ),
    pool.query<{ trigger_name: string }>(
      `SELECT trigger_name FROM information_schema.triggers WHERE trigger_schema = 'public' ORDER BY trigger_name`
    ),
    pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`
    ),
  ]);

  return {
    tables: tablesRes.rows.map((r) => r.table_name),
    routines: routinesRes.rows.map((r) => r.routine_name),
    triggers: triggersRes.rows.map((r) => r.trigger_name),
    indexes: indexesRes.rows.map((r) => r.indexname),
  };
}

function assertNoSensitiveLeak(rawBody: string, label: string): void {
  const forbiddenPatterns = [
    /at\s+[A-Za-z0-9_$.]+\s+\(/i, // stack trace frame
    /SELECT\s+.*FROM/i,
    /INSERT\s+INTO/i,
    /UPDATE\s+.*SET/i,
    /postgres:\/\//i,
    /postgresql:\/\//i,
    /DATABASE_URL/i,
    /<!DOCTYPE html>/i,
    /<html/i,
  ];
  for (const rx of forbiddenPatterns) {
    assert.equal(
      rx.test(rawBody),
      false,
      `[${label}] Resposta HTTP vazou conteúdo proibido (${rx}): ${rawBody.slice(0, 300)}`
    );
  }
}

async function seedIsolatedSchema(
  pool: ReturnType<typeof createPgPool>,
  schemaName: string
): Promise<{
  adminEmail: string;
  adminPass: string;
  p1Email: string;
  p1Pass: string;
  p2Email: string;
  p2Pass: string;
  p3Email: string;
  p3Pass: string;
}> {
  const adminEmail = 'admin.homolog34d@desafioglobal.test';
  const adminPass = 'AdminHomolog#34D';
  const p1Email = 'part1.homolog34d@desafioglobal.test';
  const p1Pass = 'PartOne#34D';
  const p2Email = 'part2.homolog34d@desafioglobal.test';
  const p2Pass = 'PartTwo#34D';
  const p3Email = 'part3.homolog34d@desafioglobal.test';
  const p3Pass = 'PartThree#34D';

  const nowIso = new Date().toISOString();
  const s = (tbl: string) => `"${schemaName}".${tbl}`;

  await pool.query(
    `INSERT INTO ${s('event_settings')} (
      id, event_name, edition_year, dates, location, city, description,
      active_period, scoring_rules_json, tie_breaker_criteria_json,
      rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
    ) VALUES (
      1, 'Desafio Global Homolog 3.4D', 2026, '04/12/2026', 'Centro de Convenções', 'São Paulo',
      'Evento de homologação HTTP/Express + PostgreSQL', 'Dia 1',
      '["1000 pontos máximos"]'::jsonb, '["Menor tempo"]'::jsonb,
      FALSE, 'Sem prêmios em teste', 'Homologação técnica', 5
    )`
  );

  await pool.query(
    `INSERT INTO ${s('governance_plans')} (
      id, code, name, objective, description, responsible, indicators, status, related_documents_json
    ) VALUES (
      'gov-1', 'GOV-01', 'Plano de Contingência 3.4D', 'Garantir continuidade',
      'Descrição inicial', 'Admin', 'SLA 99.9%', 'Em andamento', '[]'::jsonb
    )`
  );

  await pool.query(
    `INSERT INTO ${s('startups')} (
      id, name, short_name, tagline, description, category, solution_presentation,
      booth_number, logo_text, available_points, active
    ) VALUES
      ('st-1', 'Startup Alpha', 'Alpha', 'IA aplicada', 'Startup ativa', 'AI', 'Plataforma Alpha', 'A01', 'AL', 300, TRUE),
      ('st-2', 'Startup Beta Inativa', 'Beta', 'IoT industrial', 'Startup inativa', 'IoT', 'Plataforma Beta', 'B02', 'BT', 0, FALSE)`
  );

  await pool.query(
    `INSERT INTO ${s('participants')} (
      id, name, nickname, email, phone, password_hash, role, avatar,
      points, ranking_position, completed_missions_count, registered_at, status
    ) VALUES
      ('adm-1', 'Admin Principal', 'Admin', $1, '11999990001', $2, 'ADMIN', 'AD', 0, 0, 0, $9, 'Ativo'),
      ('part-1', 'Participante Um', 'Part1', $3, '11999990002', $4, 'PARTICIPANT', 'P1', 0, 1, 0, $9, 'Ativo'),
      ('part-2', 'Participante Dois', 'Part2', $5, '11999990003', $6, 'PARTICIPANT', 'P2', 0, 2, 0, $9, 'Ativo'),
      ('part-3', 'Participante Tres', 'Part3', $7, '11999990004', $8, 'PARTICIPANT', 'P3', 0, 3, 0, $9, 'Ativo')`,
    [
      adminEmail,
      hashPassword(adminPass),
      p1Email,
      hashPassword(p1Pass),
      p2Email,
      hashPassword(p2Pass),
      p3Email,
      hashPassword(p3Pass),
      nowIso,
    ]
  );

  // 3 missões oficiais sequenciais somando 1000 pontos (80/720/200) + 1 missão inativa + 1 missão extra (sequence_order NULL)
  await pool.query(
    `INSERT INTO ${s('missions')} (
      id, title, description, startup_id, startup_name, category,
      points, unlock_points, completion_points, max_speed_bonus,
      sequence_order, relative_weight, timer_minutes, timer_enabled,
      estimated_time, status, period, completion_criteria, active,
      requires_evidence, evidence_type
    ) VALUES
      ('m-1', 'Missão 1 Alpha', 'Primeira missão oficial', 'st-1', 'Startup Alpha', 'Inovação',
       240, 27, 240, 67, 1, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Concluir visita', TRUE, FALSE, 'none'),
      ('m-2', 'Missão 2 Beta', 'Segunda missão oficial', 'st-1', 'Startup Alpha', 'Inovação',
       240, 27, 240, 66, 2, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Concluir visita', TRUE, FALSE, 'none'),
      ('m-3', 'Missão 3 Gamma', 'Terceira missão oficial', 'st-1', 'Startup Alpha', 'Inovação',
       240, 26, 240, 67, 3, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Concluir visita', TRUE, FALSE, 'none'),
      ('m-inativa', 'Missão Inativa', 'Oculta no catálogo público', 'st-2', 'Startup Beta Inativa', 'Geral',
       0, 0, 0, 0, 4, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'N/A', FALSE, FALSE, 'none'),
      ('m-extra', 'Missão Extra Bônus', 'Missão extra fora da trilha oficial', 'st-1', 'Startup Alpha', 'Extra',
       150, 0, 150, 0, NULL, 10, NULL, FALSE, '5 min', 'Disponível', 'Dia 1', 'Concluir extra', TRUE, FALSE, 'none')`
  );

  return { adminEmail, adminPass, p1Email, p1Pass, p2Email, p2Pass, p3Email, p3Pass };
}

async function main(): Promise<void> {
  const results: Array<{ id: string; name: string; status: 'PASS' | 'FAIL'; detail: string }> = [];
  const runCase = async (id: string, name: string, fn: () => Promise<string | void>) => {
    try {
      const detail = (await fn()) || 'OK';
      results.push({ id, name, status: 'PASS', detail });
      console.log(`  [PASS] ${id} - ${name} (${detail})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ id, name, status: 'FAIL', detail: msg });
      console.error(`  [FAIL] ${id} - ${name}: ${msg}`);
      throw err;
    }
  };

  // 1. Confirma TLS seguro e ausência de importação SQLite
  const sslCfg = resolvePgSslConfig(process.env);
  assert.equal(sslCfg.rejectUnauthorized, true, 'TLS rejectUnauthorized deve ser true');
  console.log('[3.4D] TLS configurado com rejectUnauthorized=true.');

  const tempSchema = `test_pg_http_${Date.now()}`;
  assertSafeTempSchema(tempSchema);
  console.log(`[3.4D] Schema temporário validado: ${tempSchema}`);

  const pool = createPgPool(process.env);
  let server: http.Server | null = null;
  let publicBefore: PublicInventory | null = null;

  try {
    const health = await checkPgHealth(pool);
    assert.equal(health.ok, true, 'Conexão PostgreSQL saudável obrigatória');
    const verRes = await pool.query<{ version: string }>('SELECT version()');
    console.log(`[3.4D] PostgreSQL conectado: ${verRes.rows[0]?.version?.split(',')[0]} (db=${health.database}, latency=${health.latencyMs}ms)`);

    // 2. Inventário de public ANTES
    publicBefore = await capturePublicInventory(pool);
    console.log(
      `[3.4D] Inventário public ANTES: tables=${publicBefore.tables.length}, routines=${publicBefore.routines.length}, triggers=${publicBefore.triggers.length}, indexes=${publicBefore.indexes.length}`
    );

    // 3. Criar schema temporário e aplicar 001_initial_schema.sql isoladamente
    const migrationPath = path.resolve(process.cwd(), 'server', 'db', 'migrations', '001_initial_schema.sql');
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');

    const initClient = await pool.connect();
    try {
      await initClient.query('BEGIN');
      await initClient.query(`CREATE SCHEMA "${tempSchema}"`);
      await initClient.query(`SET LOCAL search_path TO "${tempSchema}"`);
      await initClient.query(migrationSql);
      await initClient.query('COMMIT');
    } catch (err) {
      await initClient.query('ROLLBACK');
      throw err;
    } finally {
      initClient.release();
    }

    const creds = await seedIsolatedSchema(pool, tempSchema);

    // 4. Montar Express 4.21.2 isolado com os repositórios PG no schema temporário (ZERO SQLite)
    const pgAuthRepo = createPgAuthRepository(pool, { schemaName: tempSchema });
    const pgCatalogRepo = createPgCatalogAdminRepository(pool, { schemaName: tempSchema });
    const pgMissionRepo = createPgMissionEngineRepository(pool, { schemaName: tempSchema });
    const authMiddlewares = createAuthMiddlewares(() => pgAuthRepo);

    const app = express();
    app.use(express.json({ limit: '2mb' }));

    registerMigratedRoutes(app, {
      getAuthRepo: () => pgAuthRepo,
      getCatalogAdminRepo: () => pgCatalogRepo,
      getMissionEngineRepo: () => pgMissionRepo,
      authMiddlewares,
    });

    // Rotas auxiliares de homologação (somente neste processo isolado) para testar
    // async error handling, rollback transacional, missão extra e concorrência de créditos via HTTP
    app.get(
      '/api/__homolog_test/async-pg-error',
      asyncHandler(async () => {
        await pool.query(`SELECT * FROM "${tempSchema}".tabela_inexistente_34d_probe`);
      })
    );

    app.post(
      '/api/__homolog_test/rollback-probe',
      authMiddlewares.requireAdmin,
      asyncHandler(async (_req, res) => {
        await withPgTransaction(pool, async (client) => {
          await client.query(
            `INSERT INTO "${tempSchema}".startups (
              id, name, short_name, tagline, description, category, solution_presentation,
              booth_number, logo_text, available_points, active
            ) VALUES (
              'st-rollback-probe', 'Rollback Startup', 'RB', 'Tag', 'Deve sofrer rollback',
              'Test', 'Sol', 'R99', 'RB', 0, TRUE
            )`
          );
          throw new Error('SIMULATED_MID_TX_FAILURE_34D');
        });
        res.status(200).json({ ok: true });
      })
    );

    app.post(
      '/api/__homolog_test/complete-extra',
      authMiddlewares.requireParticipant,
      asyncHandler<RequestWithAuth>(async (req, res) => {
        const { missionId } = (req.body || {}) as { missionId?: string };
        const result = await pgMissionRepo.completeExtraMission({
          participantId: req.authSession!.userId,
          missionId: String(missionId || ''),
          sourceType: 'Missão',
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            success: false,
            code: result.code,
            error: result.message,
          });
          return;
        }
        res.json(result);
      })
    );

    app.post(
      '/api/__homolog_test/credit-points',
      authMiddlewares.requireAdmin,
      asyncHandler(async (req, res) => {
        const { participantId, pointsDelta, eventKey } = (req.body || {}) as {
          participantId: string;
          pointsDelta: number;
          eventKey: string;
        };
        const result = await pgMissionRepo.creditPoints({
          participantId,
          pointsDelta,
          eventKey,
          sourceType: 'Ajuste Administrativo',
          sourceTitle: 'Teste concorrência HTTP 3.4D',
        });
        res.json(result);
      })
    );

    app.use('/api', apiNotFoundHandler);
    app.use(globalApiErrorHandler);

    server = await new Promise<http.Server>((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
      s.on('error', reject);
    });
    const address = server.address();
    assert(address && typeof address === 'object', 'Porta efêmera não alocada');
    const port = address.port;
    console.log(`[3.4D] Express 4.21.2 isolado escutando em http://127.0.0.1:${port}`);

    // Tokens compartilhados entre blocos
    let adminToken = '';
    let p1Token = '';
    let p2Token = '';
    let p3Token = '';

    // ========================================================================
    // BLOCO A — AUTENTICAÇÃO E SESSÕES (HTTP)
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO A: Autenticação e Sessões ---');

    await runCase('A1', 'Login válido de participante (POST /api/auth/login)', async () => {
      const res = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p1Email, password: creds.p1Pass },
      });
      assert.equal(res.status, 200);
      assert.equal(typeof res.json?.token, 'string');
      assert.equal(res.json?.user?.id, 'part-1');
      assert.equal(res.json?.user?.role, 'PARTICIPANT');
      p1Token = res.json.token;
      return `HTTP 200, role=${res.json.user.role}`;
    });

    await runCase('A2', 'Login inválido rejeitado com 401 (POST /api/auth/login)', async () => {
      const r1 = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p1Email, password: 'WrongPassword!' },
      });
      const r2 = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: 'naoexiste@desafioglobal.test', password: 'AnyPassword!' },
      });
      assert.equal(r1.status, 401);
      assert.equal(r1.json?.code, 'INVALID_CREDENTIALS');
      assert.equal(r2.status, 401);
      assert.equal(r2.json?.code, 'INVALID_CREDENTIALS');
      return 'HTTP 401 INVALID_CREDENTIALS';
    });

    await runCase('A3', 'Login admin válido (200) e participante bloqueado em admin login (403)', async () => {
      const rForbidden = await httpRequest(port, 'POST', '/api/auth/admin/login', {
        body: { email: creds.p1Email, password: creds.p1Pass },
      });
      assert.equal(rForbidden.status, 403);
      assert.equal(rForbidden.json?.code, 'FORBIDDEN_PARTICIPANT_ACCOUNT');

      const rAdmin = await httpRequest(port, 'POST', '/api/auth/admin/login', {
        body: { email: creds.adminEmail, password: creds.adminPass },
      });
      assert.equal(rAdmin.status, 200);
      assert.equal(rAdmin.json?.user?.role, 'ADMIN');
      adminToken = rAdmin.json.token;
      return 'PARTICIPANT=403, ADMIN=200';
    });

    await runCase('A4', 'Consulta de sessão persistente (GET /api/auth/session)', async () => {
      const res = await httpRequest(port, 'GET', '/api/auth/session', { token: p1Token });
      assert.equal(res.status, 200);
      assert.equal(res.json?.authenticated, true);
      assert.equal(res.json?.user?.id, 'part-1');
      assert.equal(res.json?.hasConfiguredAdmin, true);
      return 'HTTP 200 authenticated=true';
    });

    await runCase('A5', 'Logout e invalidação imediata da sessão (POST /api/auth/logout)', async () => {
      const rLogout = await httpRequest(port, 'POST', '/api/auth/logout', { token: p1Token });
      assert.equal(rLogout.status, 200);
      assert.equal(rLogout.json?.success, true);

      const rAfter = await httpRequest(port, 'GET', '/api/auth/session', { token: p1Token });
      assert.equal(rAfter.status, 401);
      assert.equal(rAfter.json?.authenticated, false);

      // Novo login para continuar usando p1Token
      const rRelogin = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p1Email, password: creds.p1Pass },
      });
      assert.equal(rRelogin.status, 200);
      p1Token = rRelogin.json.token;
      return 'Logout=200, sessão pós-logout=401';
    });

    await runCase('A6', 'Sessão expirada rejeitada (401) e marcada como revogada no PG', async () => {
      const rLogin2 = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p2Email, password: creds.p2Pass },
      });
      assert.equal(rLogin2.status, 200);
      const expiredToken = rLogin2.json.token;

      await pool.query(
        `UPDATE "${tempSchema}".auth_sessions SET expires_at = $1 WHERE user_id = 'part-2'`,
        [Date.now() - 60_000]
      );

      const rCheck = await httpRequest(port, 'GET', '/api/auth/session', { token: expiredToken });
      assert.equal(rCheck.status, 401);

      const dbSession = await pool.query<{ revoked: boolean }>(
        `SELECT revoked FROM "${tempSchema}".auth_sessions WHERE user_id = 'part-2' LIMIT 1`
      );
      assert.equal(dbSession.rows[0]?.revoked, true, 'Sessão expirada deve ser revogada no PG');
      return 'HTTP 401, revoked=true no PG';
    });

    await runCase('A7', 'Reset administrativo de senha revoga sessões anteriores (POST /api/participants/:id/reset-password)', async () => {
      const rLogin2 = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p2Email, password: creds.p2Pass },
      });
      assert.equal(rLogin2.status, 200);
      const oldP2Token = rLogin2.json.token;

      const newPass = 'NovaSenhaReset#34D';
      const rReset = await httpRequest(port, 'POST', '/api/participants/part-2/reset-password', {
        token: adminToken,
        body: { newPassword: newPass, confirmPassword: newPass },
      });
      assert.equal(rReset.status, 200);
      assert.equal(rReset.json?.ok, true);
      assert.ok(Number(rReset.json?.sessionsRevoked) >= 1, 'Ao menos 1 sessão deve ser revogada');

      const rOldSess = await httpRequest(port, 'GET', '/api/auth/session', { token: oldP2Token });
      assert.equal(rOldSess.status, 401);

      const rOldPass = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p2Email, password: creds.p2Pass },
      });
      assert.equal(rOldPass.status, 401);

      const rNewPass = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p2Email, password: newPass },
      });
      assert.equal(rNewPass.status, 200);
      p2Token = rNewPass.json.token;

      // Também faz login do part-3 para testes de concorrência
      const rLogin3 = await httpRequest(port, 'POST', '/api/auth/login', {
        body: { email: creds.p3Email, password: creds.p3Pass },
      });
      assert.equal(rLogin3.status, 200);
      p3Token = rLogin3.json.token;

      return `sessionsRevoked=${rReset.json.sessionsRevoked}, login nova senha=200`;
    });

    // ========================================================================
    // BLOCO B — RBAC (HTTP)
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO B: RBAC ---');

    await runCase('B1', 'Participante acessando rotas permitidas (GET /api/auth/session e GET /api/startups)', async () => {
      const rSess = await httpRequest(port, 'GET', '/api/auth/session', { token: p1Token });
      const rStartups = await httpRequest(port, 'GET', '/api/startups', { token: p1Token });
      assert.equal(rSess.status, 200);
      assert.equal(rSess.json?.authenticated, true);
      assert.equal(rStartups.status, 200);
      assert.equal(Array.isArray(rStartups.json), true);
      return `HTTP 200, startups ativas=${rStartups.json.length}`;
    });

    await runCase('B2', 'Participante bloqueado em rotas administrativas (403 FORBIDDEN_ADMIN_ONLY)', async () => {
      const r1 = await httpRequest(port, 'GET', '/api/admin/users', { token: p1Token });
      const r2 = await httpRequest(port, 'GET', '/api/admin/timers', { token: p1Token });
      const r3 = await httpRequest(port, 'PUT', '/api/admin/settings', {
        token: p1Token,
        body: { eventName: 'Hack' },
      });
      const r4 = await httpRequest(port, 'POST', '/api/missions', {
        token: p1Token,
        body: { title: 'Hack' },
      });
      for (const r of [r1, r2, r3, r4]) {
        assert.equal(r.status, 403);
        assert.equal(r.json?.code, 'FORBIDDEN_ADMIN_ONLY');
        assert.equal(Array.isArray(r.json), false);
      }
      return '4 rotas admin -> HTTP 403 sem vazamento';
    });

    await runCase('B3', 'Admin acessando rotas administrativas (200)', async () => {
      const r1 = await httpRequest(port, 'GET', '/api/admin/users', { token: adminToken });
      const r2 = await httpRequest(port, 'GET', '/api/admin/timers', { token: adminToken });
      const r3 = await httpRequest(port, 'GET', '/api/admin/governance', { token: adminToken });
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 200);
      return 'users/timers/governance -> HTTP 200';
    });

    await runCase('B4', 'Requisição sem token em rotas protegidas (401)', async () => {
      const rAdmin = await httpRequest(port, 'GET', '/api/admin/users');
      const rPart = await httpRequest(port, 'POST', '/api/missions/m-1/start');
      assert.equal(rAdmin.status, 401);
      assert.equal(rAdmin.json?.code, 'ADMIN_AUTH_REQUIRED');
      assert.equal(rPart.status, 401);
      assert.equal(rPart.json?.code, 'AUTH_REQUIRED');
      return 'ADMIN_AUTH_REQUIRED + AUTH_REQUIRED';
    });

    await runCase('B5', 'Token inválido/malformado rejeitado (401) e admin bloqueado em rota exclusiva de participante (403)', async () => {
      const rInvalid = await httpRequest(port, 'GET', '/api/admin/users', {
        token: 'token-invalido-000000',
      });
      assert.equal(rInvalid.status, 401);

      const rAdminOnPart = await httpRequest(port, 'POST', '/api/missions/m-1/start', {
        token: adminToken,
      });
      assert.equal(rAdminOnPart.status, 403);
      assert.equal(rAdminOnPart.json?.code, 'PARTICIPANT_ROLE_REQUIRED');
      return 'token inválido=401, admin em start=403';
    });

    // ========================================================================
    // BLOCO C — CATÁLOGO, STARTUPS, SETTINGS, GOVERNANÇA E ADMIN USERS (HTTP)
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO C: Catálogo e Governança ---');

    await runCase('C1', 'GET /api/missions público (só ativas) vs admin (todas)', async () => {
      const rPub = await httpRequest(port, 'GET', '/api/missions');
      const rAdm = await httpRequest(port, 'GET', '/api/missions', { token: adminToken });
      assert.equal(rPub.status, 200);
      assert.equal(rAdm.status, 200);
      assert.equal(rPub.json.some((m: any) => m.id === 'm-inativa'), false);
      assert.equal(rAdm.json.some((m: any) => m.id === 'm-inativa'), true);
      return `público=${rPub.json.length}, admin=${rAdm.json.length}`;
    });

    await runCase('C2', 'Startups: leitura pública vs admin, CRUD e proteção 409 STARTUP_IN_USE', async () => {
      const rPub = await httpRequest(port, 'GET', '/api/startups');
      const rAdm = await httpRequest(port, 'GET', '/api/startups', { token: adminToken });
      assert.equal(rPub.status, 200);
      assert.equal(rAdm.status, 200);
      assert.equal(rPub.json.length, 1);
      assert.equal(rAdm.json.length, 2);

      // Tentar excluir startup em uso por missões -> 409
      const rDelInUse = await httpRequest(port, 'DELETE', '/api/startups/st-1', { token: adminToken });
      assert.equal(rDelInUse.status, 409);
      assert.equal(rDelInUse.json?.code, 'STARTUP_IN_USE');

      // Criar, editar, alternar e excluir startup livre
      const rCreate = await httpRequest(port, 'POST', '/api/startups', {
        token: adminToken,
        body: {
          name: 'Startup Temp 3.4D',
          shortName: 'Temp34D',
          tagline: 'Cloud native',
          description: 'Temp',
          category: 'Cloud',
          solutionPresentation: 'Solução Temp',
          boothNumber: 'C03',
          logoText: 'T3',
        },
      });
      assert.equal(rCreate.status, 201);
      const createdId = rCreate.json.id;

      const rUpdate = await httpRequest(port, 'PUT', `/api/startups/${createdId}`, {
        token: adminToken,
        body: {
          name: 'Startup Temp Editada',
          shortName: 'TempEdit',
          tagline: 'Cloud native v2',
          description: 'Editada',
          category: 'Cloud',
          solutionPresentation: 'Solução Editada',
          boothNumber: 'C04',
          logoText: 'TE',
        },
      });
      assert.equal(rUpdate.status, 200);

      const rToggle = await httpRequest(port, 'PATCH', `/api/startups/${createdId}/toggle`, {
        token: adminToken,
      });
      assert.equal(rToggle.status, 200);
      assert.equal(Array.isArray(rToggle.json), true);
      const toggledStartup = rToggle.json.find((s: any) => s.id === createdId);
      assert.equal(toggledStartup?.active, false);

      const rDel = await httpRequest(port, 'DELETE', `/api/startups/${createdId}`, {
        token: adminToken,
      });
      assert.equal(rDel.status, 200);
      return 'CRUD + 409 STARTUP_IN_USE OK';
    });

    await runCase('C3', 'GET/PUT /api/admin/settings e /api/admin/governance/:id', async () => {
      const rSetPut = await httpRequest(port, 'PUT', '/api/admin/settings', {
        token: adminToken,
        body: { eventName: 'Desafio Global Homolog 3.4D Atualizado' },
      });
      assert.equal(rSetPut.status, 200);
      assert.equal(rSetPut.json?.eventName, 'Desafio Global Homolog 3.4D Atualizado');

      const rGovPut = await httpRequest(port, 'PUT', '/api/admin/governance/gov-1', {
        token: adminToken,
        body: { status: 'Concluído', description: 'Atualizado na homologação 3.4D' },
      });
      assert.equal(rGovPut.status, 200);
      assert.equal(Array.isArray(rGovPut.json), true);
      const gov1 = rGovPut.json.find((g: any) => g.id === 'gov-1');
      assert.equal(gov1?.status, 'Concluído');
      return 'settings + governance atualizados';
    });

    await runCase('C4', 'CRUD /api/admin/users e validações de filtro/auto-exclusão', async () => {
      const rBadFilter = await httpRequest(port, 'GET', '/api/admin/users?role=INVALID', {
        token: adminToken,
      });
      assert.equal(rBadFilter.status, 400);
      assert.equal(rBadFilter.json?.code, 'INVALID_ROLE_FILTER');

      const rCreate = await httpRequest(port, 'POST', '/api/admin/users', {
        token: adminToken,
        body: {
          name: 'Admin Auxiliar 34D',
          email: 'aux.admin34d@desafioglobal.test',
          password: 'AuxPassword#34D',
          role: 'ADMIN',
        },
      });
      assert.equal(rCreate.status, 201);
      const newAdminId = rCreate.json.id;

      const rUpdate = await httpRequest(port, 'PUT', `/api/admin/users/${newAdminId}`, {
        token: adminToken,
        body: { name: 'Admin Auxiliar Editado', status: 'Ativo' },
      });
      assert.equal(rUpdate.status, 200);

      const rSelfDel = await httpRequest(port, 'DELETE', '/api/admin/users/adm-1', {
        token: adminToken,
      });
      assert.equal(rSelfDel.status, 400);

      const rDel = await httpRequest(port, 'DELETE', `/api/admin/users/${newAdminId}`, {
        token: adminToken,
      });
      assert.equal(rDel.status, 200);
      return 'CRUD admin users + proteção auto-exclusão OK';
    });

    await runCase('C5', 'CRUD de missões, toggle com redistribuição de 1.000 pts e timers admin (antes do circuito)', async () => {
      // Criar missão 4 oficial -> redistribui 1.000 pts entre 4 missões ativas
      const rCreate = await httpRequest(port, 'POST', '/api/missions', {
        token: adminToken,
        body: {
          title: 'Missão 4 Temporária',
          description: 'Criada antes do circuito',
          startupId: 'st-1',
          startupName: 'Startup Alpha',
          category: 'Inovação',
          sequenceOrder: 5,
          relativeWeight: 10,
          timerMinutes: 6,
          estimatedTime: '6 min',
          period: 'Dia 1',
          completionCriteria: 'Concluir',
          requiresEvidence: false,
        },
      });
      assert.equal(rCreate.status, 201);
      const m4Id = rCreate.json.id;

      // Verifica distribuição exata 80/720/200 = 1000 pontos nas oficiais ativas
      const sumAfterCreate = await pool.query<{ u: string; c: string; b: string; total: string }>(
        `SELECT COALESCE(SUM(unlock_points), 0) AS u,
                COALESCE(SUM(completion_points), 0) AS c,
                COALESCE(SUM(max_speed_bonus), 0) AS b,
                COALESCE(SUM(unlock_points + completion_points + max_speed_bonus), 0) AS total
           FROM "${tempSchema}".missions
          WHERE active = TRUE AND sequence_order IS NOT NULL`
      );
      assert.equal(Number(sumAfterCreate.rows[0].u), 80);
      assert.equal(Number(sumAfterCreate.rows[0].c), 720);
      assert.equal(Number(sumAfterCreate.rows[0].b), 200);
      assert.equal(Number(sumAfterCreate.rows[0].total), 1000);

      // Toggle off m4 -> redistribui 80/720/200 = 1000 entre 3
      const rToggleOff = await httpRequest(port, 'PATCH', `/api/missions/${m4Id}/toggle`, {
        token: adminToken,
      });
      assert.equal(rToggleOff.status, 200);
      assert.equal(Array.isArray(rToggleOff.json), true);
      const m4AfterToggle = rToggleOff.json.find((m: any) => m.id === m4Id);
      assert.equal(m4AfterToggle?.active, false);

      const sumAfterToggle = await pool.query<{ u: string; c: string; b: string; total: string }>(
        `SELECT COALESCE(SUM(unlock_points), 0) AS u,
                COALESCE(SUM(completion_points), 0) AS c,
                COALESCE(SUM(max_speed_bonus), 0) AS b,
                COALESCE(SUM(unlock_points + completion_points + max_speed_bonus), 0) AS total
           FROM "${tempSchema}".missions
          WHERE active = TRUE AND sequence_order IS NOT NULL`
      );
      assert.equal(Number(sumAfterToggle.rows[0].u), 80);
      assert.equal(Number(sumAfterToggle.rows[0].c), 720);
      assert.equal(Number(sumAfterToggle.rows[0].b), 200);
      assert.equal(Number(sumAfterToggle.rows[0].total), 1000);

      // Excluir m4
      const rDel = await httpRequest(port, 'DELETE', `/api/missions/${m4Id}`, {
        token: adminToken,
      });
      assert.equal(rDel.status, 200);

      // Atualizar timers admin (válido e inválido)
      const rBadTimer = await httpRequest(port, 'PUT', '/api/admin/timers', {
        token: adminToken,
        body: { defaultTimerMinutes: 99 },
      });
      assert.equal(rBadTimer.status, 400);

      const rGoodTimer = await httpRequest(port, 'PUT', '/api/admin/timers', {
        token: adminToken,
        body: { defaultTimerMinutes: 5, missionTimers: { 'm-1': 4 } },
      });
      assert.equal(rGoodTimer.status, 200);
      return 'CRUD + toggle=1000pts + timers OK';
    });

    // ========================================================================
    // BLOCO E4 (PRÉ-CIRCUITO) — CONCORRÊNCIA TOGGLE x START
    // Executado aqui antes de travar o circuito oficial com part-1, usando m-inativa x start em m-1
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO E (parte 1): Concorrência Toggle x Start ---');

    await runCase('E4', 'Concorrência HTTP: PATCH /api/missions/m-inativa/toggle × POST /api/missions/m-1/start', async () => {
      const [rToggle, rStart] = await Promise.all([
        httpRequest(port, 'PATCH', '/api/missions/m-inativa/toggle', { token: adminToken }),
        httpRequest(port, 'POST', '/api/missions/m-1/start', { token: p1Token }),
      ]);

      // Ambos devem responder com status HTTP válido (sem 500, sem deadlock)
      assert.ok([200, 409].includes(rToggle.status), `Toggle status inesperado: ${rToggle.status}`);
      assert.equal(rStart.status, 200, `Start status inesperado: ${rStart.status}`);

      // Garante m-inativa desativada se toggle venceu antes do start (para manter 3 missões oficiais no bloco D)
      if (rToggle.status === 200) {
        await pool.query(
          `UPDATE "${tempSchema}".missions SET active = FALSE, points = 0, unlock_points = 0, completion_points = 0, max_speed_bonus = 0 WHERE id = 'm-inativa'`
        );
        await pool.query(
          `UPDATE "${tempSchema}".missions SET points = 240, unlock_points = 27, completion_points = 240, max_speed_bonus = 67, sequence_order = 1 WHERE id = 'm-1'`
        );
        await pool.query(
          `UPDATE "${tempSchema}".missions SET points = 240, unlock_points = 27, completion_points = 240, max_speed_bonus = 66, sequence_order = 2 WHERE id = 'm-2'`
        );
        await pool.query(
          `UPDATE "${tempSchema}".missions SET points = 240, unlock_points = 26, completion_points = 240, max_speed_bonus = 67, sequence_order = 3 WHERE id = 'm-3'`
        );
      }

      return `toggle=${rToggle.status}, start=${rStart.status}, zero deadlocks`;
    });

    await runCase('C6', 'Bloqueio 409 CIRCUIT_LOCKED após início do circuito oficial', async () => {
      const rToggle = await httpRequest(port, 'PATCH', '/api/missions/m-3/toggle', {
        token: adminToken,
      });
      const rCreate = await httpRequest(port, 'POST', '/api/missions', {
        token: adminToken,
        body: {
          title: 'Bloqueada',
          description: 'Tentativa após início do circuito',
          startupId: 'st-1',
          sequenceOrder: 5,
        },
      });
      const rDelete = await httpRequest(port, 'DELETE', '/api/missions/m-3', {
        token: adminToken,
      });
      assert.equal(rToggle.status, 409);
      assert.equal(rToggle.json?.code, 'CIRCUIT_LOCKED');
      assert.equal(rCreate.status, 409);
      assert.equal(rCreate.json?.code, 'CIRCUIT_LOCKED');
      assert.equal(rDelete.status, 409);
      assert.equal(rDelete.json?.code, 'CIRCUIT_LOCKED');
      return 'toggle/create/delete -> 409 CIRCUIT_LOCKED';
    });

    // ========================================================================
    // BLOCO D — MOTOR DE MISSÕES, CRONÔMETROS, CONCLUSÃO E PONTUAÇÃO (HTTP)
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO D: Motor de Missões, Cronômetros e Pontuação ---');

    await runCase('D1', 'GET /api/missions (participante) desbloqueia missão 1 com 0 pontos iniciais', async () => {
      const res = await httpRequest(port, 'GET', '/api/missions', { token: p2Token });
      assert.equal(res.status, 200);
      const m1 = res.json.find((m: any) => m.id === 'm-1');
      const m2 = res.json.find((m: any) => m.id === 'm-2');
      assert.equal(m1?.status, 'Disponível');
      assert.equal(m2?.status, 'Bloqueada');

      const pts = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-2'`
      );
      assert.equal(Number(pts.rows[0].points), 0);
      return 'm-1=Disponível, m-2=Bloqueada, points=0';
    });

    let p2M1StartedAt = 0;
    await runCase('D2', 'POST /api/missions/:id/start inicia cronômetro e retomada preserva started_at_ms', async () => {
      const r1 = await httpRequest(port, 'POST', '/api/missions/m-1/start', { token: p2Token });
      assert.equal(r1.status, 200);
      assert.equal(r1.json?.success, true);
      assert.equal(r1.json?.status, 'Em andamento');
      p2M1StartedAt = Number(r1.json.startedAtMs);
      assert.ok(p2M1StartedAt > 0);

      const r2 = await httpRequest(port, 'POST', '/api/missions/m-1/start', { token: p2Token });
      assert.equal(r2.status, 200);
      assert.equal(r2.json?.success, true);
      assert.equal(Number(r2.json.startedAtMs), p2M1StartedAt);
      return `startedAtMs=${p2M1StartedAt} preservado na retomada`;
    });

    await runCase('D3', 'GET /api/missions/:id/timer retorna tempo restante em tempo real', async () => {
      const res = await httpRequest(port, 'GET', '/api/missions/m-1/timer', { token: p2Token });
      assert.equal(res.status, 200);
      assert.equal(res.json?.status, 'Em andamento');
      assert.equal(res.json?.isExpired, false);
      assert.equal(res.json?.durationSeconds, 240); // configurado para 4 min no C5
      assert.ok(res.json.remainingSeconds > 0 && res.json.remainingSeconds <= 240);
      return `duration=240s, remaining=${res.json.remainingSeconds}s`;
    });

    await runCase('D4', 'PATCH /api/missions/:id/status aceita Em andamento e bloqueia 403 DIRECT_UNLOCK_FORBIDDEN', async () => {
      const rForbidden = await httpRequest(port, 'PATCH', '/api/missions/m-2/status', {
        token: p2Token,
        body: { status: 'Disponível' },
      });
      assert.equal(rForbidden.status, 403);
      assert.equal(rForbidden.json?.code, 'DIRECT_UNLOCK_FORBIDDEN');

      const rOk = await httpRequest(port, 'PATCH', '/api/missions/m-1/status', {
        token: p2Token,
        body: { status: 'Em andamento' },
      });
      assert.equal(rOk.status, 200);
      return 'm-2=403 DIRECT_UNLOCK_FORBIDDEN, m-1=200';
    });

    let p2PointsAfterM1 = 0;
    await runCase('D5', 'POST /api/missions/:id/complete sequencial + desbloqueio próxima (0 upfront) + idempotência 409', async () => {
      const rComp = await httpRequest(port, 'POST', '/api/missions/m-1/complete', { token: p2Token });
      assert.equal(rComp.status, 200);
      assert.equal(rComp.json?.success, true);
      assert.equal(rComp.json?.unlockPointsAwarded, 0);
      assert.equal(rComp.json?.completionPointsAwarded, 240);
      const speedBonus = Number(rComp.json?.speedBonusAwarded);
      assert.ok(speedBonus > 0 && speedBonus <= 67, `speedBonus fora do intervalo esperado: ${speedBonus}`);
      p2PointsAfterM1 = 27 + 240 + speedBonus;
      assert.equal(rComp.json?.pointsAwarded, p2PointsAfterM1);
      assert.equal(rComp.json?.nextMissionUnlocked, 'Missão 2 Beta');

      // Repetir conclusão -> 409 ALREADY_USED, zero crédito duplicado
      const rDup = await httpRequest(port, 'POST', '/api/missions/m-1/complete', { token: p2Token });
      assert.equal(rDup.status, 409);
      assert.equal(rDup.json?.status, 'ALREADY_USED');
      assert.equal(rDup.json?.alreadyCompleted, true);

      const dbPts = await pool.query<{ points: number; completed_missions_count: number }>(
        `SELECT points, completed_missions_count FROM "${tempSchema}".participants WHERE id = 'part-2'`
      );
      assert.equal(Number(dbPts.rows[0].points), p2PointsAfterM1);
      assert.equal(Number(dbPts.rows[0].completed_missions_count), 1);
      return `points=${p2PointsAfterM1} (speedBonus=${speedBonus}), next=Missão 2 Beta, duplicata=409 ALREADY_USED`;
    });

    await runCase('D6', 'Missão extra respeita reserva de pontos oficiais pendentes e teto de 1.000 pts', async () => {
      // part-2 tem p2PointsAfterM1 pts e faltam m-2 (333) + m-3 (333) = 666 reservados -> margem livre = 1000 - p2PointsAfterM1 - 666
      const expectedFreeMargin = Math.max(0, 1000 - p2PointsAfterM1 - 666);
      const rExtra = await httpRequest(port, 'POST', '/api/__homolog_test/complete-extra', {
        token: p2Token,
        body: { missionId: 'm-extra' },
      });
      assert.equal(rExtra.status, 200);
      assert.equal(
        Number(rExtra.json?.pointsAwarded),
        expectedFreeMargin,
        `Com 666 reservados + ${p2PointsAfterM1} ganhos, extra (150 pts) deve ser limitado à margem livre (${expectedFreeMargin})`
      );

      const dbPts = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-2'`
      );
      assert.equal(Number(dbPts.rows[0].points), p2PointsAfterM1 + expectedFreeMargin);
      return `reserva=666 respeitada, extra limitado a ${expectedFreeMargin} pts (de 150)`;
    });

    await runCase('D7', 'Expiração de cronômetro concede 0 bônus de velocidade', async () => {
      // part-2 inicia m-2 e forçamos started_at_ms no passado (expirado)
      const rStart = await httpRequest(port, 'POST', '/api/missions/m-2/start', { token: p2Token });
      assert.equal(rStart.status, 200);

      const pastStart = Date.now() - 10 * 60 * 1000;
      const pastExpire = pastStart + 5 * 60 * 1000;
      await pool.query(
        `UPDATE "${tempSchema}".participant_missions
            SET started_at_ms = $1, target_end_at_ms = $2
          WHERE participant_id = 'part-2' AND mission_id = 'm-2'`,
        [pastStart, pastExpire]
      );

      const rTimer = await httpRequest(port, 'GET', '/api/missions/m-2/timer', { token: p2Token });
      assert.equal(rTimer.status, 200);
      assert.equal(rTimer.json?.isExpired, true);
      assert.equal(rTimer.json?.remainingSeconds, 0);

      const rComp = await httpRequest(port, 'POST', '/api/missions/m-2/complete', { token: p2Token });
      assert.equal(rComp.status, 200);
      assert.equal(rComp.json?.speedBonusAwarded, 0);
      assert.equal(rComp.json?.unlockPointsAwarded, 0);
      assert.equal(rComp.json?.completionPointsAwarded, 240);
      assert.equal(rComp.json?.pointsAwarded, 267); // 27 (unlock m-2) + 240 (conclusão) + 0 (expirado)
      return 'expired=true, speedBonus=0, completion=240, total=267';
    });

    await runCase('D8', 'Congelamento em Aguardando validação consistente entre /missions e /timer', async () => {
      const rStart = await httpRequest(port, 'POST', '/api/missions/m-3/start', { token: p2Token });
      assert.equal(rStart.status, 200);

      const baseStart = Date.now() - 120_000; // 2 min atrás
      const baseExpire = baseStart + 300_000; // 5 min total -> 300s
      const submittedAt = baseStart + 90_000; // submetido aos 90s -> congelado em 210s restantes!
      await pool.query(
        `UPDATE "${tempSchema}".participant_missions
            SET status = 'Aguardando validação',
                started_at_ms = $1,
                target_end_at_ms = $2,
                submitted_at_ms = $3
          WHERE participant_id = 'part-2' AND mission_id = 'm-3'`,
        [baseStart, baseExpire, submittedAt]
      );

      const [rMissions, rTimer] = await Promise.all([
        httpRequest(port, 'GET', '/api/missions', { token: p2Token }),
        httpRequest(port, 'GET', '/api/missions/m-3/timer', { token: p2Token }),
      ]);
      assert.equal(rMissions.status, 200);
      assert.equal(rTimer.status, 200);
      const m3FromList = rMissions.json.find((m: any) => m.id === 'm-3');
      assert.equal(m3FromList?.status, 'Aguardando validação');
      assert.equal(m3FromList?.remainingSeconds, 210);
      assert.equal(rTimer.json?.remainingSeconds, 210);
      assert.equal(rTimer.json?.isExpired, false);
      return 'remainingSeconds=210 idêntico em /missions e /timer';
    });

    // ========================================================================
    // BLOCO E (parte 2) — CONCORRÊNCIA REAL VIA HTTP
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO E (parte 2): Concorrência HTTP ---');

    await runCase('E1', 'Dois POST /api/missions/m-1/start simultâneos (part-3)', async () => {
      const [r1, r2] = await Promise.all([
        httpRequest(port, 'POST', '/api/missions/m-1/start', { token: p3Token }),
        httpRequest(port, 'POST', '/api/missions/m-1/start', { token: p3Token }),
      ]);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(Number(r1.json.startedAtMs), Number(r2.json.startedAtMs));

      const rows = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM "${tempSchema}".participant_missions WHERE participant_id = 'part-3' AND mission_id = 'm-1'`
      );
      assert.equal(Number(rows.rows[0].cnt), 1);
      return `ambos=200, startedAtMs idêntico, rows=1`;
    });

    await runCase('E2', 'Dois POST /api/missions/m-1/complete simultâneos (part-3): 1×200 + 1×409, zero duplicação', async () => {
      const [r1, r2] = await Promise.all([
        httpRequest(port, 'POST', '/api/missions/m-1/complete', { token: p3Token }),
        httpRequest(port, 'POST', '/api/missions/m-1/complete', { token: p3Token }),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409], `Esperado [200, 409], recebido ${JSON.stringify(statuses)}`);

      const winner = r1.status === 200 ? r1 : r2;
      const awarded = Number(winner.json?.pointsAwarded);
      assert.ok(awarded >= 267 && awarded <= 334, `pointsAwarded fora do intervalo esperado: ${awarded}`);

      const p3Db = await pool.query<{ points: number; completed_missions_count: number }>(
        `SELECT points, completed_missions_count FROM "${tempSchema}".participants WHERE id = 'part-3'`
      );
      assert.equal(Number(p3Db.rows[0].points), awarded);
      assert.equal(Number(p3Db.rows[0].completed_missions_count), 1);

      const txSum = await pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points_delta), 0) AS total FROM "${tempSchema}".points_transactions WHERE participant_id = 'part-3'`
      );
      assert.equal(Number(txSum.rows[0].total), awarded);
      return `statuses=[200,409], points=${awarded}, txSum=${awarded}`;
    });

    await runCase('E5', 'Concorrência HTTP: PATCH /api/missions/m-1/toggle × POST /api/missions/m-1/complete (part-1)', async () => {
      const [rToggle, rComp] = await Promise.all([
        httpRequest(port, 'PATCH', '/api/missions/m-1/toggle', { token: adminToken }),
        httpRequest(port, 'POST', '/api/missions/m-1/complete', { token: p1Token }),
      ]);
      assert.equal(rToggle.status, 409);
      assert.equal(rToggle.json?.code, 'CIRCUIT_LOCKED');
      assert.equal(rComp.status, 200);
      const awarded = Number(rComp.json?.pointsAwarded);
      assert.ok(awarded >= 267 && awarded <= 334, `pointsAwarded fora do intervalo: ${awarded}`);
      return `toggle=409 CIRCUIT_LOCKED, complete=200 (points=${awarded}), zero deadlocks`;
    });

    await runCase('E3', 'Créditos simultâneos via HTTP respeitam teto exato de 1.000 pontos', async () => {
      // part-3 está com 334 pontos. Disparamos 5 créditos simultâneos de 200 pts (total teórico 1334)
      const calls = Array.from({ length: 5 }, (_, idx) =>
        httpRequest(port, 'POST', '/api/__homolog_test/credit-points', {
          token: adminToken,
          body: {
            participantId: 'part-3',
            pointsDelta: 200,
            eventKey: `homolog-34d-cap-${idx}`,
          },
        })
      );
      const responses = await Promise.all(calls);
      for (const r of responses) {
        assert.equal(r.status, 200);
      }

      const p3Db = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-3'`
      );
      const txSum = await pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points_delta), 0) AS total FROM "${tempSchema}".points_transactions WHERE participant_id = 'part-3'`
      );
      assert.equal(Number(p3Db.rows[0].points), 1000, 'Pontos nunca podem ultrapassar 1.000');
      assert.equal(Number(txSum.rows[0].total), 1000, 'Soma de transações deve bater exatamente 1.000');
      return '5×200 simultâneos -> points=1000, txSum=1000';
    });

    // ========================================================================
    // BLOCO F — ERROS, ROLLBACK E NÃO-VAZAMENTO (HTTP)
    // ========================================================================
    console.log('\n[3.4D] --- BLOCO F: Erros, Rollback e Não-Vazamento ---');

    await runCase('F1', 'Rota /api/* inexistente retorna JSON 404 (nunca HTML)', async () => {
      const res = await httpRequest(port, 'GET', '/api/rota-inexistente-34d');
      assert.equal(res.status, 404);
      assert.match(String(res.headers['content-type'] || ''), /application\/json/i);
      assert.equal(res.json?.code, 'API_NOT_FOUND');
      assertNoSensitiveLeak(res.rawBody, 'F1');
      return 'HTTP 404 JSON API_NOT_FOUND';
    });

    await runCase('F2', 'JSON malformado retorna HTTP 400 JSON limpo', async () => {
      const res = await httpRequest(port, 'POST', '/api/auth/login', {
        rawBody: '{"email": "quebrado"',
        contentType: 'application/json',
      });
      assert.equal(res.status, 400);
      assert.match(String(res.headers['content-type'] || ''), /application\/json/i);
      assert.equal(res.json?.code, 'INVALID_JSON_PAYLOAD');
      assertNoSensitiveLeak(res.rawBody, 'F2');
      return 'HTTP 400 JSON INVALID_JSON_PAYLOAD';
    });

    await runCase('F3', 'Falha assíncrona PG capturada por asyncHandler -> HTTP 500 JSON sem vazamento', async () => {
      const res = await httpRequest(port, 'GET', '/api/__homolog_test/async-pg-error');
      assert.equal(res.status, 500);
      assert.match(String(res.headers['content-type'] || ''), /application\/json/i);
      assert.equal(res.json?.code, 'INTERNAL_SERVER_ERROR');
      assertNoSensitiveLeak(res.rawBody, 'F3');

      // Confirma que o servidor Express continua saudável após erro assíncrono
      const rHealth = await httpRequest(port, 'GET', '/api/admin/settings');
      assert.equal(rHealth.status, 200);
      return 'HTTP 500 JSON limpo, servidor permaneceu saudável';
    });

    await runCase('F4', 'Rollback integral comprovado após erro no meio de transação PG', async () => {
      const res = await httpRequest(port, 'POST', '/api/__homolog_test/rollback-probe', {
        token: adminToken,
      });
      assert.equal(res.status, 500);
      assert.equal(res.json?.code, 'INTERNAL_SERVER_ERROR');
      assertNoSensitiveLeak(res.rawBody, 'F4');

      const checkRow = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM "${tempSchema}".startups WHERE id = 'st-rollback-probe'`
      );
      assert.equal(Number(checkRow.rows[0].cnt), 0, 'Registro inserido antes do erro deve ter sofrido rollback');
      return 'HTTP 500 + 0 registros persistidos no PG';
    });

    // ========================================================================
    // INVENTÁRIO DE `public` DEPOIS
    // ========================================================================
    const publicAfter = await capturePublicInventory(pool);
    assert.deepEqual(publicAfter, publicBefore, 'Schema public não pode sofrer nenhuma alteração!');
    console.log(
      `\n[3.4D] Inventário public DEPOIS: idêntico (tables=${publicAfter.tables.length}, routines=${publicAfter.routines.length}, triggers=${publicAfter.triggers.length}, indexes=${publicAfter.indexes.length})`
    );
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }

    // Limpeza obrigatória e verificação de remoção do schema temporário
    try {
      assertSafeTempSchema(tempSchema);
      await pool.query(`DROP SCHEMA IF EXISTS "${tempSchema}" CASCADE`);
      const checkSchema = await pool.query<{ schema_name: string }>(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
        [tempSchema]
      );
      assert.equal(
        checkSchema.rows.length,
        0,
        `Schema temporário ${tempSchema} ainda existe após DROP CASCADE!`
      );
      console.log(`[3.4D] Schema temporário "${tempSchema}" removido com sucesso (0 linhas em information_schema.schemata).`);
    } finally {
      await pool.end();
    }
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n[3.4D] HOMOLOGAÇÃO INTEGRADA HTTP/EXPRESS + POSTGRESQL CONCLUÍDA: ${passed}/${results.length} PASS.`);
}

main().catch((err) => {
  console.error('[3.4D] FALHA NA HOMOLOGAÇÃO:', err);
  process.exit(1);
});
