import '../env';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { checkPgHealth, createPgPool, resolvePgSslConfig } from '../db/pgClient';
import { asyncHandler } from '../http/asyncHandler';
import {
  apiNotFoundHandler,
  globalApiErrorHandler,
  registerMigratedRoutes,
} from '../http/migratedRoutes';
import { createPgAuthRepository } from '../repositories/auth/authRepository.pg';
import { createPgCatalogAdminRepository } from '../repositories/catalogAdmin/catalogAdminRepository.pg';
import { createPgEvidenceValidationRepository } from '../repositories/evidenceValidation/evidenceValidationRepository.pg';
import { createPgMissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository.pg';
import { hashPassword } from '../security/authCrypto';
import { createAuthMiddlewares } from '../security/authMiddlewares';

const TEMP_SCHEMA_PATTERN = /^test_pg_35_[0-9]+$/;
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
  rawBuffer: Buffer;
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
      `Bloqueio de segurança: schema "${schemaName}" não corresponde ao padrão obrigatório ^test_pg_35_[0-9]+$.`
    );
  }
}

function makeValidPng(tag: string): Buffer {
  // Assinatura PNG válida + payload único para SHA-256 distinto
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const body = Buffer.from(`PNG-HOMOLOG-35D-${tag}-${crypto.randomUUID()}`, 'utf8');
  return Buffer.concat([header, body]);
}

function makeValidMp4(durationSeconds: number, extraPayloadBytes: number = 0): Buffer {
  // Box ftyp (20 bytes) + box moov contendo mvhd v0 com timescale=1000 e duration=durationSeconds*1000
  const ftyp = Buffer.alloc(20);
  ftyp.writeUInt32BE(20, 0);
  ftyp.write('ftyp', 4, 'ascii');
  ftyp.write('isom', 8, 'ascii');
  ftyp.writeUInt32BE(0x200, 12);
  ftyp.write('isom', 16, 'ascii');

  // mvhd box (version 0): 8 bytes header + 100 bytes data = 108 bytes
  const mvhd = Buffer.alloc(108);
  mvhd.writeUInt32BE(108, 0);
  mvhd.write('mvhd', 4, 'ascii');
  mvhd[8] = 0; // version 0
  mvhd.writeUInt32BE(1000, 8 + 12); // timescale = 1000
  mvhd.writeUInt32BE(durationSeconds * 1000, 8 + 16); // duration

  // moov box: 8 bytes header + mvhd
  const moovHeader = Buffer.alloc(8);
  moovHeader.writeUInt32BE(8 + mvhd.length, 0);
  moovHeader.write('moov', 4, 'ascii');

  if (extraPayloadBytes > 0) {
    const mdatHeader = Buffer.alloc(8);
    mdatHeader.writeUInt32BE(8 + extraPayloadBytes, 0);
    mdatHeader.write('mdat', 4, 'ascii');
    const pad = Buffer.alloc(extraPayloadBytes, 0x41);
    return Buffer.concat([ftyp, moovHeader, mvhd, mdatHeader, pad]);
  }
  return Buffer.concat([ftyp, moovHeader, mvhd]);
}

function buildMultipartFormData(params: {
  fields: Record<string, string>;
  files: Array<{ fieldName: string; fileName: string; mimeType: string; buffer: Buffer }>;
}): { contentType: string; body: Buffer } {
  const boundary = `----Homolog35DBoundary${Date.now()}`;
  const chunks: Buffer[] = [];

  for (const [key, value] of Object.entries(params.fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        'utf8'
      )
    );
  }

  for (const file of params.files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.fileName}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
        'utf8'
      )
    );
    chunks.push(file.buffer);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

