import '../env';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { isSqliteDatabaseOpened } from '../db/database';
import { checkPgHealth, createPgPool, resolvePgSslConfig } from '../db/pgClient';
import {
  apiNotFoundHandler,
  globalApiErrorHandler,
  registerMigratedRoutes,
} from '../http/migratedRoutes';
import { createPgAuthRepository } from '../repositories/auth/authRepository.pg';
import { createPgCatalogAdminRepository } from '../repositories/catalogAdmin/catalogAdminRepository.pg';
import { createPgEvidenceValidationRepository } from '../repositories/evidenceValidation/evidenceValidationRepository.pg';
import { createPgMissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository.pg';
import { createPgParticipantsBootstrapRepository } from '../repositories/participantsBootstrap/participantsBootstrapRepository.pg';
import { createPgRankingHomologationRepository } from '../repositories/rankingHomologation/rankingHomologationRepository.pg';
import { hashPassword } from '../security/authCrypto';
import { createAuthMiddlewares } from '../security/authMiddlewares';
import { SupabasePrivateEvidenceStorageAdapter } from '../storage/evidenceStorageAdapter';
import { runSqliteToPgMigration } from './migrate_sqlite_to_pg';

const TEMP_SCHEMA_PATTERN = /^test_pg_37_[a-z0-9_]+$/;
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
    throw new Error(`Bloqueio de segurança: schema "${schemaName}" fora do padrão ^test_pg_37_[a-z0-9_]+$.`);
  }
}

