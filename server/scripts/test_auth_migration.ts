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
  getAuthRepository,
} from '../repositories/auth/authRepository';
import {
  createAuthMiddlewares,
  extractBearerToken,
  hashPassword,
  type RequestWithAuth,
  resolveSessionFromRequestAsync,
  verifyPassword,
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

function createAuthExpressApp(repo: AuthRepository): express.Express {
  const app = express();
  app.use(express.json());

  const { requireAuth, requireParticipant, requireAdmin } = createAuthMiddlewares(() => repo);

  app.get(
    '/api/auth/session',
    asyncHandler(async (req, res) => {
      const session = await resolveSessionFromRequestAsync(req, repo);
      if (!session) {
        res.status(401).json({
          authenticated: false,
          hasConfiguredAdmin: await repo.hasAdminAccount(),
          error: 'Sessão inválida, expirada ou não autenticada.',
        });
        return;
      }
      const userRecord = await repo.findUserForAuthById(session.userId);
      res.json({
        authenticated: true,
        session,
        user: userRecord?.participant ?? null,
        hasConfiguredAdmin: await repo.hasAdminAccount(),
      });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const { email, password } = (req.body || {}) as { email?: string; password?: string };
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!cleanEmail || !password) {
        res.status(401).json({ error: 'E-mail ou senha inválidos.', code: 'INVALID_CREDENTIALS' });
        return;
      }
      const userRecord = await repo.findUserForAuthByEmail(cleanEmail);
      if (!userRecord || userRecord.status === 'Inativo') {
        res.status(401).json({ error: 'E-mail ou senha inválidos.', code: 'INVALID_CREDENTIALS' });
        return;
      }
      if (
        !userRecord.passwordHash ||
        !userRecord.passwordHash.startsWith('scrypt$') ||
        !verifyPassword(password, userRecord.passwordHash)
      ) {
        res.status(401).json({ error: 'E-mail ou senha inválidos.', code: 'INVALID_CREDENTIALS' });
        return;
      }
      const sessionToken = await repo.createSession({
        userId: userRecord.id,
        email: userRecord.email,
        role: userRecord.role,
      });
      res.json({
        token: sessionToken.token,
        expiresAt: sessionToken.expiresAt,
        user: userRecord.participant,
      });
    })
  );

  app.post(
    '/api/auth/admin/login',
    asyncHandler(async (req, res) => {
      const { email, password } = (req.body || {}) as { email?: string; password?: string };
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!cleanEmail || !password) {
        res.status(400).json({ error: 'Informe o e-mail e a senha administrativa.' });
        return;
      }
      const userRecord = await repo.findUserForAuthByEmail(cleanEmail);
      if (!userRecord) {
        res.status(401).json({ error: 'Credenciais administrativas inválidas.' });
        return;
      }
      if (userRecord.role !== 'ADMIN') {
        res.status(403).json({ code: 'FORBIDDEN_PARTICIPANT_ACCOUNT' });
        return;
      }
      if (!verifyPassword(password, userRecord.passwordHash)) {
        res.status(401).json({ error: 'Credenciais administrativas inválidas.' });
        return;
      }
      const sessionToken = await repo.createSession({
        userId: userRecord.id,
        email: userRecord.email,
        role: 'ADMIN',
      });
      res.json({
        token: sessionToken.token,
        expiresAt: sessionToken.expiresAt,
        user: userRecord.participant,
      });
    })
  );

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req, res) => {
      const rawToken = extractBearerToken(req);
      if (rawToken) {
        await repo.revokeSessionByRawToken(rawToken);
      }
      await repo.clearLegacyCurrentSessionFlag();
      res.json({ success: true });
    })
  );

  app.post(
    '/api/participants/:id/reset-password',
    requireAdmin,
    asyncHandler<RequestWithAuth>(async (req, res) => {
      const result = await repo.resetParticipantPassword({
        adminId: req.authSession!.userId,
        participantId: String(req.params.id),
        newPassword: req.body?.newPassword,
        confirmPassword: req.body?.confirmPassword,
      });
      res.status(result.httpStatus).json(result);
    })
  );

  app.get('/api/protected/any', requireAuth, (req: RequestWithAuth, res) => {
    res.json({ ok: true, role: req.authSession?.role, userId: req.authSession?.userId });
  });

  app.get('/api/protected/participant', requireParticipant, (req: RequestWithAuth, res) => {
    res.json({ ok: true, userId: req.authSession?.userId });
  });

  app.get('/api/protected/admin', requireAdmin, (req: RequestWithAuth, res) => {
    res.json({ ok: true, userId: req.authSession?.userId });
  });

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
): Promise<{ status: number; body: Record<string, unknown> }> {
  const payload = options?.body !== undefined ? JSON.stringify(options.body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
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
            body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runFullAuthSuiteForDriver(
  label: string,
  repo: AuthRepository
): Promise<void> {
  const app = createAuthExpressApp(repo);
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const port = addr.port;

    await runTest(`[${label}] hasAdminAccount e countOtherActiveAdmins refletem admins ativos`, async () => {
      assert.equal(await repo.hasAdminAccount(), true);
      assert.equal(await repo.countOtherActiveAdmins('adm-1'), 1);
      assert.equal(await repo.countOtherActiveAdmins('part-1'), 2);
    });

    let participantToken = '';
    let adminToken = '';

    await runTest(`[${label}] Login válido e inválido (participante, senha errada, conta inativa)`, async () => {
      const badPwd = await httpRequestJson(port, 'POST', '/api/auth/login', {
        body: { email: 'part@test.local', password: 'WrongPassword123' },
      });
      assert.equal(badPwd.status, 401);
      assert.equal(badPwd.body.code, 'INVALID_CREDENTIALS');

      const inactive = await httpRequestJson(port, 'POST', '/api/auth/login', {
        body: { email: 'inactive@test.local', password: 'InactivePassword123' },
      });
      assert.equal(inactive.status, 401);

      const okPart = await httpRequestJson(port, 'POST', '/api/auth/login', {
        body: { email: 'part@test.local', password: 'PartPassword123' },
      });
      assert.equal(okPart.status, 200);
      assert.equal(typeof okPart.body.token, 'string');
      assert.equal((okPart.body.user as Record<string, unknown>).id, 'part-1');
      participantToken = String(okPart.body.token);
    });

    await runTest(`[${label}] Login administrativo bloqueia PARTICIPANT (403) e autentica ADMIN`, async () => {
      const forbidden = await httpRequestJson(port, 'POST', '/api/auth/admin/login', {
        body: { email: 'part@test.local', password: 'PartPassword123' },
      });
      assert.equal(forbidden.status, 403);
      assert.equal(forbidden.body.code, 'FORBIDDEN_PARTICIPANT_ACCOUNT');

      const okAdmin = await httpRequestJson(port, 'POST', '/api/auth/admin/login', {
        body: { email: 'admin1@test.local', password: 'AdminPassword123' },
      });
      assert.equal(okAdmin.status, 200);
      assert.equal(typeof okAdmin.body.token, 'string');
      adminToken = String(okAdmin.body.token);
    });

    await runTest(`[${label}] Sessão recuperada e middlewares RBAC (401/403/200) no Express 4.21.2`, async () => {
      const unauth = await httpRequestJson(port, 'GET', '/api/protected/any');
      assert.equal(unauth.status, 401);
      assert.equal(unauth.body.code, 'AUTH_REQUIRED');

      const sess = await httpRequestJson(port, 'GET', '/api/auth/session', {
        token: participantToken,
      });
      assert.equal(sess.status, 200);
      assert.equal(sess.body.authenticated, true);
      assert.equal((sess.body.user as Record<string, unknown>).email, 'part@test.local');

      // PARTICIPANT em rota de participante (200) vs rota de admin (403)
      const partOk = await httpRequestJson(port, 'GET', '/api/protected/participant', {
        token: participantToken,
      });
      assert.equal(partOk.status, 200);

      const partForbiddenAdmin = await httpRequestJson(port, 'GET', '/api/protected/admin', {
        token: participantToken,
      });
      assert.equal(partForbiddenAdmin.status, 403);
      assert.equal(partForbiddenAdmin.body.code, 'FORBIDDEN_ADMIN_ONLY');

      // ADMIN em rota de admin (200) vs rota de participante (403)
      const adminOk = await httpRequestJson(port, 'GET', '/api/protected/admin', {
        token: adminToken,
      });
      assert.equal(adminOk.status, 200);

      const adminForbiddenPart = await httpRequestJson(port, 'GET', '/api/protected/participant', {
        token: adminToken,
      });
      assert.equal(adminForbiddenPart.status, 403);
      assert.equal(adminForbiddenPart.body.code, 'PARTICIPANT_ROLE_REQUIRED');
    });

    await runTest(`[${label}] Expiração automática e logout invalidam a sessão`, async () => {
      const now = Date.now();
      const shortSess = await repo.createSession({
        userId: 'part-1',
        email: 'part@test.local',
        role: 'PARTICIPANT',
        ttlMs: 1_000,
        nowMs: now - 5_000, // já expirada
      });
      const resolvedExpired = await repo.resolveSessionByRawToken(shortSess.token, now);
      assert.equal(resolvedExpired, null);

      const logoutRes = await httpRequestJson(port, 'POST', '/api/auth/logout', {
        token: participantToken,
      });
      assert.equal(logoutRes.status, 200);

      const afterLogout = await httpRequestJson(port, 'GET', '/api/auth/session', {
        token: participantToken,
      });
      assert.equal(afterLogout.status, 401);
    });

    await runTest(`[${label}] Reset administrativo de senha respeita RBAC, atualiza hash e revoga sessões`, async () => {
      // Cria 2 sessões ativas para o participante
      const s1 = await repo.createSession({
        userId: 'part-1',
        email: 'part@test.local',
        role: 'PARTICIPANT',
      });
      const s2 = await repo.createSession({
        userId: 'part-1',
        email: 'part@test.local',
        role: 'PARTICIPANT',
      });

      // Não pode redefinir senha de outro ADMIN
      const resetAdminDenied = await httpRequestJson(port, 'POST', '/api/participants/adm-2/reset-password', {
        token: adminToken,
        body: { newPassword: 'NewPassword999', confirmPassword: 'NewPassword999' },
      });
      assert.equal(resetAdminDenied.status, 403);
      assert.equal(resetAdminDenied.body.code, 'ADMIN_PASSWORD_RESET_FORBIDDEN');

      // Senha fraca -> 400
      const weak = await httpRequestJson(port, 'POST', '/api/participants/part-1/reset-password', {
        token: adminToken,
        body: { newPassword: '123', confirmPassword: '123' },
      });
      assert.equal(weak.status, 400);
      assert.equal(weak.body.code, 'WEAK_PASSWORD');

      // Reset válido do participante -> 200 + revoga sessões anteriores
      const resetOk = await httpRequestJson(port, 'POST', '/api/participants/part-1/reset-password', {
        token: adminToken,
        body: { newPassword: 'NewStrongPassword2026', confirmPassword: 'NewStrongPassword2026' },
      });
      assert.equal(resetOk.status, 200);
      assert.equal(resetOk.body.ok, true);
      assert.ok(Number(resetOk.body.sessionsRevoked) >= 2);

      // Sessões anteriores revogadas
      assert.equal(await repo.resolveSessionByRawToken(s1.token), null);
      assert.equal(await repo.resolveSessionByRawToken(s2.token), null);

      // Senha antiga rejeitada; nova senha aceita
      const oldLogin = await httpRequestJson(port, 'POST', '/api/auth/login', {
        body: { email: 'part@test.local', password: 'PartPassword123' },
      });
      assert.equal(oldLogin.status, 401);

      const newLogin = await httpRequestJson(port, 'POST', '/api/auth/login', {
        body: { email: 'part@test.local', password: 'NewStrongPassword2026' },
      });
      assert.equal(newLogin.status, 200);
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

function createSeededSqliteMemoryDb(): DatabaseSync {
  const memDb = new DatabaseSync(':memory:');
  const schemaPath = path.resolve(__dirname, '../db/schema.sql');
  memDb.exec(fs.readFileSync(schemaPath, 'utf-8'));

  const extraCols = [
    ['phone', 'TEXT'],
    ['startup_id', 'TEXT'],
    ['disqualified_at', 'TEXT'],
    ['disqualified_by', 'TEXT'],
    ['disqualification_reason', 'TEXT'],
    ['image_publicity_consent', 'INTEGER NOT NULL DEFAULT 0'],
    ['image_publicity_consent_updated_at', 'TEXT'],
    ['image_publicity_consent_version', 'TEXT'],
    ['privacy_notice_accepted', 'INTEGER NOT NULL DEFAULT 0'],
    ['privacy_notice_accepted_at', 'TEXT'],
    ['privacy_notice_version', 'TEXT'],
  ];
  const existingCols = (memDb.prepare('PRAGMA table_info(participants)').all() as { name: string }[]).map(
    (c) => c.name
  );
  for (const [col, def] of extraCols) {
    if (!existingCols.includes(col)) {
      memDb.exec(`ALTER TABLE participants ADD COLUMN ${col} ${def};`);
    }
  }

  const insert = memDb.prepare(`
    INSERT INTO participants (
      id, name, nickname, email, password_hash, role, avatar, points,
      ranking_position, completed_missions_count, visited_startups_json,
      registered_at, status, show_nickname_in_public_ranking,
      allow_activity_notifications, share_startup_interests, is_current_session
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 0, '[]', '04/12/2026, 10:00', ?, 1, 1, 0, 0)
  `);

  insert.run('part-1', 'Participante Teste', 'Part', 'part@test.local', hashPassword('PartPassword123'), 'PARTICIPANT', 'PT', 'Ativo');
  insert.run('part-inactive', 'Inativo Teste', 'Inat', 'inactive@test.local', hashPassword('InactivePassword123'), 'PARTICIPANT', 'IT', 'Inativo');
  insert.run('adm-1', 'Admin Principal', 'Adm1', 'admin1@test.local', hashPassword('AdminPassword123'), 'ADMIN', 'A1', 'Ativo');
  insert.run('adm-2', 'Admin Secundário', 'Adm2', 'admin2@test.local', hashPassword('Admin2Password123'), 'ADMIN', 'A2', 'Ativo');

  return memDb;
}

async function runDatabaseFailureTest(): Promise<void> {
  await runTest('[PG-Mock] Falha de conexão/erro de banco é encaminhada ao error handler do Express 4', async () => {
    const failingPool: PgPoolLike & { query: () => Promise<never> } = {
      async connect() {
        throw new Error('PG_CONNECTION_REFUSED_SIMULATED');
      },
      async query() {
        throw new Error('PG_QUERY_TIMEOUT_SIMULATED');
      },
    };
    const failingRepo = createPgAuthRepository(failingPool);
    const app = createAuthExpressApp(failingRepo);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');

      const loginErr = await httpRequestJson(addr.port, 'POST', '/api/auth/login', {
        body: { email: 'part@test.local', password: 'PartPassword123' },
      });
      assert.equal(loginErr.status, 500);
      assert.equal(loginErr.body.code, 'INTERNAL_TEST_ERROR');
      assert.match(String(loginErr.body.error), /PG_QUERY_TIMEOUT_SIMULATED/);

      const middlewareErr = await httpRequestJson(addr.port, 'GET', '/api/protected/admin', {
        token: 'qualquer-token-bearer',
      });
      assert.equal(middlewareErr.status, 500);
      assert.equal(middlewareErr.body.code, 'INTERNAL_TEST_ERROR');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
}

async function runRealSupabasePgAuthTests(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL não configurada no ambiente local para o teste isolado PostgreSQL.');
  }

  const schemaName = `test_pg_auth_${Date.now()}`;
  assert.match(schemaName, /^test_pg_auth_[0-9]+$/);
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
  console.log(`ISOLATED_AUTH_PG_SCHEMA=${schemaName}`);

  try {
    await pool.query(`CREATE SCHEMA "${schemaName}"`);
    await runPgMigrations(pool, { schemaName });

    // Popula usuários de teste exclusivamente no schema temporário
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      const insertSql = `
        INSERT INTO participants (
          id, event_id, name, nickname, email, password_hash, role, avatar, points,
          ranking_position, completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session
        ) VALUES ($1, 'default', $2, $3, $4, $5, $6, $7, 0, 1, 0, '[]'::jsonb, '04/12/2026, 10:00', $8, TRUE, TRUE, FALSE, FALSE)
      `;
      await client.query(insertSql, ['part-1', 'Participante PG', 'PartPG', 'part@test.local', hashPassword('PartPassword123'), 'PARTICIPANT', 'PP', 'Ativo']);
      await client.query(insertSql, ['part-inactive', 'Inativo PG', 'InatPG', 'inactive@test.local', hashPassword('InactivePassword123'), 'PARTICIPANT', 'IP', 'Inativo']);
      await client.query(insertSql, ['adm-1', 'Admin PG 1', 'AdmPG1', 'admin1@test.local', hashPassword('AdminPassword123'), 'ADMIN', 'A1', 'Ativo']);
      await client.query(insertSql, ['adm-2', 'Admin PG 2', 'AdmPG2', 'admin2@test.local', hashPassword('Admin2Password123'), 'ADMIN', 'A2', 'Ativo']);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const pgRepo = createPgAuthRepository(pool, { schemaName });
    await runFullAuthSuiteForDriver('PostgreSQL-17.12', pgRepo);
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    const checkExists = await pool.query<{ schema_name: string }>(
      'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
      [schemaName]
    );
    assert.equal(checkExists.rowCount, 0, 'Schema temporário deve ser removido após o teste');
    const publicAfter = await capturePublicSnapshot();
    assert.equal(publicAfter, publicBefore, 'Schema public deve permanecer 100% intacto');
    await pool.end();
  }

  await runTest('[PostgreSQL-17.12] Schema temporário removido e schema public 100% intacto', () => {
    assert.ok(true);
  });
}

async function main(): Promise<void> {
  // 0. Validação de seleção de driver
  await runTest('DB_DRIVER padrão é sqlite e getAuthRepository seleciona sqlite por padrão', () => {
    assert.equal(resolveDbDriver({}), 'sqlite');
    const defaultRepo = getAuthRepository({});
    assert.equal(defaultRepo.driver, 'sqlite');
  });

  // 1. Suíte completa no SQLite (:memory:)
  const memDb = createSeededSqliteMemoryDb();
  try {
    const sqliteRepo = createSqliteAuthRepository(memDb);
    await runFullAuthSuiteForDriver('SQLite', sqliteRepo);
  } finally {
    memDb.close();
  }

  // 2. Falhas de conexão / erros de banco
  await runDatabaseFailureTest();

  // 3. Suíte completa no PostgreSQL 17.12 real (schema temporário isolado)
  await runRealSupabasePgAuthTests();

  console.log(`\nALL_AUTH_MIGRATION_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('TEST_AUTH_MIGRATION_FAILED:', err);
  process.exit(1);
});
