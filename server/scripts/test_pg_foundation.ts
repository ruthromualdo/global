import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { createPgPoolConfig, resolvePgSslConfig } from '../db/pgClient';
import {
  computeMigrationChecksum,
  getPgMigrationsStatus,
  loadMigrationFiles,
  runPgMigrations,
} from '../db/migratePg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HISTORICAL_DB_PATH = path.resolve(__dirname, '../db/desafio_global.sqlite');
const DIA_DO_EX_DB_PATH = path.resolve(__dirname, '../db/dia_do_ex.sqlite');

function hashFileIfExists(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const histHashBefore = hashFileIfExists(HISTORICAL_DB_PATH);
const diaDoExHashBefore = hashFileIfExists(DIA_DO_EX_DB_PATH);

// 1. Política TLS segura: nunca usar rejectUnauthorized: false como padrão
{
  const defaultSsl = resolvePgSslConfig({});
  assert.notEqual(defaultSsl, false);
  assert.equal(typeof defaultSsl, 'object');
  assert.equal(defaultSsl !== false && defaultSsl.rejectUnauthorized, true);

  const requireSsl = resolvePgSslConfig({ DATABASE_SSL: 'require' });
  assert.equal(requireSsl !== false && requireSsl.rejectUnauthorized, true);

  const disabledSsl = resolvePgSslConfig({ DATABASE_SSL: 'disable' });
  assert.equal(disabledSsl, false);

  const explicitRelax = resolvePgSslConfig({
    DATABASE_SSL: 'require',
    DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
  });
  assert.equal(explicitRelax !== false && explicitRelax.rejectUnauthorized, false);
  console.log('PASS 1: Política TLS segura (rejectUnauthorized=true por padrão, sem bypass implícito)');
}

// 2. Configuração do pool pg para Supabase Session Pooler
{
  assert.throws(() => createPgPoolConfig({}), /DATABASE_URL/);

  const cfg = createPgPoolConfig({
    DATABASE_URL: 'postgresql://postgres.ref:test@localhost:5432/postgres',
  });
  assert.equal(cfg.max, 5);
  assert.equal(cfg.idleTimeoutMillis, 30_000);
  assert.equal(cfg.connectionTimeoutMillis, 10_000);
  assert.equal(typeof cfg.ssl === 'object' && cfg.ssl !== null && cfg.ssl.rejectUnauthorized, true);
  console.log('PASS 2: Pool pg configurado com limites conservadores para Session Pooler');
}

// 3. Descoberta e checksum determinístico das migrations (LF vs CRLF)
const migrationFiles = loadMigrationFiles();
{
  assert.ok(migrationFiles.length >= 1, 'Deve existir ao menos a migration 001_initial_schema.sql');
  const first = migrationFiles[0];
  assert.equal(first.version, '001_initial_schema');
  assert.match(first.checksum, /^[a-f0-9]{64}$/);
  assert.equal(
    computeMigrationChecksum('SELECT 1;\r\nSELECT 2;'),
    computeMigrationChecksum('SELECT 1;\nSELECT 2;')
  );
  console.log('PASS 3: Descoberta ordenada e checksum SHA-256 determinístico OK');
}

// 4. Auditoria estrutural de 001_initial_schema.sql (15 tabelas, 4 colunas dinâmicas, BIGINT, índices parciais, triggers PL/pgSQL)
{
  const sql = migrationFiles[0].sql;

  const requiredTables = [
    'events',
    'participants',
    'auth_sessions',
    'startups',
    'missions',
    'participant_missions',
    'mission_completions',
    'mission_completion_files',
    'qr_codes',
    'qr_scans',
    'points_transactions',
    'winner_homologations',
    'daily_ranking_closures',
    'event_settings',
    'governance_plans',
  ];
  for (const tbl of requiredTables) {
    assert.match(
      sql,
      new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}\\b`, 'i'),
      `Tabela obrigatória ausente em 001_initial_schema.sql: ${tbl}`
    );
  }

  // 4 colunas dinâmicas descobertas na auditoria de database.ts
  for (const col of [
    'timer_minutes INTEGER',
    'default_mission_timer_minutes INTEGER NOT NULL DEFAULT 5',
    'duration_seconds INTEGER',
    'target_end_at_ms BIGINT',
  ]) {
    assert.ok(sql.includes(col), `Coluna dinâmica obrigatória ausente: ${col}`);
  }

  // Todos os timestamps Unix em ms devem ser BIGINT (zero INTEGER 32-bit)
  const bigintCols = [
    'created_at BIGINT NOT NULL',
    'expires_at BIGINT NOT NULL',
    'unlocked_at_ms BIGINT',
    'started_at_ms BIGINT',
    'submitted_at_ms BIGINT',
    'completed_at_ms BIGINT',
    'target_end_at_ms BIGINT',
    'created_at_ms BIGINT',
    'homologated_at_ms BIGINT NOT NULL',
    'scheduled_close_at_ms BIGINT NOT NULL',
    'closed_at_ms BIGINT',
    'winner_last_mission_completed_at_ms BIGINT',
  ];
  for (const col of bigintCols) {
    assert.ok(sql.includes(col), `Coluna de timestamp em ms deve ser BIGINT: ${col}`);
  }

  // Índices parciais críticos
  for (const idx of [
    'idx_points_tx_unique_event',
    'idx_points_tx_unique_reversal_evidence',
    'idx_mission_completions_sha256',
    'idx_mission_completions_active_unique',
    'idx_qr_scans_unique_participant',
  ]) {
    assert.ok(sql.includes(idx), `Índice obrigatório ausente: ${idx}`);
  }

  // Triggers PL/pgSQL de imutabilidade
  assert.ok(sql.includes("RAISE EXCEPTION 'DAILY_RANKING_ALREADY_CLOSED'"));
  assert.ok(sql.includes("RAISE EXCEPTION 'DAILY_RANKING_IMMUTABLE'"));

  // Zero sintaxe exclusiva de SQLite
  assert.doesNotMatch(sql, /\bPRAGMA\b/i);
  assert.doesNotMatch(sql, /\bINSERT OR IGNORE\b/i);
  assert.doesNotMatch(sql, /\bRAISE\s*\(\s*ABORT/i);
  assert.doesNotMatch(sql, /\browid\b/i);

  // Proteção de históricos auditáveis (I2): ON DELETE RESTRICT em mission_completions, mission_completion_files, qr_scans e points_transactions
  const extractTableBlock = (tableName: string): string => {
    const match = sql.match(
      new RegExp(`CREATE TABLE IF NOT EXISTS ${tableName}\\s*\\([\\s\\S]*?\\n\\);`, 'i')
    );
    assert.ok(match, `Bloco CREATE TABLE ausente para ${tableName}`);
    return match[0];
  };
  for (const auditTable of [
    'mission_completions',
    'mission_completion_files',
    'qr_scans',
    'points_transactions',
  ]) {
    const block = extractTableBlock(auditTable);
    assert.ok(
      block.includes('ON DELETE RESTRICT'),
      `${auditTable} deve usar ON DELETE RESTRICT para proteger históricos auditáveis`
    );
    assert.doesNotMatch(
      block,
      /ON DELETE CASCADE/i,
      `${auditTable} não deve usar ON DELETE CASCADE`
    );
  }

  console.log('PASS 4: Schema 001_initial_schema.sql validado (15 tabelas, BIGINT, índices parciais, triggers PL/pgSQL, ON DELETE RESTRICT e multi-evento)');
}

// 5. Teste unitário isolado de runPgMigrations: advisory lock, idempotência e detecção de checksum drift
async function runMockedMigrationTests() {
  const executedQueries: string[] = [];
  const appliedStore = new Map<string, string>();
  let released = 0;

  const fakeClient = {
    query: async (sql: string, params?: unknown[]) => {
      const trimmed = sql.trim();
      executedQueries.push(trimmed);

      if (trimmed.startsWith('SELECT version, checksum FROM schema_migrations')) {
        return {
          rows: Array.from(appliedStore.entries()).map(([version, checksum]) => ({
            version,
            checksum,
          })),
        };
      }
      if (trimmed.startsWith('INSERT INTO schema_migrations')) {
        const [version, checksum] = params as [string, string];
        appliedStore.set(version, checksum);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => {
      released += 1;
    },
  } as unknown as PoolClient;

  const fakePool = {
    connect: async () => fakeClient,
  } as unknown as Pool;

  // 1ª execução: aplica migrations ordenadas com pg_advisory_xact_lock
  const firstRun = await runPgMigrations(fakePool);
  assert.deepEqual(firstRun.applied, [
    '001_initial_schema',
    '002_multi_event_isolation',
    '003_enable_rls_security',
  ]);
  assert.deepEqual(firstRun.skipped, []);
  assert.ok(
    executedQueries.some((q) => q.includes('pg_advisory_xact_lock')),
    'Runner deve adquirir pg_advisory_xact_lock'
  );
  assert.equal(executedQueries[0], 'BEGIN');
  assert.equal(executedQueries[executedQueries.length - 1], 'COMMIT');

  // 2ª execução: idempotente (0 aplicadas, 3 ignoradas)
  const secondRun = await runPgMigrations(fakePool);
  assert.deepEqual(secondRun.applied, []);
  assert.deepEqual(secondRun.skipped, [
    '001_initial_schema',
    '002_multi_event_isolation',
    '003_enable_rls_security',
  ]);

  // 3ª execução com checksum adulterado -> deve lançar MIGRATION_CHECKSUM_MISMATCH e fazer ROLLBACK
  appliedStore.set('001_initial_schema', '0'.repeat(64));
  await assert.rejects(
    () => runPgMigrations(fakePool),
    /MIGRATION_CHECKSUM_MISMATCH/
  );
  assert.equal(executedQueries[executedQueries.length - 1], 'ROLLBACK');
  assert.equal(released, 3);
  console.log('PASS 5: runPgMigrations validado (pg_advisory_xact_lock, idempotência e proteção contra drift de checksum)');

  // Teste I1: reutilização da mesma conexão do pool em getPgMigrationsStatus (sucesso e erro) não vaza search_path
  let sessionSearchPath = 'public';
  let localSearchPath: string | null = null;
  let inTx = false;
  let forceNextSelectError = false;
  let statusReleases = 0;

  const reusableClient = {
    query: async (sql: string) => {
      const trimmed = sql.trim();
      if (trimmed === 'BEGIN READ ONLY' || trimmed === 'BEGIN') {
        inTx = true;
        localSearchPath = null;
        return { rows: [], rowCount: 0 };
      }
      if (trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
        inTx = false;
        localSearchPath = null;
        return { rows: [], rowCount: 0 };
      }
      const setLocalMatch = trimmed.match(/^SET LOCAL search_path TO "([^"]+)"$/);
      if (setLocalMatch) {
        assert.equal(inTx, true, 'SET LOCAL search_path deve ocorrer dentro de transação');
        localSearchPath = setLocalMatch[1];
        return { rows: [], rowCount: 0 };
      }
      const setSessionMatch = trimmed.match(/^SET search_path TO "([^"]+)"$/);
      if (setSessionMatch) {
        sessionSearchPath = setSessionMatch[1];
        return { rows: [], rowCount: 0 };
      }
      if (trimmed.includes('information_schema.tables')) {
        if (forceNextSelectError) {
          throw new Error('SIMULATED_STATUS_ERROR');
        }
        return { rows: [{ exists: true }] };
      }
      if (trimmed.startsWith('SELECT version, checksum, applied_at')) {
        return { rows: [] };
      }
      return { rows: [{ activeSearchPath: localSearchPath ?? sessionSearchPath }] };
    },
    release: () => {
      statusReleases += 1;
    },
  } as unknown as PoolClient;

  const reusablePool = {
    connect: async () => reusableClient,
  } as unknown as Pool;

  // 1) Chamada bem-sucedida com schemaName isolado
  await getPgMigrationsStatus(reusablePool, { schemaName: 'test_isolated_schema' });
  assert.equal(inTx, false);
  assert.equal(sessionSearchPath, 'public', 'search_path da sessão não pode vazar após COMMIT');
  const nextCheckOk = await reusableClient.query('SHOW search_path');
  assert.equal(nextCheckOk.rows[0].activeSearchPath, 'public');

  // 2) Chamada com erro no meio da consulta -> ROLLBACK e search_path preservado
  forceNextSelectError = true;
  await assert.rejects(
    () => getPgMigrationsStatus(reusablePool, { schemaName: 'test_error_schema' }),
    /SIMULATED_STATUS_ERROR/
  );
  assert.equal(inTx, false);
  assert.equal(sessionSearchPath, 'public', 'search_path da sessão não pode vazar após erro/ROLLBACK');
  const nextCheckErr = await reusableClient.query('SHOW search_path');
  assert.equal(nextCheckErr.rows[0].activeSearchPath, 'public');
  assert.equal(statusReleases, 2);
  console.log('PASS 6: getPgMigrationsStatus com SET LOCAL em BEGIN READ ONLY não vaza search_path ao reutilizar conexão do pool (sucesso e erro)');
}

await runMockedMigrationTests();

// 6. Integridade absoluta dos dois bancos SQLite locais
{
  const histHashAfter = hashFileIfExists(HISTORICAL_DB_PATH);
  const diaDoExHashAfter = hashFileIfExists(DIA_DO_EX_DB_PATH);
  assert.equal(histHashAfter, histHashBefore, 'desafio_global.sqlite jamais pode ser alterado');
  assert.equal(diaDoExHashAfter, diaDoExHashBefore, 'dia_do_ex.sqlite jamais pode ser alterado');
  console.log('PASS 7: Bancos SQLite locais 100% preservados (SHA-256 inalterados)');
}

console.log('ALL_PG_FOUNDATION_TESTS_PASSED');
