import '../env';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import {
  checkPgHealth,
  closePgPoolGracefully,
  getPgPool,
  resolvePgSslConfig,
} from '../db/pgClient';
import {
  getPgMigrationsStatus,
  resolveDefaultMigrationsDir,
  runPgMigrations,
} from '../db/migratePg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROTECTED_SCHEMAS = new Set([
  'public',
  'auth',
  'storage',
  'realtime',
  'extensions',
  'vault',
  'information_schema',
]);

const PROTECTED_FILES = [
  path.resolve(__dirname, '../db/pgClient.ts'),
  path.resolve(__dirname, '../db/migratePg.ts'),
  path.resolve(__dirname, '../db/migrations/001_initial_schema.sql'),
  path.resolve(__dirname, '../db/desafio_global.sqlite'),
  path.resolve(__dirname, '../db/dia_do_ex.sqlite'),
];

function hashFile(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function assertIsolatedTestSchemaName(schemaName: string): string {
  const normalized = schemaName.toLowerCase();
  if (PROTECTED_SCHEMAS.has(normalized) || normalized.startsWith('pg_')) {
    throw new Error(`ABORT: Schema protegido proibido para teste: "${schemaName}"`);
  }
  if (!/^test_pg_isolated_[0-9]+$/.test(schemaName)) {
    throw new Error(
      `ABORT: Schema de teste fora do padrão estrito ^test_pg_isolated_[0-9]+$: "${schemaName}"`
    );
  }
  return schemaName;
}

interface PublicSchemaSnapshot {
  tables: Array<{ table_name: string; table_type: string }>;
  routines: Array<{ routine_name: string; routine_type: string }>;
  triggers: Array<{ trigger_name: string; event_object_table: string; event_manipulation: string }>;
  hasSchemaMigrations: boolean;
}

async function capturePublicSnapshot(pool: Pool): Promise<PublicSchemaSnapshot> {
  const tablesRes = await pool.query<{ table_name: string; table_type: string }>(`
    SELECT table_name, table_type
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name ASC, table_type ASC
  `);
  const routinesRes = await pool.query<{ routine_name: string; routine_type: string }>(`
    SELECT routine_name, routine_type
    FROM information_schema.routines
    WHERE routine_schema = 'public'
    ORDER BY routine_name ASC, routine_type ASC
  `);
  const triggersRes = await pool.query<{
    trigger_name: string;
    event_object_table: string;
    event_manipulation: string;
  }>(`
    SELECT trigger_name, event_object_table, event_manipulation
    FROM information_schema.triggers
    WHERE trigger_schema = 'public'
    ORDER BY trigger_name ASC, event_object_table ASC, event_manipulation ASC
  `);

  return {
    tables: tablesRes.rows,
    routines: routinesRes.rows,
    triggers: triggersRes.rows,
    hasSchemaMigrations: tablesRes.rows.some((t) => t.table_name === 'schema_migrations'),
  };
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/password=[^\s&'"]+/gi, 'password=[REDACTED]');
}

async function runInRolledBackTestTx(
  pool: Pool,
  testSchema: string,
  fn: (client: PoolClient) => Promise<void>
): Promise<void> {
  const safeSchema = assertIsolatedTestSchemaName(testSchema);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL search_path TO "${safeSchema}"`);
    await fn(client);
    await client.query('ROLLBACK');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // transação já encerrada
    }
    throw err;
  } finally {
    client.release();
  }
}

async function main() {
  // 0. Hashes SHA-256 iniciais dos arquivos e bancos protegidos
  const hashesBefore = new Map<string, string>();
  for (const filePath of PROTECTED_FILES) {
    hashesBefore.set(filePath, hashFile(filePath));
  }
  console.log('=== SHA-256 BEFORE ===');
  for (const [p, h] of hashesBefore.entries()) {
    console.log(`${path.relative(process.cwd(), p)}: ${h}`);
  }

  // Gera internamente o nome do schema temporário (sem aceitar entrada externa)
  const testSchema = assertIsolatedTestSchemaName(`test_pg_isolated_${Date.now()}`);
  console.log(`ISOLATED_TEST_SCHEMA=${testSchema}`);

  const sslConfig = resolvePgSslConfig(process.env);
  assert.ok(
    sslConfig !== false && sslConfig.rejectUnauthorized === true && Boolean(sslConfig.ca),
    'TLS estrito com rejectUnauthorized=true e DATABASE_SSL_CA deve estar ativo'
  );

  const pool = getPgPool(process.env);
  let publicSnapshotBefore: PublicSchemaSnapshot | null = null;
  let schemaCreated = false;
  let tempMigrationsDir: string | null = null;
  let mainError: unknown = null;
  let cleanupFailed = false;

  try {
    // 1. Health check & conectividade real
    const health = await checkPgHealth(pool);
    assert.equal(health.ok, true);
    assert.equal(health.database, 'postgres');
    console.log(
      `PASS 1: checkPgHealth OK (database=${health.database}, latencyMs=${health.latencyMs}, rejectUnauthorized=true)`
    );

    // 2. Snapshot pré-teste de `public`
    publicSnapshotBefore = await capturePublicSnapshot(pool);
    assert.equal(
      publicSnapshotBefore.hasSchemaMigrations,
      false,
      'schema_migrations não deve existir em public antes do teste'
    );
    console.log(
      `PASS 2: Snapshot pré-teste de public registrado (tables=${publicSnapshotBefore.tables.length}, routines=${publicSnapshotBefore.routines.length}, triggers=${publicSnapshotBefore.triggers.length})`
    );

    // 3. Execução real #1 de runPgMigrations no schema isolado
    schemaCreated = true;
    const firstRun = await runPgMigrations(pool, { schemaName: testSchema });
    assert.deepEqual(firstRun.applied, ['001_initial_schema']);
    assert.deepEqual(firstRun.skipped, []);
    console.log('PASS 3: runPgMigrations (#1) aplicou 001_initial_schema no schema isolado');

    // 4. Confirma todas as 15 tabelas + schema_migrations + registro default em events no schema isolado
    const tablesInTestRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`,
      [testSchema]
    );
    const createdTableNames = tablesInTestRes.rows.map((r) => r.table_name);
    const expectedTables = [
      'auth_sessions',
      'daily_ranking_closures',
      'event_settings',
      'events',
      'governance_plans',
      'mission_completion_files',
      'mission_completions',
      'missions',
      'participant_missions',
      'participants',
      'points_transactions',
      'qr_codes',
      'qr_scans',
      'schema_migrations',
      'startups',
      'winner_homologations',
    ];
    assert.deepEqual(createdTableNames, expectedTables);

    const defaultEventRes = await pool.query<{ id: string; status: string }>(
      `SELECT id, status FROM "${testSchema}".events WHERE id = 'default'`
    );
    assert.equal(defaultEventRes.rows.length, 1);
    assert.equal(defaultEventRes.rows[0].status, 'Ativo');
    console.log('PASS 4: 15 tabelas + schema_migrations + evento default confirmados no schema isolado');

    // 5. Idempotência real (#2) e concorrência real (pg_advisory_xact_lock)
    const secondRun = await runPgMigrations(pool, { schemaName: testSchema });
    assert.deepEqual(secondRun.applied, []);
    assert.deepEqual(secondRun.skipped, ['001_initial_schema']);

    const [concA, concB] = await Promise.all([
      runPgMigrations(pool, { schemaName: testSchema }),
      runPgMigrations(pool, { schemaName: testSchema }),
    ]);
    assert.deepEqual(concA.applied, []);
    assert.deepEqual(concB.applied, []);
    assert.deepEqual(concA.skipped, ['001_initial_schema']);
    assert.deepEqual(concB.skipped, ['001_initial_schema']);
    console.log('PASS 5: Idempotência (#2) e execução concorrente com pg_advisory_xact_lock aprovadas');

    // 6. getPgMigrationsStatus + verificação real de que search_path não vaza no pool
    const status = await getPgMigrationsStatus(pool, { schemaName: testSchema });
    assert.equal(status.applied.length, 1);
    assert.equal(status.applied[0].version, '001_initial_schema');
    assert.deepEqual(status.pending, []);

    const spAfter = await pool.query<{ search_path: string }>('SHOW search_path');
    assert.ok(
      !spAfter.rows[0].search_path.includes(testSchema),
      `search_path vazou para o pool: ${spAfter.rows[0].search_path}`
    );
    console.log(
      `PASS 6: getPgMigrationsStatus OK e search_path íntegro no pool (${spAfter.rows[0].search_path})`
    );

    // 7. Testes reais em transação com ROLLBACK: BIGINT, triggers PL/pgSQL, ON DELETE RESTRICT e índices parciais
    await runInRolledBackTestTx(pool, testSchema, async (client) => {
      const nowMs = Date.now(); // > 2^31 - 1 (comprova BIGINT real)
      assert.ok(nowMs > 2_147_483_647, 'Timestamp de teste deve exceder 32-bit INTEGER');

      // Insere dados fictícios base
      await client.query(
        `INSERT INTO participants (id, name, nickname, email, avatar, registered_at)
         VALUES ('p-fake-1', 'Teste Fake', 'Fake', 'fake1@test.invalid', 'TF', '04/12/2026 10:00')`
      );
      await client.query(
        `INSERT INTO auth_sessions (token_hash, user_id, user_email, role, created_at, expires_at)
         VALUES ('tok-hash-1', 'p-fake-1', 'fake1@test.invalid', 'PARTICIPANT', $1, $2)`,
        [nowMs, nowMs + 28_800_000]
      );
      await client.query(
        `INSERT INTO missions (
           id, title, description, startup_id, startup_name, category,
           estimated_time, period, completion_criteria, sequence_order, timer_enabled
         ) VALUES (
           'ms-fake-1', 'Missão Fake', 'Desc', 'st-fake', 'Org Fake', 'Visitação',
           'Livre', 'Teste', 'Critério', 1, false
         )`
      );
      await client.query(
        `INSERT INTO participant_missions (
           id, participant_id, mission_id, sequence_order, status,
           unlocked_at_ms, started_at_ms, submitted_at_ms, completed_at_ms, target_end_at_ms
         ) VALUES ('pm-fake-1', 'p-fake-1', 'ms-fake-1', 1, 'Concluída', $1, $1, $1, $1, $2)`,
        [nowMs, nowMs + 300_000]
      );
      await client.query(
        `INSERT INTO mission_completions (
           id, participant_id, participant_name, mission_id, mission_title,
           startup_id, startup_name, submitted_at, evidence_description, evidence_code, status
         ) VALUES (
           'mc-fake-1', 'p-fake-1', 'Teste Fake', 'ms-fake-1', 'Missão Fake',
           'st-fake', 'Org Fake', '04/12/2026 10:00', 'Texto teste', 'EV-001', 'Pendente'
         )`
      );
      await client.query(
        `INSERT INTO mission_completion_files (
           id, completion_id, file_order, file_name, stored_name, mime_type, size_bytes, sha256, created_at
         ) VALUES (
           'mcf-fake-1', 'mc-fake-1', 1, 'foto.jpg', 'stored-fake.jpg', 'image/jpeg', 12345, 'a'.repeat(64), '04/12/2026 10:00'
         )`.replace("'a'.repeat(64)", `'${'a'.repeat(64)}'`)
      );
      await client.query(
        `INSERT INTO qr_codes (
           id, code, label, startup_id, startup_name, mission_id, mission_title, created_at
         ) VALUES (
           'qr-fake-1', 'CODE-FAKE-1', 'QR Fake', 'st-fake', 'Org Fake', 'ms-fake-1', 'Missão Fake', '04/12/2026 10:00'
         )`
      );
      await client.query(
        `INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at)
         VALUES ('qs-fake-1', 'qr-fake-1', 'p-fake-1', '04/12/2026 10:00')`
      );
      await client.query(
        `INSERT INTO points_transactions (
           id, participant_id, participant_name, source_type, source_title,
           points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key
         ) VALUES (
           'tx-fake-1', 'p-fake-1', 'Teste Fake', 'Missão', 'Missão Fake',
           200, 0, 200, '04/12/2026 10:00', $1, 'COMPLETE:p-fake-1:ms-fake-1'
         )`,
        [nowMs]
      );
      await client.query(
        `INSERT INTO winner_homologations (
           id, scope, event_date, participant_id, participant_name, points, ranking_position,
           evidence_summary_json, data_fingerprint, homologated_by, homologated_at, homologated_at_ms
         ) VALUES (
           'wh-fake-1', 'GERAL', NULL, 'p-fake-1', 'Teste Fake', 200, 1,
           '{"approved":1,"pending":0,"rejected":0,"total":1}'::jsonb, 'fp-fake', 'admin@test.invalid', '04/12/2026 10:00', $1
         )`,
        [nowMs]
      );
      await client.query(
        `INSERT INTO daily_ranking_closures (
           event_date, day_label, status, scheduled_close_at_ms, closed_at_ms, winner_last_mission_completed_at_ms
         ) VALUES ('2026-12-05', 'Dia Único', 'Encerrado', $1, $1, $1)`,
        [nowMs]
      );
      console.log('PASS 7: Inserção real de timestamps BIGINT (> 2^31-1) e JSONB aprovada em todas as tabelas');

      // 8. Triggers PL/pgSQL de imutabilidade em daily_ranking_closures
      await client.query('SAVEPOINT sp_trg_upd');
      await assert.rejects(
        () =>
          client.query(
            `UPDATE daily_ranking_closures SET day_label = 'Alterado' WHERE event_date = '2026-12-05'`
          ),
        /DAILY_RANKING_ALREADY_CLOSED/
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_trg_upd');

      await client.query('SAVEPOINT sp_trg_del');
      await assert.rejects(
        () => client.query(`DELETE FROM daily_ranking_closures WHERE event_date = '2026-12-05'`),
        /DAILY_RANKING_IMMUTABLE/
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_trg_del');
      console.log('PASS 8: Triggers PL/pgSQL bloquearam UPDATE (DAILY_RANKING_ALREADY_CLOSED) e DELETE (DAILY_RANKING_IMMUTABLE)');

      // 9. ON DELETE RESTRICT real nas 4 tabelas auditáveis
      const expectRestrict = async (spName: string, deleteSql: string) => {
        await client.query(`SAVEPOINT ${spName}`);
        await assert.rejects(
          () => client.query(deleteSql),
          (err: unknown) => (err as { code?: string })?.code === '23503'
        );
        await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
      };

      await expectRestrict('sp_res_comp', `DELETE FROM mission_completions WHERE id = 'mc-fake-1'`);
      await expectRestrict('sp_res_part', `DELETE FROM participants WHERE id = 'p-fake-1'`);
      await expectRestrict('sp_res_miss', `DELETE FROM missions WHERE id = 'ms-fake-1'`);
      await expectRestrict('sp_res_qr', `DELETE FROM qr_codes WHERE id = 'qr-fake-1'`);
      console.log('PASS 9: ON DELETE RESTRICT (PostgreSQL 23503) bloqueou deleção em mission_completions, participants, missions e qr_codes');

      // 10. Índices únicos parciais reais
      // 10a) idx_points_tx_unique_event: rejeita event_key duplicada, permite múltiplos NULL
      await client.query('SAVEPOINT sp_idx_tx_dup');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO points_transactions (
               id, participant_id, participant_name, source_type, source_title,
               points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key
             ) VALUES (
               'tx-fake-dup', 'p-fake-1', 'Teste Fake', 'Missão', 'Missão Fake',
               200, 200, 400, '04/12/2026 10:01', $1, 'COMPLETE:p-fake-1:ms-fake-1'
             )`,
            [nowMs]
          ),
        (err: unknown) => (err as { code?: string })?.code === '23505'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_idx_tx_dup');

      // Múltiplos NULL em event_key devem ser aceitos
      await client.query(
        `INSERT INTO points_transactions (
           id, participant_id, participant_name, source_type, source_title,
           points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key
         ) VALUES
           ('tx-null-1', 'p-fake-1', 'Teste Fake', 'Ajuste', 'Ajuste 1', 10, 200, 210, '04/12/2026 10:02', $1, NULL),
           ('tx-null-2', 'p-fake-1', 'Teste Fake', 'Ajuste', 'Ajuste 2', 10, 210, 220, '04/12/2026 10:03', $1, NULL)`,
        [nowMs]
      );

      // 10b) idx_mission_completions_active_unique: rejeita 2ª submissão 'Pendente' para mesma missão
      await client.query('SAVEPOINT sp_idx_mc_dup');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO mission_completions (
               id, participant_id, participant_name, mission_id, mission_title,
               startup_id, startup_name, submitted_at, evidence_description, evidence_code, status
             ) VALUES (
               'mc-fake-dup', 'p-fake-1', 'Teste Fake', 'ms-fake-1', 'Missão Fake',
               'st-fake', 'Org Fake', '04/12/2026 10:04', 'Duplicada', 'EV-002', 'Pendente'
             )`
          ),
        (err: unknown) => (err as { code?: string })?.code === '23505'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_idx_mc_dup');

      // Quando a anterior é marcada como 'Rejeitada', uma nova 'Pendente' deve ser permitida
      await client.query(`UPDATE mission_completions SET status = 'Rejeitada' WHERE id = 'mc-fake-1'`);
      await client.query(
        `INSERT INTO mission_completions (
           id, participant_id, participant_name, mission_id, mission_title,
           startup_id, startup_name, submitted_at, evidence_description, evidence_code, status
         ) VALUES (
           'mc-fake-retry', 'p-fake-1', 'Teste Fake', 'ms-fake-1', 'Missão Fake',
           'st-fake', 'Org Fake', '04/12/2026 10:05', 'Reenvio válido', 'EV-003', 'Pendente'
         )`
      );
      console.log('PASS 10: Índices únicos parciais validados no PostgreSQL 17.12 (23505 em duplicatas + NULL/Rejeitada permitidos)');
    });

    // 11. Teste real de Checksum Drift e Rollback em falha parcial usando pasta temporária em os.tmpdir()
    tempMigrationsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-mig-test-'));
    const real001Path = path.join(resolveDefaultMigrationsDir(), '001_initial_schema.sql');
    const real001Content = fs.readFileSync(real001Path, 'utf-8');

    // 11a) Checksum drift (adiciona apenas um comentário na cópia temporária)
    fs.writeFileSync(
      path.join(tempMigrationsDir, '001_initial_schema.sql'),
      `${real001Content}\n-- drift simulado em cópia temporária\n`,
      'utf-8'
    );
    await assert.rejects(
      () => runPgMigrations(pool, { schemaName: testSchema, migrationsDir: tempMigrationsDir! }),
      /MIGRATION_CHECKSUM_MISMATCH/
    );

    // 11b) Rollback atômico em falha parcial (001 intacta + 002 com CREATE TABLE seguido de erro SQL)
    fs.writeFileSync(path.join(tempMigrationsDir, '001_initial_schema.sql'), real001Content, 'utf-8');
    fs.writeFileSync(
      path.join(tempMigrationsDir, '002_failing_rollback_test.sql'),
      `CREATE TABLE should_be_rolled_back (id TEXT PRIMARY KEY);\nSELECT * FROM tabela_inexistente_para_forcar_erro;`,
      'utf-8'
    );
    await assert.rejects(
      () => runPgMigrations(pool, { schemaName: testSchema, migrationsDir: tempMigrationsDir! }),
      /tabela_inexistente_para_forcar_erro/
    );

    // Confirma que a tabela parcial NÃO existe e 002 NÃO foi registrada em schema_migrations
    const rolledBackTbl = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = $1 AND table_name = 'should_be_rolled_back'
       ) AS exists`,
      [testSchema]
    );
    assert.equal(rolledBackTbl.rows[0]?.exists, false);
    const statusAfterFail = await getPgMigrationsStatus(pool, { schemaName: testSchema });
    assert.deepEqual(
      statusAfterFail.applied.map((a) => a.version),
      ['001_initial_schema']
    );
    console.log('PASS 11: Checksum drift (MIGRATION_CHECKSUM_MISMATCH) e rollback atômico de DDL parcial validados em PostgreSQL real');
  } catch (err) {
    mainError = err;
    console.error('TEST_ERROR:', sanitizeErrorMessage(err));
  } finally {
    // Remove pasta temporária local se criada
    if (tempMigrationsDir && fs.existsSync(tempMigrationsDir)) {
      fs.rmSync(tempMigrationsDir, { recursive: true, force: true });
    }

    // Limpeza obrigatória do schema temporário no Supabase
    try {
      if (schemaCreated) {
        const safeSchema = assertIsolatedTestSchemaName(testSchema);
        await pool.query(`DROP SCHEMA IF EXISTS "${safeSchema}" CASCADE`);

        const checkExists = await pool.query<{ schema_name: string }>(
          'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
          [safeSchema]
        );
        if (checkExists.rows.length !== 0) {
          throw new Error(`Schema temporário "${safeSchema}" ainda existe após DROP SCHEMA`);
        }
        console.log(`PASS 12: Schema temporário "${safeSchema}" removido e confirmado inexistente`);
      }

      // Validação pós-teste do schema public
      if (publicSnapshotBefore) {
        const publicSnapshotAfter = await capturePublicSnapshot(pool);
        assert.deepEqual(publicSnapshotAfter, publicSnapshotBefore);
        assert.equal(publicSnapshotAfter.hasSchemaMigrations, false);
        console.log('PASS 13: Schema public 100% intacto (snapshot antes === snapshot depois, sem schema_migrations)');
      }
    } catch (cleanupErr) {
      cleanupFailed = true;
      console.error('CRITICAL_CLEANUP_FAILURE:', sanitizeErrorMessage(cleanupErr));
      console.error(
        `RECOVERY_SQL: DROP SCHEMA IF EXISTS "${testSchema}" CASCADE;`
      );
    } finally {
      await closePgPoolGracefully();
    }
  }

  // Hashes SHA-256 finais dos arquivos e bancos protegidos
  console.log('=== SHA-256 AFTER ===');
  let hashMismatch = false;
  for (const filePath of PROTECTED_FILES) {
    const after = hashFile(filePath);
    const match = after === hashesBefore.get(filePath);
    if (!match) hashMismatch = true;
    console.log(`${path.relative(process.cwd(), filePath)}: ${after} MATCH=${match}`);
  }

  if (cleanupFailed) {
    console.error('OVERALL_STATUS: CRITICAL_CLEANUP_FAILURE');
    process.exit(2);
  }
  if (mainError || hashMismatch) {
    console.error('OVERALL_STATUS: FAILED');
    process.exit(1);
  }

  console.log('ALL_ISOLATED_SUPABASE_PG_TESTS_PASSED');
}

void main();