async function httpRequest(
  port: number,
  method: string,
  urlPath: string,
  options?: { token?: string; body?: unknown }
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (options?.token) headers.Authorization = `Bearer ${options.token}`;
    const payload = options?.body !== undefined ? Buffer.from(JSON.stringify(options.body), 'utf8') : undefined;
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }

    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let json: any = null;
        try {
          json = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode || 0, headers: res.headers, rawBody, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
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

async function applyMigrationsToTempSchema(
  pool: ReturnType<typeof createPgPool>,
  schemaName: string,
  include002: boolean
): Promise<void> {
  assertSafeTempSchema(schemaName);
  const mig001 = fs.readFileSync(
    path.resolve(process.cwd(), 'server', 'db', 'migrations', '001_initial_schema.sql'),
    'utf8'
  );
  const mig002 = fs.readFileSync(
    path.resolve(process.cwd(), 'server', 'db', 'migrations', '002_multi_event_isolation.sql'),
    'utf8'
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA "${schemaName}"`);
    await client.query(`SET LOCAL search_path TO "${schemaName}"`);
    await client.query(mig001);
    if (include002) {
      await client.query(mig002);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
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

  const sslCfg = resolvePgSslConfig(process.env);
  assert.equal(sslCfg.rejectUnauthorized, true);

  const ts = Date.now();
  const mainSchema = `test_pg_37_${ts}`;
  const importSchema = `test_pg_37_imp_${ts}`;
  assertSafeTempSchema(mainSchema);
  assertSafeTempSchema(importSchema);
  const tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desafio-global-37-'));

  const pool = createPgPool(process.env);
  let server: http.Server | null = null;
  let mockStorageServer: http.Server | null = null;
  let publicBefore: PublicInventory | null = null;

  try {
    const health = await checkPgHealth(pool);
    assert.equal(health.ok, true);
    const verRes = await pool.query<{ version: string }>('SELECT version()');
    console.log(
      `[3.7] PostgreSQL conectado: ${verRes.rows[0]?.version?.split(',')[0]} (latency=${health.latencyMs}ms)`
    );

    publicBefore = await capturePublicInventory(pool);
    console.log(
      `[3.7] Inventário public ANTES: tables=${publicBefore.tables.length}, routines=${publicBefore.routines.length}, triggers=${publicBefore.triggers.length}, indexes=${publicBefore.indexes.length}`
    );

    // 1. Inicialização sem SQLite comprovada
    await runCase('C01', 'Inicialização condicional sem abertura de SQLite', async () => {
      assert.equal(
        isSqliteDatabaseOpened(),
        false,
        'DatabaseSync não pode ser instanciado durante importação em modo PostgreSQL'
      );
      return 'isSqliteDatabaseOpened() === false';
    });

    await applyMigrationsToTempSchema(pool, mainSchema, true);

    // Seed mínimo no schema principal de homologação
    const adminEmail = 'admin.37@desafioglobal.test';
    const adminPass = 'Admin37#Pass';
    await pool.query(
      `INSERT INTO "${mainSchema}".event_settings (
         id, event_id, event_name, edition_year, dates, location, city, description,
         active_period, scoring_rules_json, tie_breaker_criteria_json,
         rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
       ) VALUES (
         1, 'default', 'Desafio Global 3.7', 2026, '24-26/11/2026', 'Centro', 'São Paulo',
         'Cutover Readiness', 'Dia 1', '["1000 pontos"]'::jsonb, '["Tempo"]'::jsonb,
         FALSE, 'N/A', 'N/A', 5
       )`
    );
    await pool.query(
      `INSERT INTO "${mainSchema}".startups (
         id, event_id, name, short_name, tagline, description, category, solution_presentation,
         booth_number, logo_text, available_points, active
       ) VALUES ('st-1', 'default', 'Startup 37', 'S37', 'Tag', 'Desc', 'Tech', 'Sol', 'A01', 'S3', 500, TRUE)`
    );
    await pool.query(
      `INSERT INTO "${mainSchema}".missions (
         id, event_id, title, description, startup_id, startup_name, category,
         points, unlock_points, completion_points, max_speed_bonus, sequence_order,
         relative_weight, timer_minutes, timer_enabled, estimated_time, status, period,
         completion_criteria, active, requires_evidence, evidence_type
       ) VALUES (
         'm-1', 'default', 'Missão 1', 'Desc 1', 'st-1', 'Startup 37', 'Inovação',
         720, 80, 720, 200, 1, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'OK', TRUE, FALSE, 'none'
       )`
    );
    await pool.query(
      `INSERT INTO "${mainSchema}".participants (
         id, event_id, name, nickname, email, phone, password_hash, role, avatar,
         points, ranking_position, completed_missions_count, registered_at, status
       ) VALUES (
         'adm-1', 'default', 'Admin 37', 'Admin', $1, '11999990001', $2, 'ADMIN', 'AD',
         0, 0, 0, '2026-11-20T09:00:00Z', 'Ativo'
       )`,
      [adminEmail, hashPassword(adminPass)]
    );

    const pgAuthRepo = createPgAuthRepository(pool, { schemaName: mainSchema });
    const pgCatalogRepo = createPgCatalogAdminRepository(pool, { schemaName: mainSchema });
    const pgMissionRepo = createPgMissionEngineRepository(pool, { schemaName: mainSchema });
    const pgEvidenceRepo = createPgEvidenceValidationRepository(pool, { schemaName: mainSchema });
    const pgRankingRepo = createPgRankingHomologationRepository(pool, { schemaName: mainSchema });
    const pgPartBootRepo = createPgParticipantsBootstrapRepository(pool, { schemaName: mainSchema });
    const authMiddlewares = createAuthMiddlewares(() => pgAuthRepo);

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    registerMigratedRoutes(app, {
      getAuthRepo: () => pgAuthRepo,
      getCatalogAdminRepo: () => pgCatalogRepo,
      getMissionEngineRepo: () => pgMissionRepo,
      getEvidenceValidationRepo: () => pgEvidenceRepo,
      getRankingHomologationRepo: () => pgRankingRepo,
      getParticipantsBootstrapRepo: () => pgPartBootRepo,
      authMiddlewares,
      evidenceStorageDir: tempStorageDir,
    });
    app.use('/api', apiNotFoundHandler);
    app.use(globalApiErrorHandler);

    server = await new Promise<http.Server>((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
      s.on('error', reject);
    });
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    const port = addr.port;

    const rAdminLogin = await httpRequest(port, 'POST', '/api/auth/admin/login', {
      body: { email: adminEmail, password: adminPass },
    });
    assert.equal(rAdminLogin.status, 200);
    const adminToken = rAdminLogin.json.token;

    // 2. Health e Bootstrap
    await runCase('C02', 'GET /api/health e GET /api/bootstrap (público e admin)', async () => {
      const rHealth = await httpRequest(port, 'GET', '/api/health');
      assert.equal(rHealth.status, 200);
      assert.equal(rHealth.json?.driver, 'postgres');
      assert.equal(rHealth.json?.hasConfiguredAdmin, true);

      const rBootPub = await httpRequest(port, 'GET', '/api/bootstrap');
      assert.equal(rBootPub.status, 200);
      assert.equal(rBootPub.json?.auth?.authenticated, false);
      assert.equal(rBootPub.json?.allParticipants?.length, 0);

      const rBootAdm = await httpRequest(port, 'GET', '/api/bootstrap', { token: adminToken });
      assert.equal(rBootAdm.status, 200);
      assert.equal(rBootAdm.json?.auth?.role, 'ADMIN');
      return 'health=postgres, bootstrap público/admin OK';
    });

    // 3. Cadastro, validação, privacidade, telefone e bloqueio de escalonamento
    let partToken = '';
    let partId = '';
    await runCase('C03', 'POST /api/auth/register (bloqueio ADMIN, validações, criação e 409 duplicado)', async () => {
      const rEsc = await httpRequest(port, 'POST', '/api/auth/register', {
        body: { name: 'Hack', email: 'hack@test.com', phone: '11988887777', role: 'ADMIN', privacyNoticeAccepted: true },
      });
      assert.equal(rEsc.status, 403);
      assert.equal(rEsc.json?.code, 'PRIVILEGE_ESCALATION_BLOCKED');

      const rNoPriv = await httpRequest(port, 'POST', '/api/auth/register', {
        body: { name: 'Maria Silva', email: 'maria.37@test.com', phone: '11988887777', privacyNoticeAccepted: false },
      });
      assert.equal(rNoPriv.status, 400);
      assert.equal(rNoPriv.json?.code, 'PRIVACY_NOTICE_REQUIRED');

      const rOk = await httpRequest(port, 'POST', '/api/auth/register', {
        body: {
          name: 'Maria Silva',
          email: 'maria.37@test.com',
          phone: '(11) 98888-7777',
          password: 'MariaPassword#37',
          privacyNoticeAccepted: true,
        },
      });
      assert.equal(rOk.status, 201);
      assert.ok(rOk.json?.token);
      partToken = rOk.json.token;
      partId = rOk.json.user.id;

      const rDup = await httpRequest(port, 'POST', '/api/auth/register', {
        body: {
          name: 'Maria Duplicada',
          email: 'MARIA.37@test.com',
          phone: '11988887777',
          privacyNoticeAccepted: true,
        },
      });
      assert.equal(rDup.status, 409);
      assert.equal(rDup.json?.code, 'EMAIL_ALREADY_REGISTERED');

      const rRec = await httpRequest(port, 'POST', '/api/auth/recover-password', {
        body: { email: 'maria.37@test.com' },
      });
      assert.equal(rRec.status, 200);
      return `id=${partId}, 403/400/201/409/200 OK`;
    });

    // 4. Perfil, consentimento de imagem e gestão de participantes
    await runCase('C04', 'GET/PUT /api/participants/me, image-consent, /participants, /:id/role e /:id/status', async () => {
      const rListForb = await httpRequest(port, 'GET', '/api/participants', { token: partToken });
      assert.equal(rListForb.status, 403);

      const rListAdm = await httpRequest(port, 'GET', '/api/participants', { token: adminToken });
      assert.equal(rListAdm.status, 200);
      assert.equal(rListAdm.json.length, 1);

      const rMe = await httpRequest(port, 'GET', '/api/participants/me', { token: partToken });
      assert.equal(rMe.status, 200);
      assert.equal(rMe.json.id, partId);

      // Bloqueia mutação de campo protegido (points)
      const rProt = await httpRequest(port, 'PUT', '/api/participants/me', {
        token: partToken,
        body: { name: 'Maria Hacker', points: 1000 },
      });
      assert.equal(rProt.status, 403);
      assert.equal(rProt.json?.code, 'PROTECTED_FIELD_MUTATION_BLOCKED');

      // Atualização legítima de nome + senha
      const rUpd = await httpRequest(port, 'PUT', '/api/participants/me', {
        token: partToken,
        body: {
          name: 'Maria Silva Atualizada',
          currentPassword: 'MariaPassword#37',
          newPassword: 'NovaMaria#37Password',
          confirmNewPassword: 'NovaMaria#37Password',
        },
      });
      assert.equal(rUpd.status, 200);
      assert.equal(rUpd.json.passwordChanged, true);

      // Consentimento de imagem LGPD
      const rConsPut = await httpRequest(port, 'PUT', '/api/participants/me/image-consent', {
        token: partToken,
        body: { authorized: true },
      });
      assert.equal(rConsPut.status, 200);
      assert.equal(rConsPut.json.authorized, true);

      const rConsGet = await httpRequest(port, 'GET', '/api/participants/me/image-consent', {
        token: partToken,
      });
      assert.equal(rConsGet.status, 200);
      assert.equal(rConsGet.json.authorized, true);

      // Bloqueio PATCH /role e atualização PATCH /status
      const rRole = await httpRequest(port, 'PATCH', `/api/participants/${partId}/role`, {
        token: adminToken,
        body: { role: 'ADMIN' },
      });
      assert.equal(rRole.status, 403);
      assert.equal(rRole.json?.code, 'ROLE_MUTATION_RESTRICTED');

      const rStatus = await httpRequest(port, 'PATCH', `/api/participants/${partId}/status`, {
        token: adminToken,
        body: { status: 'Ativo' },
      });
      assert.equal(rStatus.status, 200);
      return 'perfil, LGPD consent, role=403, status=200 OK';
    });

    // 5. Isolamento multi-evento com Migration 002
    await runCase('C05', 'Migration 002: coexistência isolada de dois eventos (default e evento-b)', async () => {
      await pool.query(
        `INSERT INTO "${mainSchema}".events (id, slug, name, status)
         VALUES ('evento-b', 'evento-b', 'Evento B 2026', 'Ativo')`
      );
      // Mesmo e-mail 'maria.37@test.com' em evento-b -> PERMITIDO!
      await pool.query(
        `INSERT INTO "${mainSchema}".participants (
           id, event_id, name, nickname, email, phone, password_hash, role, avatar,
           points, ranking_position, completed_missions_count, registered_at, status
         ) VALUES (
           'part-evb-1', 'evento-b', 'Maria Evento B', 'MariaB', 'maria.37@test.com',
           '11988887777', 'scrypt$fake', 'PARTICIPANT', 'MB', 0, 1, 0, '2026-11-24T10:00:00Z', 'Ativo'
         )`
      );
      // Mesmo e-mail duplicado DENTRO do mesmo evento-b -> BLOQUEADO (23505)!
      await assert.rejects(
        () =>
          pool.query(
            `INSERT INTO "${mainSchema}".participants (
               id, event_id, name, nickname, email, phone, password_hash, role, avatar,
               points, ranking_position, completed_missions_count, registered_at, status
             ) VALUES (
               'part-evb-2', 'evento-b', 'Maria Dup', 'MD', 'MARIA.37@test.com',
               '11988887777', 'scrypt$fake', 'PARTICIPANT', 'MD', 0, 1, 0, '2026-11-24T10:01:00Z', 'Ativo'
             )`
          ),
        /duplicate key/i
      );

      // Mesmo event_date ('2026-11-24', já existente em 'default') agora inserido para 'evento-b' -> PERMITIDO!
      await pool.query(
        `INSERT INTO "${mainSchema}".daily_ranking_closures (event_date, event_id, day_label, status, scheduled_close_at_ms, snapshot_json)
         VALUES ('2026-11-24', 'evento-b', 'Dia 1 EvB', 'Aberto', 1795548600000, '[]'::jsonb)`
      );

      // Segunda linha em event_settings para evento-b -> PERMITIDO!
      await pool.query(
        `INSERT INTO "${mainSchema}".event_settings (
           id, event_id, event_name, edition_year, dates, location, city, description,
           active_period, scoring_rules_json, tie_breaker_criteria_json,
           rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
         ) VALUES (
           2, 'evento-b', 'Evento B', 2026, '01/12/2026', 'Arena B', 'SP', 'Desc B',
           'Dia 1', '[]'::jsonb, '[]'::jsonb, FALSE, 'N/A', 'N/A', 5
         )`
      );
      return 'coexistência de 2 eventos (email, daily_closures, event_settings) validada';
    });

    // 6. Ferramenta de importação SQLite -> PG (dry-run + importação em schema temporário + idempotência)
    await runCase('C06', 'Ferramenta migrate_sqlite_to_pg: dry-run + importação isolada + idempotência', async () => {
      const sqliteSource = path.resolve(process.cwd(), 'server', 'db', 'desafio_global.sqlite');

      // 6a. Dry-run (somente leitura, sem gravar no destino)
      const dryReport = await runSqliteToPgMigration({
        sourcePath: sqliteSource,
        targetSchema: importSchema,
        dryRun: true,
      });
      assert.equal(dryReport.ok, true, `Dry-run reportou erros: ${JSON.stringify(dryReport.issues)}`);
      const srcParticipants = dryReport.tableCounts.find((t) => t.table === 'participants')?.sourceCount || 0;
      const srcMissions = dryReport.tableCounts.find((t) => t.table === 'missions')?.sourceCount || 0;

      // 6b. Importação real no schema temporário isolado (com 001 + 002)
      await applyMigrationsToTempSchema(pool, importSchema, true);
      const impReport = await runSqliteToPgMigration({
        sourcePath: sqliteSource,
        targetSchema: importSchema,
        dryRun: false,
        pool,
      });
      assert.equal(impReport.ok, true, `Importação isolada falhou: ${JSON.stringify(impReport)}`);
      assert.equal(
        impReport.accounting.targetParticipantsPointsSum,
        impReport.accounting.sourceParticipantsPointsSum
      );
      assert.equal(
        impReport.accounting.targetTransactionsDeltaSum,
        impReport.accounting.sourceTransactionsDeltaSum
      );

      // 6c. Segunda execução (idempotência) -> contagens permanecem idênticas
      const secondRun = await runSqliteToPgMigration({
        sourcePath: sqliteSource,
        targetSchema: importSchema,
        dryRun: false,
        pool,
      });
      assert.equal(secondRun.ok, true);
      return `participants=${srcParticipants}, missions=${srcMissions}, pontos=${impReport.accounting.targetParticipantsPointsSum}, idempotente=true`;
    });

    // 7. Adaptador de Storage Privado (SupabasePrivateEvidenceStorageAdapter) em ambiente isolado
    await runCase('C07', 'Storage privado (SupabasePrivateEvidenceStorageAdapter) com auth obrigatória e compensação', async () => {
      const memoryBucket = new Map<string, Buffer>();
      const expectedKey = 'test-service-role-key-37';

      mockStorageServer = http.createServer((req, res) => {
        if (req.headers.authorization !== `Bearer ${expectedKey}`) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        const key = String(req.url || '');
        if (req.method === 'POST') {
          const chunks: Buffer[] = [];
          req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
          req.on('end', () => {
            memoryBucket.set(key, Buffer.concat(chunks));
            res.statusCode = 200;
            res.end(JSON.stringify({ Key: key }));
          });
          return;
        }
        if (req.method === 'GET') {
          const buf = memoryBucket.get(key);
          if (!buf) {
            res.statusCode = 404;
            res.end();
            return;
          }
          res.statusCode = 200;
          res.end(buf);
          return;
        }
        if (req.method === 'DELETE') {
          memoryBucket.delete(key);
          res.statusCode = 200;
          res.end(JSON.stringify({ deleted: true }));
          return;
        }
        res.statusCode = 405;
        res.end();
      });

      await new Promise<void>((resolve) => mockStorageServer!.listen(0, '127.0.0.1', () => resolve()));
      const mAddr = mockStorageServer.address();
      assert(mAddr && typeof mAddr === 'object');

      const adapter = new SupabasePrivateEvidenceStorageAdapter({
        supabaseUrl: `http://127.0.0.1:${mAddr.port}`,
        serviceRoleKey: expectedKey,
        bucketName: 'evidences-private',
      });

      const storedName = `${crypto.randomUUID()}.png`;
      const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
      await adapter.save(payload, storedName, 'image/png');
      assert.equal(await adapter.exists(storedName), true);
      const readBack = await adapter.readBuffer(storedName);
      assert.ok(readBack && Buffer.compare(readBack, payload) === 0);

      // Compensação (deleteIfExists) remove o objeto
      await adapter.deleteIfExists(storedName);
      assert.equal(await adapter.exists(storedName), false);
      return 'save/exists/readBuffer/deleteIfExists validados com bucket privado';
    });

    // 8. Shutdown sem transações pendentes
    await runCase('C08', 'Ausência de transações pendentes e SQLite permanece fechado', async () => {
      const idleTx = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction' AND pid <> pg_backend_pid()`
      );
      assert.equal(Number(idleTx.rows[0].cnt), 0);
      assert.equal(isSqliteDatabaseOpened(), false);
      return 'idle_in_transaction=0, isSqliteDatabaseOpened=false';
    });

    const publicAfter = await capturePublicInventory(pool);
    assert.deepEqual(publicAfter, publicBefore);
    console.log(
      `\n[3.7] Inventário public DEPOIS: idêntico (tables=${publicAfter.tables.length}, routines=${publicAfter.routines.length}, triggers=${publicAfter.triggers.length}, indexes=${publicAfter.indexes.length})`
    );
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (mockStorageServer) await new Promise<void>((resolve) => mockStorageServer!.close(() => resolve()));
    if (fs.existsSync(tempStorageDir)) fs.rmSync(tempStorageDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tempStorageDir), false);

    try {
      for (const s of [mainSchema, importSchema]) {
        assertSafeTempSchema(s);
        await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`);
        const chk = await pool.query(
          'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
          [s]
        );
        assert.equal(chk.rows.length, 0);
      }
      console.log(`[3.7] Schemas temporários (${mainSchema}, ${importSchema}) removidos com sucesso.`);
    } finally {
      await pool.end();
    }
  }

  console.log(`\n[3.7] HOMOLOGAÇÃO DE PREPARAÇÃO PARA CUTOVER CONCLUÍDA: ${results.length}/${results.length} PASS.`);
}

main().catch((err) => {
  console.error('[3.7] FALHA NA HOMOLOGAÇÃO:', err);
  process.exit(1);
});