async function httpRequest(
  port: number,
  method: string,
  urlPath: string,
  options?: {
    token?: string;
    body?: unknown;
    rawBuffer?: Buffer;
    headers?: Record<string, string>;
  }
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(options?.headers || {}) };
    if (options?.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    let payload: Buffer | undefined;
    if (options?.rawBuffer !== undefined) {
      payload = options.rawBuffer;
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/octet-stream';
      }
      headers['Content-Length'] = String(payload.length);
    } else if (options?.body !== undefined) {
      payload = Buffer.from(JSON.stringify(options.body), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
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
          const rawBuffer = Buffer.concat(chunks);
          const rawBody = rawBuffer.toString('utf8');
          let json: any = null;
          try {
            json = rawBody ? JSON.parse(rawBody) : null;
          } catch {
            json = null;
          }
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            rawBuffer,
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

function listFilesInDir(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort();
}

async function seedSchema(pool: ReturnType<typeof createPgPool>, schemaName: string) {
  const s = (tbl: string) => `"${schemaName}".${tbl}`;
  const nowIso = new Date().toISOString();

  const creds = {
    adminEmail: 'admin.35d@desafioglobal.test',
    adminPass: 'Admin35D#Pass',
    p1Email: 'part1.35d@desafioglobal.test',
    p1Pass: 'Part1#35D',
    p2Email: 'part2.35d@desafioglobal.test',
    p2Pass: 'Part2#35D',
    p3Email: 'part3.35d@desafioglobal.test',
    p3Pass: 'Part3#35D',
    p4Email: 'part4.35d@desafioglobal.test',
    p4Pass: 'Part4#35D',
  };

  await pool.query(
    `INSERT INTO ${s('event_settings')} (
      id, event_name, edition_year, dates, location, city, description,
      active_period, scoring_rules_json, tie_breaker_criteria_json,
      rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
    ) VALUES (
      1, 'Desafio Global 3.5D', 2026, '04/12/2026', 'Centro', 'São Paulo',
      'Homologação 3.5D', 'Dia 1', '["1000 pontos"]'::jsonb, '["Tempo"]'::jsonb,
      FALSE, 'N/A', 'N/A', 5
    )`
  );

  await pool.query(
    `INSERT INTO ${s('startups')} (
      id, name, short_name, tagline, description, category, solution_presentation,
      booth_number, logo_text, available_points, active
    ) VALUES (
      'st-1', 'Startup 35D', 'S35D', 'Tag', 'Desc', 'Tech', 'Sol', 'A01', 'S3', 500, TRUE
    )`
  );

  await pool.query(
    `INSERT INTO ${s('participants')} (
      id, name, nickname, email, phone, password_hash, role, avatar,
      points, ranking_position, completed_missions_count, registered_at, status
    ) VALUES
      ('adm-1', 'Admin 35D', 'Admin', $1, '11999990001', $2, 'ADMIN', 'AD', 0, 0, 0, $11, 'Ativo'),
      ('part-1', 'Participante 1', 'P1', $3, '11999990002', $4, 'PARTICIPANT', 'P1', 0, 1, 0, $11, 'Ativo'),
      ('part-2', 'Participante 2', 'P2', $5, '11999990003', $6, 'PARTICIPANT', 'P2', 0, 2, 0, $11, 'Ativo'),
      ('part-3', 'Participante 3', 'P3', $7, '11999990004', $8, 'PARTICIPANT', 'P3', 0, 3, 0, $11, 'Ativo'),
      ('part-4', 'Participante 4', 'P4', $9, '11999990005', $10, 'PARTICIPANT', 'P4', 0, 4, 0, $11, 'Ativo')`,
    [
      creds.adminEmail,
      hashPassword(creds.adminPass),
      creds.p1Email,
      hashPassword(creds.p1Pass),
      creds.p2Email,
      hashPassword(creds.p2Pass),
      creds.p3Email,
      hashPassword(creds.p3Pass),
      creds.p4Email,
      hashPassword(creds.p4Pass),
      nowIso,
    ]
  );

  // 4 missões oficiais somando 80/720/200 = 1000 pontos:
  // m-1: foto individual (seq 1)
  // m-2: lote 3 prints (seq 2, required_evidence_count = 3)
  // m-3: vídeo até 30s (seq 3, evidence_type = 'video', max_video_seconds = 30)
  // m-4: resposta em texto (seq 4, evidence_type = 'text')
  await pool.query(
    `INSERT INTO ${s('missions')} (
      id, title, description, startup_id, startup_name, category,
      points, unlock_points, completion_points, max_speed_bonus,
      sequence_order, relative_weight, timer_minutes, timer_enabled,
      estimated_time, status, period, completion_criteria, active,
      requires_evidence, evidence_type, required_evidence_count, max_video_seconds
    ) VALUES
      ('m-1', 'Missão 1 Foto', 'Envie 1 foto', 'st-1', 'Startup 35D', 'Inovação',
       180, 20, 180, 50, 1, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Foto', TRUE, TRUE, 'photo', 1, NULL),
      ('m-2', 'Missão 2 Lote 3 Prints', 'Envie 3 prints', 'st-1', 'Startup 35D', 'Inovação',
       180, 20, 180, 50, 2, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', '3 prints', TRUE, TRUE, 'print', 3, NULL),
      ('m-3', 'Missão 3 Vídeo', 'Envie 1 vídeo até 30s', 'st-1', 'Startup 35D', 'Inovação',
       180, 20, 180, 50, 3, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Vídeo', TRUE, TRUE, 'video', 1, 30),
      ('m-4', 'Missão 4 Texto', 'Envie resposta em texto', 'st-1', 'Startup 35D', 'Inovação',
       180, 20, 180, 50, 4, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Texto', TRUE, TRUE, 'text', 1, NULL)`
  );

  // Trigger controlado exclusivamente neste schema temporário para testar cenário 15/16/17 (falha de banco pós-disco)
  await pool.query(`
    CREATE OR REPLACE FUNCTION "${schemaName}".fn_probe_db_fail_35d()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.evidence_description = '__TRIGGER_DB_FAIL_35D__' THEN
        RAISE EXCEPTION 'SIMULATED_DB_FAILURE_AFTER_DISK_WRITE';
      END IF;
      RETURN NEW;
    END;
    $$;

    CREATE TRIGGER trg_probe_db_fail_35d
    BEFORE INSERT ON "${schemaName}".mission_completions
    FOR EACH ROW EXECUTE FUNCTION "${schemaName}".fn_probe_db_fail_35d();
  `);

  return creds;
}

async function main(): Promise<void> {
  const results: Array<{ num: number; name: string; status: 'PASS' | 'FAIL'; detail: string }> = [];
  const runCase = async (num: number, name: string, fn: () => Promise<string | void>) => {
    try {
      const detail = (await fn()) || 'OK';
      results.push({ num, name, status: 'PASS', detail });
      console.log(`  [PASS] #${String(num).padStart(2, '0')} - ${name} (${detail})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ num, name, status: 'FAIL', detail: msg });
      console.error(`  [FAIL] #${String(num).padStart(2, '0')} - ${name}: ${msg}`);
      throw err;
    }
  };

  const sslCfg = resolvePgSslConfig(process.env);
  assert.equal(sslCfg.rejectUnauthorized, true, 'TLS rejectUnauthorized deve ser true');

  const tempSchema = `test_pg_35_${Date.now()}`;
  assertSafeTempSchema(tempSchema);

  // Diretório temporário exclusivo para arquivos dos testes (limpo integralmente no finally)
  const tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desafio-global-35d-'));
  console.log(`[3.5D] Schema temporário: ${tempSchema}`);
  console.log(`[3.5D] Diretório temporário de evidências: ${tempStorageDir}`);

  const pool = createPgPool(process.env);
  let server: http.Server | null = null;
  let publicBefore: PublicInventory | null = null;

  try {
    const health = await checkPgHealth(pool);
    assert.equal(health.ok, true);
    const verRes = await pool.query<{ version: string }>('SELECT version()');
    console.log(
      `[3.5D] PostgreSQL conectado: ${verRes.rows[0]?.version?.split(',')[0]} (latency=${health.latencyMs}ms)`
    );

    publicBefore = await capturePublicInventory(pool);
    console.log(
      `[3.5D] Inventário public ANTES: tables=${publicBefore.tables.length}, routines=${publicBefore.routines.length}, triggers=${publicBefore.triggers.length}, indexes=${publicBefore.indexes.length}`
    );

    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'server', 'db', 'migrations', '001_initial_schema.sql'),
      'utf8'
    );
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

    const creds = await seedSchema(pool, tempSchema);

    // Express 4.21.2 isolado usando os repositórios PG + rotas reais de produção (ZERO SQLite)
    const pgAuthRepo = createPgAuthRepository(pool, { schemaName: tempSchema });
    const pgCatalogRepo = createPgCatalogAdminRepository(pool, { schemaName: tempSchema });
    const pgMissionRepo = createPgMissionEngineRepository(pool, { schemaName: tempSchema });
    const pgEvidenceRepo = createPgEvidenceValidationRepository(pool, { schemaName: tempSchema });
    const authMiddlewares = createAuthMiddlewares(() => pgAuthRepo);

    const app = express();
    app.use(express.json({ limit: '2mb' }));

    registerMigratedRoutes(app, {
      getAuthRepo: () => pgAuthRepo,
      getCatalogAdminRepo: () => pgCatalogRepo,
      getMissionEngineRepo: () => pgMissionRepo,
      getEvidenceValidationRepo: () => pgEvidenceRepo,
      authMiddlewares,
      evidenceStorageDir: tempStorageDir,
    });

    // Rota auxiliar isolada de homologação para estresse concorrente do teto de 1.000 pts
    app.post(
      '/api/__homolog35/credit',
      authMiddlewares.requireAdmin,
      asyncHandler(async (req, res) => {
        const { participantId, pointsDelta, eventKey } = req.body as {
          participantId: string;
          pointsDelta: number;
          eventKey: string;
        };
        const r = await pgMissionRepo.creditPoints({
          participantId,
          pointsDelta,
          eventKey,
          sourceType: 'Ajuste Administrativo',
          sourceTitle: 'Stress teto 1000pts 3.5D',
        });
        res.json(r);
      })
    );

    app.use('/api', apiNotFoundHandler);
    app.use(globalApiErrorHandler);

    server = await new Promise<http.Server>((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
      s.on('error', reject);
    });
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    const port = addr.port;
    console.log(`[3.5D] Express 4.21.2 isolado escutando em http://127.0.0.1:${port}\n`);

    // Login dos usuários via HTTP
    const login = async (email: string, password: string, admin = false): Promise<string> => {
      const r = await httpRequest(port, 'POST', admin ? '/api/auth/admin/login' : '/api/auth/login', {
        body: { email, password },
      });
      assert.equal(r.status, 200, `Falha login ${email}: status=${r.status}`);
      return r.json.token;
    };

    const adminToken = await login(creds.adminEmail, creds.adminPass, true);
    const p1Token = await login(creds.p1Email, creds.p1Pass);
    const p2Token = await login(creds.p2Email, creds.p2Pass);
    const p3Token = await login(creds.p3Email, creds.p3Pass);
    const p4Token = await login(creds.p4Email, creds.p4Pass);

    // ========================================================================
    // 1. UPLOAD INDIVIDUAL VÁLIDO
    // ========================================================================
    const p1PhotoBuf = makeValidPng('p1-m1');
    let p1M1CompletionId = '';

    await runCase(1, 'Upload individual válido (POST /api/evidences/upload)', async () => {
      const rStart = await httpRequest(port, 'POST', '/api/missions/m-1/start', { token: p1Token });
      assert.equal(rStart.status, 200);

      const res = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p1Token,
        rawBuffer: p1PhotoBuf,
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-1',
          'x-file-name': encodeURIComponent('foto-missao1.png'),
          'x-file-mime': 'image/png',
          'x-evidence-description': encodeURIComponent('Foto individual válida 3.5D'),
        },
      });
      assert.equal(res.status, 201);
      assert.equal(res.json?.ok, true);
      assert.equal(res.json?.validation?.status, 'Pendente');
      assert.equal(res.json?.validation?.hasFile, true);
      assert.ok(Number(res.json?.validation?.pointsAwarded) >= 200);
      p1M1CompletionId = res.json.validation.id;

      const rMe = await httpRequest(port, 'GET', '/api/evidences/me', { token: p1Token });
      assert.equal(rMe.status, 200);
      assert.equal(rMe.json.some((v: any) => v.id === p1M1CompletionId), true);
      assert.equal(listFilesInDir(tempStorageDir).length, 1);
      return `id=${p1M1CompletionId}, points=${res.json.validation.pointsAwarded}, files=1`;
    });

    // ========================================================================
    // 2. UPLOAD EM LOTE VÁLIDO
    // ========================================================================
    let p1M2CompletionId = '';
    let p1M2FirstFileId = '';
    const batchPng1 = makeValidPng('batch-1');
    const batchPng2 = makeValidPng('batch-2');
    const batchPng3 = makeValidPng('batch-3');

    await runCase(2, 'Upload em lote válido (POST /api/evidences/upload-batch com 3 imagens)', async () => {
      const rStart = await httpRequest(port, 'POST', '/api/missions/m-2/start', { token: p1Token });
      assert.equal(rStart.status, 200);

      const mp = buildMultipartFormData({
        fields: { missionId: 'm-2', description: 'Lote com 3 prints 3.5D' },
        files: [
          { fieldName: 'files', fileName: 'print1.png', mimeType: 'image/png', buffer: batchPng1 },
          { fieldName: 'files', fileName: 'print2.png', mimeType: 'image/png', buffer: batchPng2 },
          { fieldName: 'files', fileName: 'print3.png', mimeType: 'image/png', buffer: batchPng3 },
        ],
      });

      const res = await httpRequest(port, 'POST', '/api/evidences/upload-batch', {
        token: p1Token,
        rawBuffer: mp.body,
        headers: { 'Content-Type': mp.contentType },
      });
      assert.equal(res.status, 201);
      assert.equal(res.json?.ok, true);
      assert.equal(res.json?.validation?.evidenceFiles?.length, 3);
      p1M2CompletionId = res.json.validation.id;
      p1M2FirstFileId = res.json.validation.evidenceFiles[0].id;
      assert.equal(listFilesInDir(tempStorageDir).length, 4); // 1 + 3
      return `id=${p1M2CompletionId}, files=3, totalDiskFiles=4`;
    });

    // ========================================================================
    // 3. REJEIÇÃO DE ARQUIVO INVÁLIDO
    // ========================================================================
    await runCase(3, 'Rejeição de arquivo inválido (extensão proibida e magic bytes falsos)', async () => {
      const filesBefore = listFilesInDir(tempStorageDir).length;

      const rExe = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p2Token,
        rawBuffer: Buffer.from('MZ-fake-executable'),
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-1',
          'x-file-name': 'malware.exe',
          'x-file-mime': 'application/octet-stream',
        },
      });
      assert.equal(rExe.status, 400);
      assert.equal(rExe.json?.code, 'UNSUPPORTED_EXTENSION');

      const rFakePng = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p2Token,
        rawBuffer: Buffer.from('NOT-A-REAL-PNG-FILE'),
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-1',
          'x-file-name': 'disfarcado.png',
          'x-file-mime': 'image/png',
        },
      });
      assert.equal(rFakePng.status, 400);
      assert.equal(rFakePng.json?.code, 'INVALID_FILE_SIGNATURE');
      assert.equal(listFilesInDir(tempStorageDir).length, filesBefore);
      return 'exe=400 UNSUPPORTED_EXTENSION, fakePng=400 INVALID_FILE_SIGNATURE, 0 órfãos';
    });

    // ========================================================================
    // 4. LIMITE DE TAMANHO DE VÍDEO (25 MB) + VÍDEO VÁLIDO
    // ========================================================================
    let p1M3CompletionId = '';
    await runCase(4, 'Limite de tamanho de vídeo (25 MB -> 413) e vídeo MP4 válido (201)', async () => {
      const filesBefore = listFilesInDir(tempStorageDir).length;
      const rStart = await httpRequest(port, 'POST', '/api/missions/m-3/start', { token: p1Token });
      assert.equal(rStart.status, 200);

      // Vídeo de 25.5 MB (> 25 MB limite de vídeo, dentro dos 26 MB do middleware raw -> testando validação 25 MB!)
      const oversizeVideo = makeValidMp4(10, 25 * 1024 * 1024 + 256 * 1024);
      const rOver = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p1Token,
        rawBuffer: oversizeVideo,
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-3',
          'x-file-name': 'grande.mp4',
          'x-file-mime': 'video/mp4',
        },
      });
      assert.equal(rOver.status, 413);
      assert.equal(rOver.json?.code, 'FILE_TOO_LARGE');
      assert.equal(listFilesInDir(tempStorageDir).length, filesBefore);

      // Vídeo válido de 12s (<= 30s e <= 25 MB) -> 201
      const validVideo = makeValidMp4(12, 1024);
      const rValid = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p1Token,
        rawBuffer: validVideo,
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-3',
          'x-file-name': 'pitch-valido.mp4',
          'x-file-mime': 'video/mp4',
        },
      });
      assert.equal(rValid.status, 201);
      assert.equal(rValid.json?.validation?.evidenceDurationSeconds, 12);
      p1M3CompletionId = rValid.json.validation.id;
      return `>25MB=413 FILE_TOO_LARGE, valid12s=201 (id=${p1M3CompletionId})`;
    });

    // ========================================================================
    // 5. DETECÇÃO DE DUPLICIDADE POR SHA-256
    // ========================================================================
    await runCase(5, 'Detecção de duplicidade por SHA-256 (HTTP 409 DUPLICATE_EVIDENCE_FILE)', async () => {
      const filesBefore = listFilesInDir(tempStorageDir).length;
      const rDup = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p2Token,
        rawBuffer: p1PhotoBuf, // mesmo binário (mesmo SHA-256) usado por part-1
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-1',
          'x-file-name': 'copia-p1.png',
          'x-file-mime': 'image/png',
        },
      });
      assert.equal(rDup.status, 409);
      assert.equal(rDup.json?.code, 'DUPLICATE_EVIDENCE_FILE');
      assert.equal(listFilesInDir(tempStorageDir).length, filesBefore, 'Arquivo duplicado rejeitado não pode sobrar no disco');
      return 'HTTP 409 DUPLICATE_EVIDENCE_FILE, 0 órfãos';
    });

    // ========================================================================
    // 6. AUTORIZAÇÃO DE DOWNLOAD PELO PARTICIPANTE PROPRIETÁRIO
    // ========================================================================
    await runCase(6, 'Autorização de download pelo participante proprietário (individual e lote)', async () => {
      const rSingle = await httpRequest(port, 'GET', `/api/evidences/${p1M1CompletionId}/file`, {
        token: p1Token,
      });
      assert.equal(rSingle.status, 200);
      assert.equal(rSingle.headers['cache-control'], 'private, no-store');
      assert.equal(rSingle.headers['x-content-type-options'], 'nosniff');
      assert.equal(Buffer.compare(rSingle.rawBuffer, p1PhotoBuf), 0);

      const rBatch = await httpRequest(
        port,
        'GET',
        `/api/evidences/${p1M2CompletionId}/files/${p1M2FirstFileId}`,
        { token: p1Token }
      );
      assert.equal(rBatch.status, 200);
      assert.equal(Buffer.compare(rBatch.rawBuffer, batchPng1), 0);
      return 'individual=200 + batchFile=200, bytes idênticos';
    });

    // ========================================================================
    // 7. BLOQUEIO DE DOWNLOAD POR OUTRO PARTICIPANTE (E SEM TOKEN)
    // ========================================================================
    await runCase(7, 'Bloqueio de download por outro participante (403) e não autenticado (401)', async () => {
      const rOther1 = await httpRequest(port, 'GET', `/api/evidences/${p1M1CompletionId}/file`, {
        token: p2Token,
      });
      const rOther2 = await httpRequest(
        port,
        'GET',
        `/api/evidences/${p1M2CompletionId}/files/${p1M2FirstFileId}`,
        { token: p2Token }
      );
      const rUnauth = await httpRequest(port, 'GET', `/api/evidences/${p1M1CompletionId}/file`);

      assert.equal(rOther1.status, 403);
      assert.equal(rOther1.json?.code, 'FORBIDDEN_EVIDENCE_ACCESS');
      assert.equal(rOther2.status, 403);
      assert.equal(rOther2.json?.code, 'FORBIDDEN_EVIDENCE_ACCESS');
      assert.equal(rUnauth.status, 401);
      return 'outro participante=403, sem token=401';
    });

    // ========================================================================
    // 8. ACESSO ADMINISTRATIVO AUTORIZADO
    // ========================================================================
    await runCase(8, 'Acesso administrativo autorizado a arquivos e listagem de validações', async () => {
      const rFile = await httpRequest(port, 'GET', `/api/evidences/${p1M1CompletionId}/file`, {
        token: adminToken,
      });
      assert.equal(rFile.status, 200);
      assert.equal(Buffer.compare(rFile.rawBuffer, p1PhotoBuf), 0);

      const rList = await httpRequest(port, 'GET', '/api/validations', { token: adminToken });
      assert.equal(rList.status, 200);
      assert.equal(Array.isArray(rList.json), true);
      assert.ok(rList.json.length >= 3);
      return `download=200, validations=${rList.json.length}`;
    });

    // ========================================================================
    // 9. APROVAÇÃO DE EVIDÊNCIA
    // ========================================================================
    await runCase(9, 'Aprovação administrativa de evidência sem duplicar pontos', async () => {
      const ptsBeforeRes = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-1'`
      );
      const ptsBefore = Number(ptsBeforeRes.rows[0].points);

      const rApprove = await httpRequest(port, 'PATCH', `/api/validations/${p1M1CompletionId}/review`, {
        token: adminToken,
        body: { decision: 'Aprovada' },
      });
      assert.equal(rApprove.status, 200);
      const updated = rApprove.json.find((v: any) => v.id === p1M1CompletionId);
      assert.equal(updated?.status, 'Aprovada');
      assert.equal(updated?.reviewedBy, creds.adminEmail);
      assert.ok(updated?.reviewedAt);

      const ptsAfterRes = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-1'`
      );
      assert.equal(Number(ptsAfterRes.rows[0].points), ptsBefore, 'Aprovação não deve alterar pontos');

      // Reaprovação -> 409
      const rDup = await httpRequest(port, 'PATCH', `/api/validations/${p1M1CompletionId}/review`, {
        token: adminToken,
        body: { decision: 'Aprovada' },
      });
      assert.equal(rDup.status, 409);
      assert.equal(rDup.json?.code, 'VALIDATION_ALREADY_APPROVED');
      return `Aprovada=200, pontos preservados (${ptsBefore}), reaprovação=409`;
    });

    // ========================================================================
    // 10. REJEIÇÃO DE EVIDÊNCIA
    // ========================================================================
    let p1PointsBeforeReject = 0;
    let p1M3PointsAwarded = 0;
    await runCase(10, 'Rejeição administrativa exige justificativa (400) e rejeita com motivo (200)', async () => {
      const rNoReason = await httpRequest(port, 'PATCH', `/api/validations/${p1M3CompletionId}/review`, {
        token: adminToken,
        body: { decision: 'Rejeitada', rejectionReason: '' },
      });
      assert.equal(rNoReason.status, 400);
      assert.equal(rNoReason.json?.code, 'REJECTION_REASON_REQUIRED');

      const p1Row = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-1'`
      );
      p1PointsBeforeReject = Number(p1Row.rows[0].points);

      const m3Row = await pool.query<{ points_awarded: number }>(
        `SELECT points_awarded FROM "${tempSchema}".mission_completions WHERE id = $1`,
        [p1M3CompletionId]
      );
      p1M3PointsAwarded = Number(m3Row.rows[0].points_awarded);

      const rReject = await httpRequest(port, 'PATCH', `/api/validations/${p1M3CompletionId}/review`, {
        token: adminToken,
        body: { decision: 'Rejeitada', rejectionReason: 'Vídeo fora do enquadramento exigido' },
      });
      assert.equal(rReject.status, 200);
      const item = rReject.json.find((v: any) => v.id === p1M3CompletionId);
      assert.equal(item?.status, 'Rejeitada');
      assert.equal(item?.rejectionReason, 'Vídeo fora do enquadramento exigido');
      assert.equal(Number(item?.reversedPoints), p1M3PointsAwarded);
      return `sem motivo=400, rejeitada=200, reversedPoints=${item.reversedPoints}`;
    });

    // ========================================================================
    // 11. HISTÓRICO DE REVISÃO
    // ========================================================================
    await runCase(11, 'Histórico de revisão completo e consistente (GET /api/validations)', async () => {
      const rList = await httpRequest(port, 'GET', '/api/validations', { token: adminToken });
      assert.equal(rList.status, 200);
      const m1 = rList.json.find((v: any) => v.id === p1M1CompletionId);
      const m2 = rList.json.find((v: any) => v.id === p1M2CompletionId);
      const m3 = rList.json.find((v: any) => v.id === p1M3CompletionId);

      assert.equal(m1?.status, 'Aprovada');
      assert.equal(m1?.reviewedBy, creds.adminEmail);
      assert.equal(m2?.status, 'Pendente');
      assert.equal(m2?.evidenceFiles?.length, 3);
      assert.equal(m3?.status, 'Rejeitada');
      assert.equal(m3?.rejectionReason, 'Vídeo fora do enquadramento exigido');
      assert.ok(m3?.reversedAt);
      return 'Aprovada + Pendente(3 arquivos) + Rejeitada com auditoria completa';
    });

    // ========================================================================
    // 12. ESTORNO CORRETO E IDEMPOTENTE
    // ========================================================================
    await runCase(12, 'Estorno contabilmente exato e idempotente (segunda rejeição = 409)', async () => {
      const p1Row = await pool.query<{ points: number; completed_missions_count: number }>(
        `SELECT points, completed_missions_count FROM "${tempSchema}".participants WHERE id = 'part-1'`
      );
      const expectedAfter = p1PointsBeforeReject - p1M3PointsAwarded;
      assert.equal(Number(p1Row.rows[0].points), expectedAfter);
      assert.equal(Number(p1Row.rows[0].completed_missions_count), 2); // 3 concluídas - 1 estornada

      const sumTx = await pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points_delta), 0) AS total FROM "${tempSchema}".points_transactions WHERE participant_id = 'part-1'`
      );
      assert.equal(Number(sumTx.rows[0].total), expectedAfter);

      // Segunda tentativa de rejeição -> 409 VALIDATION_ALREADY_REJECTED, zero estorno duplicado
      const rDupReject = await httpRequest(
        port,
        'PATCH',
        `/api/validations/${p1M3CompletionId}/review`,
        {
          token: adminToken,
          body: { decision: 'Rejeitada', rejectionReason: 'Tentativa duplicada' },
        }
      );
      assert.equal(rDupReject.status, 409);
      assert.equal(rDupReject.json?.code, 'VALIDATION_ALREADY_REJECTED');

      const sumTxAfter = await pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points_delta), 0) AS total FROM "${tempSchema}".points_transactions WHERE participant_id = 'part-1'`
      );
      assert.equal(Number(sumTxAfter.rows[0].total), expectedAfter);
      return `points=${expectedAfter}, txSum=${expectedAfter}, dupReject=409`;
    });

    // ========================================================================
    // 13. CONCORRÊNCIA ENTRE UPLOADS DUPLICADOS
    // ========================================================================
    let p2M1CompletionId = '';
    await runCase(13, 'Concorrência HTTP entre uploads duplicados simultâneos (1×201 + 1×409, 0 órfãos)', async () => {
      const filesBefore = listFilesInDir(tempStorageDir).length;
      const sharedPng = makeValidPng('concurrent-dup-p2-p3');

      const [r1, r2] = await Promise.all([
        httpRequest(port, 'POST', '/api/evidences/upload', {
          token: p2Token,
          rawBuffer: sharedPng,
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-mission-id': 'm-1',
            'x-file-name': 'dup1.png',
            'x-file-mime': 'image/png',
          },
        }),
        httpRequest(port, 'POST', '/api/evidences/upload', {
          token: p3Token,
          rawBuffer: sharedPng,
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-mission-id': 'm-1',
            'x-file-name': 'dup2.png',
            'x-file-mime': 'image/png',
          },
        }),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [201, 409], `Esperado [201, 409], recebido ${JSON.stringify(statuses)}`);
      const winner = r1.status === 201 ? r1 : r2;
      p2M1CompletionId = winner.json.validation.id;

      // Exatamente +1 arquivo novo no disco (o perdedor limpou seu arquivo temporário)
      assert.equal(listFilesInDir(tempStorageDir).length, filesBefore + 1);
      return `statuses=[201,409], diskDelta=+1, winner=${p2M1CompletionId}`;
    });

    // ========================================================================
    // 14. CONCORRÊNCIA ENTRE REVISÃO E ESTORNO
    // ========================================================================
    await runCase(14, 'Concorrência HTTP entre aprovação e rejeição/estorno simultâneos', async () => {
      // Testa 2 rejeições simultâneas em p1M2CompletionId -> exatamente [200, 409] e 1 estorno efetivo
      const [rRej1, rRej2] = await Promise.all([
        httpRequest(port, 'PATCH', `/api/validations/${p1M2CompletionId}/review`, {
          token: adminToken,
          body: { decision: 'Rejeitada', rejectionReason: 'Concorrência estorno A' },
        }),
        httpRequest(port, 'PATCH', `/api/validations/${p1M2CompletionId}/review`, {
          token: adminToken,
          body: { decision: 'Rejeitada', rejectionReason: 'Concorrência estorno B' },
        }),
      ]);
      assert.deepEqual([rRej1.status, rRej2.status].sort((a, b) => a - b), [200, 409]);

      // Testa aprovação × rejeição simultâneas em p2M1CompletionId -> zero 500, zero deadlock, saldo consistente
      const [rAppr, rRej] = await Promise.all([
        httpRequest(port, 'PATCH', `/api/validations/${p2M1CompletionId}/review`, {
          token: adminToken,
          body: { decision: 'Aprovada' },
        }),
        httpRequest(port, 'PATCH', `/api/validations/${p2M1CompletionId}/review`, {
          token: adminToken,
          body: { decision: 'Rejeitada', rejectionReason: 'Concorrência aprovação x estorno' },
        }),
      ]);
      assert.ok([200, 409].includes(rAppr.status));
      assert.equal(rRej.status, 200); // rejeição sempre prevalece uma única vez (sobre Pendente ou Aprovada)

      const revCount = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM "${tempSchema}".points_transactions WHERE source_completion_id = $1 AND points_delta < 0`,
        [p2M1CompletionId]
      );
      assert.ok(Number(revCount.rows[0].cnt) >= 1);
      return `rej×rej=[200,409], appr×rej=[${rAppr.status},${rRej.status}], zero deadlocks`;
    });

    // ========================================================================
    // 15, 16, 17. FALHA NO BANCO APÓS DISCO + LIMPEZA DE ÓRFÃOS + PRESERVAÇÃO DE VÁLIDOS
    // ========================================================================
    const filesBeforeDbFailure = listFilesInDir(tempStorageDir);

    await runCase(15, 'Falha no banco após armazenamento do arquivo (rollback integral + HTTP 500 JSON limpo)', async () => {
      const probePng = makeValidPng('db-fail-probe');
      const res = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p4Token,
        rawBuffer: probePng,
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-1',
          'x-file-name': 'falha-db.png',
          'x-file-mime': 'image/png',
          'x-evidence-description': encodeURIComponent('__TRIGGER_DB_FAIL_35D__'),
        },
      });
      assert.equal(res.status, 500);
      assert.equal(res.json?.code, 'INTERNAL_SERVER_ERROR');
      assert.equal(res.rawBody.includes('SIMULATED_DB_FAILURE'), false, 'Não pode vazar erro interno SQL');

      const dbCheck = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM "${tempSchema}".mission_completions WHERE participant_id = 'part-4'`
      );
      assert.equal(Number(dbCheck.rows[0].cnt), 0);
      const ptsCheck = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-4'`
      );
      assert.equal(Number(ptsCheck.rows[0].points), 0);
      return 'HTTP 500 JSON limpo, 0 registros e 0 pontos persistidos';
    });

    await runCase(16, 'Limpeza completa de arquivos órfãos após rollback de banco', async () => {
      const filesAfterDbFailure = listFilesInDir(tempStorageDir);
      assert.deepEqual(
        filesAfterDbFailure,
        filesBeforeDbFailure,
        'Nenhum arquivo órfão pode permanecer no disco após rollback do banco'
      );
      return `arquivos no disco inalterados (${filesAfterDbFailure.length})`;
    });

    await runCase(17, 'Preservação integral de arquivos válidos após falha de outra operação', async () => {
      const r1 = await httpRequest(port, 'GET', `/api/evidences/${p1M1CompletionId}/file`, {
        token: p1Token,
      });
      const r2 = await httpRequest(
        port,
        'GET',
        `/api/evidences/${p1M2CompletionId}/files/${p1M2FirstFileId}`,
        { token: p1Token }
      );
      assert.equal(r1.status, 200);
      assert.equal(Buffer.compare(r1.rawBuffer, p1PhotoBuf), 0);
      assert.equal(r2.status, 200);
      assert.equal(Buffer.compare(r2.rawBuffer, batchPng1), 0);
      return 'arquivos válidos anteriores 100% íntegros e acessíveis';
    });

    // ========================================================================
    // 18. LIMITE DE 1.000 PONTOS SOB CONCORRÊNCIA
    // ========================================================================
    await runCase(18, 'Limite máximo de 1.000 pontos preservado sob concorrência HTTP', async () => {
      // part-4 conclui m-1 com foto válida + recebe 6 créditos concorrentes de 200 pts
      const p4Png = makeValidPng('p4-m1-cap');
      const rUpload = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: p4Token,
        rawBuffer: p4Png,
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-1',
          'x-file-name': 'p4-m1.png',
          'x-file-mime': 'image/png',
        },
      });
      assert.equal(rUpload.status, 201);

      const creditCalls = Array.from({ length: 6 }, (_, i) =>
        httpRequest(port, 'POST', '/api/__homolog35/credit', {
          token: adminToken,
          body: {
            participantId: 'part-4',
            pointsDelta: 200,
            eventKey: `cap-35d-${i}`,
          },
        })
      );
      const responses = await Promise.all(creditCalls);
      for (const r of responses) assert.equal(r.status, 200);

      const p4Row = await pool.query<{ points: number }>(
        `SELECT points FROM "${tempSchema}".participants WHERE id = 'part-4'`
      );
      const p4Sum = await pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points_delta), 0) AS total FROM "${tempSchema}".points_transactions WHERE participant_id = 'part-4'`
      );
      assert.equal(Number(p4Row.rows[0].points), 1000);
      assert.equal(Number(p4Sum.rows[0].total), 1000);
      return 'participants.points=1000, txSum=1000 sob concorrência';
    });

    // ========================================================================
    // 19. AUSÊNCIA DE CRÉDITOS DUPLICADOS E EQUILÍBRIO CONTÁBIL GLOBAL
    // ========================================================================
    await runCase(19, 'Ausência de créditos duplicados e equilíbrio contábil para todos os participantes', async () => {
      const dupKeys = await pool.query<{ event_key: string; cnt: string }>(
        `SELECT event_key, COUNT(*) AS cnt
         FROM "${tempSchema}".points_transactions
         WHERE event_key IS NOT NULL
         GROUP BY event_key
         HAVING COUNT(*) > 1`
      );
      assert.equal(dupKeys.rows.length, 0, 'Não pode haver event_key duplicado');

      const ledgerCheck = await pool.query<{ id: string; points: number; tx_sum: string }>(
        `SELECT p.id, p.points, COALESCE(SUM(t.points_delta), 0) AS tx_sum
         FROM "${tempSchema}".participants p
         LEFT JOIN "${tempSchema}".points_transactions t ON t.participant_id = p.id
         WHERE p.role = 'PARTICIPANT'
         GROUP BY p.id, p.points`
      );
      for (const row of ledgerCheck.rows) {
        assert.equal(
          Number(row.points),
          Number(row.tx_sum),
          `Divergência contábil em ${row.id}: points=${row.points}, tx_sum=${row.tx_sum}`
        );
        assert.ok(Number(row.points) >= 0 && Number(row.points) <= 1000);
      }
      return `${ledgerCheck.rows.length} participantes com saldo === SUM(points_delta) e 0 duplicatas`;
    });

    // ========================================================================
    // 20. INTEGRIDADE DOS RELACIONAMENTOS, SUBMISSÃO EM TEXTO E HISTÓRICO
    // ========================================================================
    await runCase(20, 'Integridade dos relacionamentos, histórico e POST /api/validations (texto)', async () => {
      // Testa validação em texto em m-4 para part-1 (já concluiu m-1, m-2, m-3 na trilha)
      const rShort = await httpRequest(port, 'POST', '/api/validations', {
        token: p1Token,
        body: { missionId: 'm-4', evidenceDescription: 'abc' },
      });
      assert.equal(rShort.status, 400);
      assert.equal(rShort.json?.code, 'TEXT_EVIDENCE_REQUIRED');

      const rText = await httpRequest(port, 'POST', '/api/validations', {
        token: p1Token,
        body: {
          missionId: 'm-4',
          evidenceDescription: 'Resposta em texto válida da homologação 3.5D.',
        },
      });
      assert.equal(rText.status, 201);
      assert.equal(rText.json?.status, 'Pendente');

      // Verifica integridade referencial de mission_completion_files -> mission_completions
      const orphanFiles = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt
         FROM "${tempSchema}".mission_completion_files mcf
         LEFT JOIN "${tempSchema}".mission_completions mc ON mc.id = mcf.completion_id
         WHERE mc.id IS NULL`
      );
      assert.equal(Number(orphanFiles.rows[0].cnt), 0);

      // Verifica integridade de source_completion_id -> mission_completions
      const orphanTx = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt
         FROM "${tempSchema}".points_transactions pt
         LEFT JOIN "${tempSchema}".mission_completions mc ON mc.id = pt.source_completion_id
         WHERE pt.source_completion_id IS NOT NULL AND mc.id IS NULL`
      );
      assert.equal(Number(orphanTx.rows[0].cnt), 0);
      return 'POST /api/validations=201, 0 órfãos relacionais no PG';
    });

    const publicAfter = await capturePublicInventory(pool);
    assert.deepEqual(publicAfter, publicBefore, 'Schema public não pode sofrer nenhuma alteração!');
    console.log(
      `\n[3.5D] Inventário public DEPOIS: idêntico (tables=${publicAfter.tables.length}, routines=${publicAfter.routines.length}, triggers=${publicAfter.triggers.length}, indexes=${publicAfter.indexes.length})`
    );
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }

    // Limpeza obrigatória do diretório temporário de evidências
    if (fs.existsSync(tempStorageDir)) {
      fs.rmSync(tempStorageDir, { recursive: true, force: true });
    }
    assert.equal(
      fs.existsSync(tempStorageDir),
      false,
      `Diretório temporário ${tempStorageDir} não foi removido!`
    );
    console.log(`[3.5D] Diretório temporário de evidências removido: ${tempStorageDir}`);

    // Limpeza obrigatória e verificação do schema temporário
    try {
      assertSafeTempSchema(tempSchema);
      await pool.query(`DROP SCHEMA IF EXISTS "${tempSchema}" CASCADE`);
      const checkSchema = await pool.query<{ schema_name: string }>(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
        [tempSchema]
      );
      assert.equal(checkSchema.rows.length, 0, `Schema temporário ${tempSchema} ainda existe!`);
      console.log(
        `[3.5D] Schema temporário "${tempSchema}" removido com sucesso (0 linhas em information_schema.schemata).`
      );
    } finally {
      await pool.end();
    }
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n[3.5D] HOMOLOGAÇÃO INTEGRADA ETAPA 3.5 CONCLUÍDA: ${passed}/${results.length} PASS.`);
}

main().catch((err) => {
  console.error('[3.5D] FALHA NA HOMOLOGAÇÃO:', err);
  process.exit(1);
});
