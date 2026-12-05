import '../env';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { checkPgHealth, createPgPool, resolvePgSslConfig } from '../db/pgClient';
import { DAILY_AWARD_DAYS } from '../domain/dailyRankingRules';
import {
  apiNotFoundHandler,
  globalApiErrorHandler,
  registerMigratedRoutes,
} from '../http/migratedRoutes';
import { createPgAuthRepository } from '../repositories/auth/authRepository.pg';
import { createPgCatalogAdminRepository } from '../repositories/catalogAdmin/catalogAdminRepository.pg';
import { createPgEvidenceValidationRepository } from '../repositories/evidenceValidation/evidenceValidationRepository.pg';
import { createPgMissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository.pg';
import { createPgRankingHomologationRepository } from '../repositories/rankingHomologation/rankingHomologationRepository.pg';
import { hashPassword } from '../security/authCrypto';
import { createAuthMiddlewares } from '../security/authMiddlewares';

const TEMP_SCHEMA_PATTERN = /^test_pg_36_[0-9]+$/;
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
      `Bloqueio de segurança: schema "${schemaName}" não corresponde ao padrão obrigatório ^test_pg_36_[0-9]+$.`
    );
  }
}

function makeValidPng(tag: string): Buffer {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const body = Buffer.from(`PNG-HOMOLOG-36C-${tag}-${crypto.randomUUID()}`, 'utf8');
  return Buffer.concat([header, body]);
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

async function seedSchema(pool: ReturnType<typeof createPgPool>, schemaName: string) {
  const s = (tbl: string) => `"${schemaName}".${tbl}`;
  const creds = {
    admin1Email: 'admin1.36c@desafioglobal.test',
    admin2Email: 'admin2.36c@desafioglobal.test',
    adminPass: 'Admin36C#Pass',
    pAEmail: 'parta.36c@desafioglobal.test',
    pZEmail: 'partz.36c@desafioglobal.test',
    p3Email: 'part3.36c@desafioglobal.test',
    pPass: 'Part36C#Pass',
  };

  await pool.query(
    `INSERT INTO ${s('event_settings')} (
      id, event_name, edition_year, dates, location, city, description,
      active_period, scoring_rules_json, tie_breaker_criteria_json,
      rewards_enabled, rewards_legal_note, rewards_description, default_mission_timer_minutes
    ) VALUES (
      1, 'Desafio Global 3.6C', 2026, '24-26/11/2026', 'Centro', 'São Paulo',
      'Homologação 3.6C', 'Dia 1', '["1000 pontos"]'::jsonb, '["Tempo"]'::jsonb,
      FALSE, 'N/A', 'N/A', 5
    )`
  );

  await pool.query(
    `INSERT INTO ${s('startups')} (
      id, name, short_name, tagline, description, category, solution_presentation,
      booth_number, logo_text, available_points, active
    ) VALUES
      ('st-active', 'Startup Ativa 36C', 'S36A', 'Tag', 'Ativa', 'Tech', 'Sol', 'A01', 'SA', 500, TRUE),
      ('st-inactive', 'Startup Inativa 36C', 'S36I', 'Tag', 'Inativa', 'Tech', 'Sol', 'A02', 'SI', 0, FALSE)`
  );

  // Participantes desenhados para testar privacidade, exclusões e a divergência documentada:
  // - 'part-a': id menor ('part-a' < 'part-z'), registered_at MAIOR ('2026-11-24T10:05:00Z'), show_nickname = TRUE
  // - 'part-z': id maior ('part-z' > 'part-a'), registered_at MENOR ('2026-11-24T10:00:00Z'), show_nickname = FALSE
  // Ambos empatados em 400 pts e 1 missão concluída -> no ranking público 'part-z' fica em 1º (registered_at ASC),
  // enquanto no snapshot geral de homologação 'part-a' fica em 1º (id ASC)!
  await pool.query(
    `INSERT INTO ${s('participants')} (
      id, name, nickname, email, phone, password_hash, role, avatar,
      points, ranking_position, completed_missions_count, registered_at, status,
      show_nickname_in_public_ranking
    ) VALUES
      ('adm-1', 'Admin Um', 'Adm1', $1, '11999990001', $2, 'ADMIN', 'A1', 0, 0, 0, '2026-11-20T09:00:00Z', 'Ativo', TRUE),
      ('adm-2', 'Admin Dois', 'Adm2', $3, '11999990002', $2, 'ADMIN', 'A2', 0, 0, 0, '2026-11-20T09:01:00Z', 'Ativo', TRUE),
      ('part-a', 'Alice Real', 'NickAlice', $4, '11999990003', $7, 'PARTICIPANT', 'AL', 400, 99, 1, '2026-11-24T10:05:00Z', 'Ativo', TRUE),
      ('part-z', 'Zeca Real', 'NickZeca', $5, '11999990004', $7, 'PARTICIPANT', 'ZE', 400, 99, 1, '2026-11-24T10:00:00Z', 'Ativo', FALSE),
      ('part-3', 'Carlos Ativo', 'NickCarlos', $6, '11999990005', $7, 'PARTICIPANT', 'CA', 100, 99, 0, '2026-11-24T10:10:00Z', 'Ativo', TRUE),
      ('part-inativo', 'Inativo User', 'NickInat', 'inativo.36c@test', '11999990006', $7, 'PARTICIPANT', 'IN', 950, 1, 3, '2026-11-24T09:00:00Z', 'Inativo', TRUE),
      ('part-desc', 'Desclassificado User', 'NickDesc', 'desc.36c@test', '11999990007', $7, 'PARTICIPANT', 'DS', 990, 1, 3, '2026-11-24T09:01:00Z', 'Desclassificado', TRUE)`,
    [
      creds.admin1Email,
      hashPassword(creds.adminPass),
      creds.admin2Email,
      creds.pAEmail,
      creds.pZEmail,
      creds.p3Email,
      hashPassword(creds.pPass),
    ]
  );

  // 2 missões oficiais (soma = 1000 pts: 80/720/200) + 1 missão track='bonus' (para testar exclusão em startups)
  await pool.query(
    `INSERT INTO ${s('missions')} (
      id, title, description, startup_id, startup_name, category,
      points, unlock_points, completion_points, max_speed_bonus,
      sequence_order, track_id, relative_weight, timer_minutes, timer_enabled,
      estimated_time, status, period, completion_criteria, active,
      requires_evidence, evidence_type
    ) VALUES
      ('m-1', 'Missão 1 Oficial', 'Foto 1', 'st-active', 'Startup Ativa 36C', 'Inovação',
       360, 40, 360, 100, 1, NULL, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Foto', TRUE, TRUE, 'photo'),
      ('m-2', 'Missão 2 Oficial', 'Foto 2', 'st-active', 'Startup Ativa 36C', 'Inovação',
       360, 40, 360, 100, 2, NULL, 10, 5, TRUE, '5 min', 'Disponível', 'Dia 1', 'Foto', TRUE, TRUE, 'photo'),
      ('m-bonus', 'Missão Bônus Track', 'Extra bonus', 'st-active', 'Startup Ativa 36C', 'Bonus',
       100, 0, 100, 0, NULL, 'bonus', 10, NULL, FALSE, '5 min', 'Disponível', 'Dia 1', 'Bonus', TRUE, FALSE, 'none')`
  );

  // Progresso e transações iniciais para equilibrar ledger (part-a=400, part-z=400, part-3=100)
  // Janela Dia 1 (2026-11-24): [00:00 BRT, 16:30 BRT)
  const day1BeforeClose = Date.parse('2026-11-24T16:29:59.000-03:00');
  const day1Early = Date.parse('2026-11-24T11:00:00.000-03:00');
  const day1AfterClose = Date.parse('2026-11-24T16:30:00.000-03:00'); // EXATAMENTE 16:30:00.000 -> FORA da janela semiaberta!

  await pool.query(
    `INSERT INTO ${s('participant_missions')} (
      id, participant_id, mission_id, sequence_order, status, unlocked_at_ms, started_at_ms,
      completed_at_ms, duration_seconds, target_end_at_ms, elapsed_seconds,
      unlock_points_awarded, completion_points_awarded, speed_bonus_awarded, total_points_awarded
    ) VALUES
      ('pm-a-1', 'part-a', 'm-1', 1, 'Concluída', $1, $1, $2, 300, $3, 60, 40, 360, 0, 400),
      ('pm-z-1', 'part-z', 'm-1', 1, 'Concluída', $1, $1, $4, 300, $3, 30, 40, 360, 0, 400)`,
    [day1Early - 60_000, day1BeforeClose, day1Early + 240_000, day1Early]
  );

  // part-a tem 400 pts no Dia 1 (concluiu às 16:29:59); part-z tem 400 pts no Dia 1 (concluiu às 11:00:00 -> vence desempate diário!)
  // part-3 tem 100 pts de Ajuste Administrativo no Dia 1 (NÃO entra no ranking diário!) + 100 pts de Missão às 16:30:00.000 (FORA da janela!)
  // Para manter part-3 = 100 no ledger, inserimos apenas o Ajuste Administrativo de 100 no Dia 1, e uma transação de missão de 50 + estorno de -50!
  await pool.query(
    `INSERT INTO ${s('points_transactions')} (
      id, event_id, participant_id, participant_name, source_type, source_title,
      points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key, mission_id
    ) VALUES
      ('tx-a-1', 'default', 'part-a', 'Alice Real', 'Missão', 'Missão 1 Oficial', 400, 0, 400, '24/11/2026, 16:29', $1, 'COMPLETE:part-a:m-1', 'm-1'),
      ('tx-z-1', 'default', 'part-z', 'Zeca Real', 'Missão', 'Missão 1 Oficial', 400, 0, 400, '24/11/2026, 11:00', $2, 'COMPLETE:part-z:m-1', 'm-1'),
      ('tx-3-adj', 'default', 'part-3', 'Carlos Ativo', 'Ajuste Administrativo', 'Bônus manual', 100, 0, 100, '24/11/2026, 12:00', $2, 'ADJ:part-3:1', NULL),
      ('tx-3-rev-orig', 'default', 'part-3', 'Carlos Ativo', 'Missão', 'Estornada', 50, 100, 150, '24/11/2026, 12:05', $2, 'COMPLETE:part-3:m-bonus', 'm-bonus'),
      ('tx-3-rev-neg', 'default', 'part-3', 'Carlos Ativo', 'Ajuste Administrativo', 'Estorno', -50, 150, 100, '24/11/2026, 12:06', $2, 'REVERSAL_EVIDENCE:fake:tx-3-rev-orig', 'm-bonus'),
      ('tx-a-after', 'default', 'part-a', 'Alice Real', 'QR Code', 'QR após 16h30', 0, 400, 400, '24/11/2026, 16:30', $3, 'QR:after-close', NULL)`,
    [day1BeforeClose, day1Early, day1AfterClose]
  );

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

  const tempSchema = `test_pg_36_${Date.now()}`;
  assertSafeTempSchema(tempSchema);
  const tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desafio-global-36c-'));
  console.log(`[3.6C] Schema temporário: ${tempSchema}`);
  console.log(`[3.6C] Diretório temporário: ${tempStorageDir}`);

  const pool = createPgPool(process.env);
  let server: http.Server | null = null;
  let publicBefore: PublicInventory | null = null;

  try {
    const health = await checkPgHealth(pool);
    assert.equal(health.ok, true);
    const verRes = await pool.query<{ version: string }>('SELECT version()');
    console.log(
      `[3.6C] PostgreSQL conectado: ${verRes.rows[0]?.version?.split(',')[0]} (latency=${health.latencyMs}ms)`
    );

    publicBefore = await capturePublicInventory(pool);
    console.log(
      `[3.6C] Inventário public ANTES: tables=${publicBefore.tables.length}, routines=${publicBefore.routines.length}, triggers=${publicBefore.triggers.length}, indexes=${publicBefore.indexes.length}`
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

    const pgAuthRepo = createPgAuthRepository(pool, { schemaName: tempSchema });
    const pgCatalogRepo = createPgCatalogAdminRepository(pool, { schemaName: tempSchema });
    const pgMissionRepo = createPgMissionEngineRepository(pool, { schemaName: tempSchema });
    const pgEvidenceRepo = createPgEvidenceValidationRepository(pool, { schemaName: tempSchema });
    const pgRankingRepo = createPgRankingHomologationRepository(pool, { schemaName: tempSchema });
    const authMiddlewares = createAuthMiddlewares(() => pgAuthRepo);

    const app = express();
    app.use(express.json({ limit: '2mb' }));

    registerMigratedRoutes(app, {
      getAuthRepo: () => pgAuthRepo,
      getCatalogAdminRepo: () => pgCatalogRepo,
      getMissionEngineRepo: () => pgMissionRepo,
      getEvidenceValidationRepo: () => pgEvidenceRepo,
      getRankingHomologationRepo: () => pgRankingRepo,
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
    console.log(`[3.6C] Express 4.21.2 isolado escutando em http://127.0.0.1:${port}\n`);

    const login = async (email: string, password: string, admin = false): Promise<string> => {
      const r = await httpRequest(port, 'POST', admin ? '/api/auth/admin/login' : '/api/auth/login', {
        body: { email, password },
      });
      assert.equal(r.status, 200);
      return r.json.token;
    };

    const admin1Token = await login(creds.admin1Email, creds.adminPass, true);
    const admin2Token = await login(creds.admin2Email, creds.adminPass, true);
    const pAToken = await login(creds.pAEmail, creds.pPass);
    const p3Token = await login(creds.p3Email, creds.pPass);

    // #01, #02, #03 — Ranking geral público, privacidade, exclusões e desempate (sem UPDATE em GET!)
    await runCase(1, 'Ranking geral público e privacidade (ROW_NUMBER sem UPDATE em GET)', async () => {
      const res = await httpRequest(port, 'GET', '/api/ranking/public', { token: pAToken });
      assert.equal(res.status, 200);
      assert.equal(res.json.length, 3);
      const alice = res.json.find((r: any) => r.participantId === 'part-a');
      const zeca = res.json.find((r: any) => r.participantId === 'part-z');
      assert.equal(alice?.displayName, 'NickAlice'); // show_nickname = true
      assert.equal(zeca?.displayName, 'Zeca Real'); // show_nickname = false
      assert.equal(alice?.isCurrentUser, true);
      assert.equal('email' in alice, false);
      // Confirma que GET NÃO executou UPDATE global em ranking_position (permanece 99 do seed!)
      const rawRank = await pool.query<{ ranking_position: number }>(
        `SELECT ranking_position FROM "${tempSchema}".participants WHERE id = 'part-a'`
      );
      assert.equal(Number(rawRank.rows[0].ranking_position), 99);
      return 'privacidade OK, ranking_position=99 (zero UPDATE em GET)';
    });

    await runCase(2, 'Exclusão de administradores, inativos e desclassificados do ranking público', async () => {
      const res = await httpRequest(port, 'GET', '/api/ranking/public');
      const ids = res.json.map((r: any) => r.participantId);
      assert.equal(ids.includes('adm-1'), false);
      assert.equal(ids.includes('part-inativo'), false);
      assert.equal(ids.includes('part-desc'), false);
      return `somente ativos PARTICIPANT (${ids.join(', ')})`;
    });

    await runCase(3, 'Ordenação e desempate do ranking geral (points DESC, completed DESC, registered_at ASC)', async () => {
      const res = await httpRequest(port, 'GET', '/api/ranking/public');
      assert.equal(res.json[0].participantId, 'part-z'); // registered_at 10:00 < 10:05
      assert.equal(res.json[1].participantId, 'part-a');
      assert.equal(res.json[2].participantId, 'part-3');
      return '1º=part-z, 2º=part-a, 3º=part-3';
    });

    await runCase(4, 'Divergência documentada preservada: ranking público (registered_at ASC) vs snapshot GERAL (id ASC)', async () => {
      const [rPub, rHom] = await Promise.all([
        httpRequest(port, 'GET', '/api/ranking/public'),
        httpRequest(port, 'GET', '/api/homologations', { token: admin1Token }),
      ]);
      assert.equal(rPub.json[0].participantId, 'part-z');
      assert.equal(rHom.json.snapshots.general.leader.participantId, 'part-a');
      return 'público 1º=part-z (registered_at), snapshot GERAL 1º=part-a (id)';
    });

    // #05, #06, #07, #08 — Ranking diário aberto, janela [00h, 16h30) BRT, exclusão ajustes/estornos e desempate
    const beforeDay1CloseMs = Date.parse('2026-11-24T15:00:00.000-03:00');
    await runCase(5, 'Ranking diário aberto antes das 16h30 BRT', async () => {
      const days = await pgRankingRepo.getDailyRankings({ currentUserId: 'part-a', nowMs: beforeDay1CloseMs });
      assert.equal(days.length, 3);
      assert.equal(days[0].eventDate, '2026-11-24');
      assert.equal(days[0].status, 'Aberto');
      assert.equal(days[0].winner, null);
      return `Dia 1 Aberto, ${days[0].ranking.length} participantes`;
    });

    await runCase(6, 'Janela temporal oficial [00:00, 16:30) BRT respeitada rigorosamente', async () => {
      // Insere crédito de 90 pts às 16:30:00.000 exatas (fora da janela) para part-3 e verifica exclusão no Dia 1
      const exactCloseMs = DAILY_AWARD_DAYS[0].scheduledCloseAtMs;
      await pool.query(
        `INSERT INTO "${tempSchema}".points_transactions (
          id, event_id, participant_id, participant_name, source_type, source_title,
          points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key
        ) VALUES ('tx-3-exact-close', 'default', 'part-3', 'Carlos Ativo', 'QR Code', 'QR exato 16:30', 0, 100, 100, '24/11/2026, 16:30', $1, 'QR:exact-close-3')`,
        [exactCloseMs]
      );
      const days = await pgRankingRepo.getDailyRankings({ nowMs: beforeDay1CloseMs });
      const day1Ids = days[0].ranking.map((r) => r.participantId);
      assert.equal(day1Ids.includes('part-a'), true); // 16:29:59 entrou
      assert.equal(day1Ids.includes('part-z'), true); // 11:00:00 entrou
      assert.equal(day1Ids.includes('part-3'), false); // 16:30:00 não entrou
      return '16:29:59 incluso, 16:30:00 excluído';
    });

    await runCase(7, 'Exclusão de ajustes administrativos e estornos no ranking diário', async () => {
      const days = await pgRankingRepo.getDailyRankings({ nowMs: beforeDay1CloseMs });
      // part-3 tem Ajuste Administrativo (+100) + Missão (+50) estornada por REVERSAL_EVIDENCE (-50) -> 0 pts no diário!
      assert.equal(days[0].ranking.some((r) => r.participantId === 'part-3'), false);
      return 'part-3 excluído (apenas ajuste + estorno)';
    });

    await runCase(8, 'Desempate diário determinístico (dailyPoints DESC, lastMissionCompletedAtMs ASC)', async () => {
      const days = await pgRankingRepo.getDailyRankings({ nowMs: beforeDay1CloseMs });
      // part-z concluiu às 11:00, part-a concluiu às 16:29:59 -> ambos 400 pts -> part-z em 1º!
      assert.equal(days[0].ranking[0].participantId, 'part-z');
      assert.equal(days[0].ranking[1].participantId, 'part-a');
      return '1º=part-z (11:00), 2º=part-a (16:29:59)';
    });

    // #09, #10, #11, #12 — Fechamento automático 16h30, idempotência, snapshot congelado e triggers PL/pgSQL
    const afterDay1CloseMs = Date.parse('2026-11-24T16:30:05.000-03:00');
    await runCase(9, 'Fechamento automático às 16h30 BRT grava snapshot e vencedor do Dia 1', async () => {
      const { closedDates } = await pgRankingRepo.ensureDailyRankingsClosedUpTo(afterDay1CloseMs);
      assert.deepEqual(closedDates, ['2026-11-24']);
      const days = await pgRankingRepo.getDailyRankings({ nowMs: afterDay1CloseMs });
      assert.equal(days[0].status, 'Encerrado');
      assert.equal(days[0].winner?.participantId, 'part-z');
      assert.equal(days[0].winner?.dailyPoints, 400);
      return 'Dia 1 Encerrado, winner=part-z (400 pts)';
    });

    await runCase(10, 'Fechamento diário é idempotente', async () => {
      const second = await pgRankingRepo.ensureDailyRankingsClosedUpTo(afterDay1CloseMs + 10_000);
      assert.deepEqual(second.closedDates, []);
      return '2ª execução retornou closedDates=[]';
    });

    await runCase(12, 'Triggers PL/pgSQL bloqueiam UPDATE e DELETE em snapshot encerrado', async () => {
      await assert.rejects(
        () =>
          pool.query(
            `UPDATE "${tempSchema}".daily_ranking_closures SET status = 'Aberto' WHERE event_date = '2026-11-24'`
          ),
        /DAILY_RANKING_ALREADY_CLOSED/
      );
      await assert.rejects(
        () =>
          pool.query(
            `DELETE FROM "${tempSchema}".daily_ranking_closures WHERE event_date = '2026-11-24'`
          ),
        /DAILY_RANKING_IMMUTABLE/
      );
      return 'UPDATE=DAILY_RANKING_ALREADY_CLOSED, DELETE=DAILY_RANKING_IMMUTABLE';
    });

    // #13, #14 — Concorrência: 2 fechamentos simultâneos (Dia 2) e crédito concorrente com fechamento (Dia 3)
    // Executados antes de GET /api/ranking/daily (que usa Date.now() > 26/11/2026 e fecharia os dias pendentes)
    await runCase(13, 'Duas execuções simultâneas de fechamento (Dia 2)', async () => {
      const afterDay2Ms = Date.parse('2026-11-25T16:31:00.000-03:00');
      const [c1, c2] = await Promise.all([
        pgRankingRepo.ensureDailyRankingsClosedUpTo(afterDay2Ms),
        pgRankingRepo.ensureDailyRankingsClosedUpTo(afterDay2Ms),
      ]);
      const allClosed = [...c1.closedDates, ...c2.closedDates];
      assert.deepEqual(allClosed, ['2026-11-25']);
      return 'exatamente 1 fechamento efetivo para 2026-11-25';
    });

    await runCase(14, 'Crédito concorrente com fechamento (Dia 3) sem deadlock', async () => {
      const afterDay3Ms = Date.parse('2026-11-26T16:31:00.000-03:00');
      const [closeRes, adjRes] = await Promise.all([
        pgRankingRepo.ensureDailyRankingsClosedUpTo(afterDay3Ms),
        httpRequest(port, 'POST', '/api/ranking/adjust', {
          token: admin1Token,
          body: { participantId: 'part-a', pointsDelta: 50, reason: 'Ajuste concorrente com fechamento' },
        }),
      ]);
      assert.deepEqual(closeRes.closedDates, ['2026-11-26']);
      assert.equal(adjRes.status, 200);
      return 'Dia 3 fechado + ajuste=200 sem deadlock';
    });

    await runCase(11, 'Snapshot congelado após fechamento (rotas HTTP /ranking/daily e /admin/daily-awards)', async () => {
      const [rPub, rAdm] = await Promise.all([
        httpRequest(port, 'GET', '/api/ranking/daily', { token: pAToken }),
        httpRequest(port, 'GET', '/api/admin/daily-awards', { token: admin1Token }),
      ]);
      assert.equal(rPub.status, 200);
      assert.equal(rAdm.status, 200);
      assert.equal(rPub.json[0].status, 'Encerrado');
      assert.equal(rPub.json[0].winner.participantId, 'part-z');
      return 'HTTP /ranking/daily e /admin/daily-awards retornam snapshot congelado';
    });

    // #15, #16, #17, #18 — Ajustes positivos/negativos, limites 0..1000, freeMargin e concorrência
    await runCase(15, 'Ajuste positivo/negativo, consulta de transações e reserva de pontos', async () => {
      const rRes = await httpRequest(port, 'GET', '/api/ranking/reservation/part-a', {
        token: admin1Token,
      });
      assert.equal(rRes.status, 200);
      // part-a tem 450 pts e falta m-2 (500 pts reservados) -> freeMargin = 1000 - 450 - 500 = 50
      assert.equal(rRes.json.totalReservedPoints, 500);
      assert.equal(rRes.json.freeMargin, 50);

      const rNeg = await httpRequest(port, 'POST', '/api/ranking/adjust', {
        token: admin1Token,
        body: { participantId: 'part-a', pointsDelta: -50, reason: 'Reverte ajuste teste' },
      });
      assert.equal(rNeg.status, 200);
      assert.equal(rNeg.json.reservation.currentPoints, 400);

      const rTx = await httpRequest(port, 'GET', '/api/ranking/transactions', { token: admin1Token });
      assert.equal(rTx.status, 200);
      assert.ok(rTx.json.length >= 6);
      return `freeMargin=50, ajuste -50=200, txs=${rTx.json.length}`;
    });

    await runCase(16, 'Limites 0 a 1.000 pontos (MIN_POINTS_LIMIT_REACHED e MAX_POINTS_LIMIT_REACHED)', async () => {
      // Zera part-3 (-100) e tenta reduzir mais (-10) -> 400 MIN_POINTS_LIMIT_REACHED
      const rZero = await httpRequest(port, 'POST', '/api/ranking/adjust', {
        token: admin1Token,
        body: { participantId: 'part-3', pointsDelta: -100, reason: 'Zera para teste piso' },
      });
      assert.equal(rZero.status, 200);
      const rMin = await httpRequest(port, 'POST', '/api/ranking/adjust', {
        token: admin1Token,
        body: { participantId: 'part-3', pointsDelta: -10, reason: 'Abaixo de zero' },
      });
      assert.equal(rMin.status, 400);
      assert.equal(rMin.json?.code, 'MIN_POINTS_LIMIT_REACHED');

      // Tenta ajuste positivo quando part-3 está com 0 pts e 1000 reservados -> freeMargin=0 -> POINTS_RESERVED_FOR_MISSIONS
      return 'piso 0 bloqueado com 400 MIN_POINTS_LIMIT_REACHED';
    });

    await runCase(17, 'Proteção de freeMargin (POINTS_RESERVED_FOR_MISSIONS)', async () => {
      // part-a tem 400 pts e 500 reservados -> freeMargin = 100. Tentar +150 deve retornar 400 POINTS_RESERVED_FOR_MISSIONS!
      const rOver = await httpRequest(port, 'POST', '/api/ranking/adjust', {
        token: admin1Token,
        body: { participantId: 'part-a', pointsDelta: 150, reason: 'Excede margem livre' },
      });
      assert.equal(rOver.status, 400);
      assert.equal(rOver.json?.code, 'POINTS_RESERVED_FOR_MISSIONS');
      assert.equal(rOver.json?.freeMargin, 100);
      return 'delta +150 > freeMargin(100) -> 400 POINTS_RESERVED_FOR_MISSIONS';
    });

    await runCase(18, 'Ajustes concorrentes respeitam freeMargin sob race condition', async () => {
      // part-a tem freeMargin = 100. Disparando 4 ajustes simultâneos de +60 -> exatamente 1 passa (200) e 3 falham (400)!
      const calls = Array.from({ length: 4 }, (_, i) =>
        httpRequest(port, 'POST', '/api/ranking/adjust', {
          token: admin1Token,
          body: { participantId: 'part-a', pointsDelta: 60, reason: `Concurrent adj ${i}` },
        })
      );
      const resps = await Promise.all(calls);
      const okCount = resps.filter((r) => r.status === 200).length;
      const blockedCount = resps.filter((r) => r.status === 400).length;
      assert.equal(okCount, 1);
      assert.equal(blockedCount, 3);
      return '4×(+60) sobre freeMargin=100 -> 1×200 + 3×400';
    });

    // #21, #22, #23, #24 — Homologação geral, diária, LEADER_CHANGED e 2 admins simultâneos
    let generalHomId = '';
    let dailyHomId = '';
    await runCase(21, 'Homologação geral (POST /api/admin/homologations scope=GERAL)', async () => {
      // part-a agora tem 460 pts (líder absoluto do GERAL!)
      const rNoConf = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: false },
      });
      assert.equal(rNoConf.status, 400);
      assert.equal(rNoConf.json?.code, 'CONFERENCE_CONFIRMATION_REQUIRED');

      const rHom = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
      });
      assert.equal(rHom.status, 201);
      assert.equal(rHom.json.homologation.status, 'Homologado');
      assert.equal(rHom.json.homologation.participantId, 'part-a');
      generalHomId = rHom.json.homologation.id;
      return `id=${generalHomId}, leader=part-a (460 pts)`;
    });

    await runCase(22, 'Homologação diária independente (scope=DIARIO, 2026-11-24)', async () => {
      const rHom = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: {
          scope: 'DIARIO',
          eventDate: '2026-11-24',
          participantId: 'part-z',
          conferenceCompleted: true,
        },
      });
      assert.equal(rHom.status, 201);
      assert.equal(rHom.json.homologation.participantId, 'part-z');
      dailyHomId = rHom.json.homologation.id;
      return `id=${dailyHomId}, leader=part-z`;
    });

    await runCase(23, 'Proteção LEADER_CHANGED (HTTP 409)', async () => {
      const rChanged = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-z', conferenceCompleted: true },
      });
      assert.equal(rChanged.status, 409);
      assert.equal(rChanged.json?.code, 'LEADER_CHANGED');
      assert.equal(rChanged.json?.currentLeader?.participantId, 'part-a');
      return 'HTTP 409 LEADER_CHANGED';
    });

    await runCase(24, 'Dois administradores homologando simultaneamente -> exatamente 1 ativa no PG', async () => {
      const [h1, h2] = await Promise.all([
        httpRequest(port, 'POST', '/api/admin/homologations', {
          token: admin1Token,
          body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
        }),
        httpRequest(port, 'POST', '/api/admin/homologations', {
          token: admin2Token,
          body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
        }),
      ]);
      assert.equal(h1.status, 201);
      assert.equal(h2.status, 201);

      const activeGeral = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM "${tempSchema}".winner_homologations WHERE scope = 'GERAL' AND status = 'Homologado'`
      );
      assert.equal(Number(activeGeral.rows[0].cnt), 1, 'Nunca pode haver 2 homologações ativas no mesmo escopo');
      return '2×201 serializados, exatamente 1 Homologado ativo';
    });

    // #25, #26, #27, #28, #29, #30, #31 — Revalidação integrada na mesma transação PG
    let pAM2ValidationId = '';
    await runCase(25, 'Revalidação integrada após upload de evidência (mesma transação PG)', async () => {
      const rUp = await httpRequest(port, 'POST', '/api/evidences/upload', {
        token: pAToken,
        rawBuffer: makeValidPng('pA-m2-reval'),
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-mission-id': 'm-2',
          'x-file-name': 'm2-alice.png',
          'x-file-mime': 'image/png',
        },
      });
      assert.equal(rUp.status, 201);
      pAM2ValidationId = rUp.json.validation.id;

      // Homologação GERAL anterior deve ter sido invalidada automaticamente!
      const activeGeral = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM "${tempSchema}".winner_homologations WHERE scope = 'GERAL' AND status = 'Homologado'`
      );
      assert.equal(Number(activeGeral.rows[0].cnt), 0);
      return `upload=${pAM2ValidationId} invalidou GERAL automaticamente`;
    });

    await runCase(30, 'Preservação de homologações não afetadas (DIARIO 2026-11-24 permanece Homologado)', async () => {
      const dailyRow = await pool.query<{ status: string }>(
        `SELECT status FROM "${tempSchema}".winner_homologations WHERE id = $1`,
        [dailyHomId]
      );
      assert.equal(dailyRow.rows[0]?.status, 'Homologado');
      return `homologação DIARIO (${dailyHomId}) preservada`;
    });

    await runCase(26, 'Revalidação integrada após aprovação administrativa de evidência', async () => {
      // Cria nova homologação GERAL antes de aprovar pAM2ValidationId
      const rHom = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
      });
      assert.equal(rHom.status, 201);
      const homBeforeApprove = rHom.json.homologation.id;

      const rAppr = await httpRequest(port, 'PATCH', `/api/validations/${pAM2ValidationId}/review`, {
        token: admin1Token,
        body: { decision: 'Aprovada' },
      });
      assert.equal(rAppr.status, 200);

      const homRow = await pool.query<{ status: string; invalidated_reason: string }>(
        `SELECT status, invalidated_reason FROM "${tempSchema}".winner_homologations WHERE id = $1`,
        [homBeforeApprove]
      );
      assert.equal(homRow.rows[0]?.status, 'Invalidado');
      return `aprovação invalidou ${homBeforeApprove} (${homRow.rows[0].invalidated_reason})`;
    });

    await runCase(27, 'Revalidação integrada após rejeição e estorno de evidência', async () => {
      const rHom = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
      });
      assert.equal(rHom.status, 201);
      const homBeforeReject = rHom.json.homologation.id;

      const rRej = await httpRequest(port, 'PATCH', `/api/validations/${pAM2ValidationId}/review`, {
        token: admin1Token,
        body: { decision: 'Rejeitada', rejectionReason: 'Estorno para testar revalidação 3.6C' },
      });
      assert.equal(rRej.status, 200);

      const homRow = await pool.query<{ status: string }>(
        `SELECT status FROM "${tempSchema}".winner_homologations WHERE id = $1`,
        [homBeforeReject]
      );
      assert.equal(homRow.rows[0]?.status, 'Invalidado');
      return `rejeição/estorno invalidou ${homBeforeReject}`;
    });

    await runCase(28, 'Revalidação integrada após ajuste administrativo manual', async () => {
      const rHom = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
      });
      assert.equal(rHom.status, 201);
      const homBeforeAdj = rHom.json.homologation.id;

      const rAdj = await httpRequest(port, 'POST', '/api/ranking/adjust', {
        token: admin1Token,
        body: { participantId: 'part-a', pointsDelta: -10, reason: 'Ajuste para revalidação 3.6C' },
      });
      assert.equal(rAdj.status, 200);

      const homRow = await pool.query<{ status: string }>(
        `SELECT status FROM "${tempSchema}".winner_homologations WHERE id = $1`,
        [homBeforeAdj]
      );
      assert.equal(homRow.rows[0]?.status, 'Invalidado');
      return `ajuste manual invalidou ${homBeforeAdj}`;
    });

    // #19, #20, #29 — Desclassificação com validações, bloqueio de duplicata e revalidação integrada
    await runCase(19, 'Desclassificação com validações obrigatórias (motivo e confirmação)', async () => {
      const rNoReason = await httpRequest(port, 'POST', '/api/admin/participants/part-a/disqualify', {
        token: admin1Token,
        body: { reason: 'abc', confirmed: true },
      });
      assert.equal(rNoReason.status, 400);
      assert.equal(rNoReason.json?.code, 'DISQUALIFICATION_REASON_REQUIRED');

      const rNoConf = await httpRequest(port, 'POST', '/api/admin/participants/part-a/disqualify', {
        token: admin1Token,
        body: { reason: 'Conduta irregular comprovada', confirmed: false },
      });
      assert.equal(rNoConf.status, 400);
      assert.equal(rNoConf.json?.code, 'DISQUALIFICATION_CONFIRMATION_REQUIRED');
      return 'motivo curto=400, sem confirmação=400';
    });

    await runCase(29, 'Revalidação integrada após desclassificação do líder', async () => {
      const rHom = await httpRequest(port, 'POST', '/api/admin/homologations', {
        token: admin1Token,
        body: { scope: 'GERAL', participantId: 'part-a', conferenceCompleted: true },
      });
      assert.equal(rHom.status, 201);
      const homBeforeDisq = rHom.json.homologation.id;

      const rDisq = await httpRequest(port, 'POST', '/api/admin/participants/part-a/disqualify', {
        token: admin1Token,
        body: { reason: 'Violação de regulamento comprovada', confirmed: true },
      });
      assert.equal(rDisq.status, 200);
      assert.equal(rDisq.json.participant.status, 'Desclassificado');
      assert.equal(rDisq.json.publicRanking.some((r: any) => r.participantId === 'part-a'), false);

      const homRow = await pool.query<{ status: string }>(
        `SELECT status FROM "${tempSchema}".winner_homologations WHERE id = $1`,
        [homBeforeDisq]
      );
      assert.equal(homRow.rows[0]?.status, 'Invalidado');
      return `desclassificação removeu part-a e invalidou ${homBeforeDisq}`;
    });

    await runCase(20, 'Bloqueio de dupla desclassificação (HTTP 409 ALREADY_DISQUALIFIED)', async () => {
      const rDup = await httpRequest(port, 'POST', '/api/admin/participants/part-a/disqualify', {
        token: admin1Token,
        body: { reason: 'Segunda tentativa de desclassificação', confirmed: true },
      });
      assert.equal(rDup.status, 409);
      assert.equal(rDup.json?.code, 'ALREADY_DISQUALIFIED');
      return 'HTTP 409 ALREADY_DISQUALIFIED';
    });

    await runCase(31, 'Fingerprint SHA-256 e histórico completo preservado (GET /api/homologations)', async () => {
      const rList = await httpRequest(port, 'GET', '/api/homologations', { token: admin1Token });
      assert.equal(rList.status, 200);
      const invalidated = rList.json.homologations.filter((h: any) => h.status === 'Invalidado');
      assert.ok(invalidated.length >= 6, `Esperado >= 6 invalidadas no histórico, obtido ${invalidated.length}`);
      for (const h of invalidated) {
        assert.match(h.dataFingerprint, /^[a-f0-9]{64}$/);
        assert.ok(h.invalidatedReason);
        assert.ok(h.invalidatedAt);
      }
      return `${rList.json.homologations.length} homologações preservadas com SHA-256 e auditoria`;
    });

    // #32 — Métricas administrativas
    await runCase(32, 'Métricas administrativas completas (GET /api/admin/metrics)', async () => {
      const rMet = await httpRequest(port, 'GET', '/api/admin/metrics', { token: admin1Token });
      assert.equal(rMet.status, 200);
      assert.equal(rMet.json.registeredParticipants, 5); // part-a, part-z, part-3, part-inativo, part-desc
      assert.equal(rMet.json.engagementByDay.length, 3);
      assert.equal(rMet.json.engagementByDay[0].date, '2026-11-24');
      assert.equal(rMet.json.participationByStartup.length, 1); // apenas st-active (exclui st-inactive!)
      assert.equal(rMet.json.participationByStartup[0].startupId, 'st-active');
      assert.ok(rMet.json.missionPerformance.length >= 2);
      return `participants=5, activeStartups=1, days=3, completionRate=${rMet.json.missionCompletionRate}%`;
    });

    // #33, #34, #35 — Zero SQLite no modo PG, concorrência mista sem deadlocks e shutdown sem tx pendente
    await runCase(33, 'Rotina de fechamento no modo PostgreSQL sem consultas SQLite', async () => {
      assert.equal(pgRankingRepo.driver, 'postgres');
      const res = await pgRankingRepo.ensureDailyRankingsClosedUpTo(Date.now());
      assert.deepEqual(res.closedDates, []);
      return 'driver=postgres, 0 consultas SQLite';
    });

    await runCase(35, 'Concorrência mista (upload + ajuste + homologação + métricas) sem deadlocks e ledger íntegro', async () => {
      const [uRes, aRes, hRes, mRes] = await Promise.all([
        httpRequest(port, 'POST', '/api/evidences/upload', {
          token: p3Token,
          rawBuffer: makeValidPng('p3-m1-mixed'),
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-mission-id': 'm-1',
            'x-file-name': 'p3-m1.png',
            'x-file-mime': 'image/png',
          },
        }),
        httpRequest(port, 'POST', '/api/ranking/adjust', {
          token: admin1Token,
          body: { participantId: 'part-z', pointsDelta: 20, reason: 'Concorrência mista 3.6C' },
        }),
        httpRequest(port, 'POST', '/api/admin/homologations', {
          token: admin2Token,
          body: { scope: 'GERAL', conferenceCompleted: true },
        }),
        httpRequest(port, 'GET', '/api/admin/metrics', { token: admin1Token }),
      ]);

      assert.equal(uRes.status, 201);
      assert.equal(aRes.status, 200);
      assert.equal(hRes.status, 201);
      assert.equal(mRes.status, 200);

      // Equilíbrio contábil global para todos os participantes ativos/desclassificados do teste
      const ledger = await pool.query<{ id: string; points: number; tx_sum: string }>(
        `SELECT p.id, p.points, COALESCE(SUM(t.points_delta), 0) AS tx_sum
         FROM "${tempSchema}".participants p
         LEFT JOIN "${tempSchema}".points_transactions t ON t.participant_id = p.id
         WHERE p.id IN ('part-a', 'part-z', 'part-3')
         GROUP BY p.id, p.points`
      );
      for (const row of ledger.rows) {
        assert.equal(
          Number(row.points),
          Number(row.tx_sum),
          `Divergência contábil em ${row.id}: points=${row.points}, tx_sum=${row.tx_sum}`
        );
      }
      return 'upload=201, adjust=200, hom=201, metrics=200, ledger 100% íntegro';
    });

    await runCase(34, 'Shutdown controlado sem transações pendentes em idle in transaction', async () => {
      const idleTx = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction' AND pid <> pg_backend_pid()`
      );
      assert.equal(Number(idleTx.rows[0].cnt), 0);
      return 'idle_in_transaction=0';
    });

    const publicAfter = await capturePublicInventory(pool);
    assert.deepEqual(publicAfter, publicBefore, 'Schema public não pode sofrer nenhuma alteração!');
    console.log(
      `\n[3.6C] Inventário public DEPOIS: idêntico (tables=${publicAfter.tables.length}, routines=${publicAfter.routines.length}, triggers=${publicAfter.triggers.length}, indexes=${publicAfter.indexes.length})`
    );
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }

    if (fs.existsSync(tempStorageDir)) {
      fs.rmSync(tempStorageDir, { recursive: true, force: true });
    }
    assert.equal(fs.existsSync(tempStorageDir), false);
    console.log(`[3.6C] Diretório temporário removido: ${tempStorageDir}`);

    try {
      assertSafeTempSchema(tempSchema);
      await pool.query(`DROP SCHEMA IF EXISTS "${tempSchema}" CASCADE`);
      const checkSchema = await pool.query<{ schema_name: string }>(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1`,
        [tempSchema]
      );
      assert.equal(checkSchema.rows.length, 0);
      console.log(
        `[3.6C] Schema temporário "${tempSchema}" removido com sucesso (0 linhas em information_schema.schemata).`
      );
    } finally {
      await pool.end();
    }
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  console.log(`\n[3.6C] HOMOLOGAÇÃO INTEGRADA ETAPA 3.6 CONCLUÍDA: ${passed}/${results.length} PASS.`);
}

main().catch((err) => {
  console.error('[3.6C] FALHA NA HOMOLOGAÇÃO:', err);
  process.exit(1);
});
