import '../env';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { closePgPoolGracefully, getPgPool } from './pgClient';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Chave determinística de 64 bits usada com pg_advisory_xact_lock para serializar migrations */
const MIGRATION_ADVISORY_LOCK_KEY = '739184620194751';

export interface MigrationFile {
  version: string;
  fileName: string;
  filePath: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigrationRecord {
  version: string;
  checksum: string;
  appliedAt: string;
}

export interface RunPgMigrationsOptions {
  migrationsDir?: string;
  /** Schema isolado opcional (ex.: 'test_foundation_xyz') para execução em testes sem tocar em public */
  schemaName?: string;
}

export interface RunPgMigrationsResult {
  applied: string[];
  skipped: string[];
  totalFiles: number;
}

export function resolveDefaultMigrationsDir(): string {
  const candidates = [
    path.join(__dirname, 'migrations'),
    path.resolve(process.cwd(), 'server/db/migrations'),
  ];
  return candidates.find((dir) => fs.existsSync(dir)) || candidates[0];
}

export function computeMigrationChecksum(sql: string): string {
  const normalized = sql.replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf-8').digest('hex');
}

export function loadMigrationFiles(
  migrationsDir: string = resolveDefaultMigrationsDir()
): MigrationFile[] {
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }

  const entries = fs
    .readdirSync(migrationsDir)
    .filter((file) => /^\d+_.+\.sql$/i.test(file))
    .sort((a, b) => a.localeCompare(b, 'en'));

  return entries.map((fileName) => {
    const filePath = path.join(migrationsDir, fileName);
    const sql = fs.readFileSync(filePath, 'utf-8');
    const version = fileName.replace(/\.sql$/i, '');
    return {
      version,
      fileName,
      filePath,
      sql,
      checksum: computeMigrationChecksum(sql),
    };
  });
}

function assertSafeSchemaName(schemaName: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inválido: "${schemaName}"`);
  }
  return schemaName;
}

async function ensureMigrationsTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

/**
 * Executa migrations SQL versionadas de forma idempotente e segura sob concorrência:
 * - Adquire `pg_advisory_xact_lock` dentro da transação (liberado automaticamente no COMMIT/ROLLBACK).
 * - Valida checksum SHA-256 de todas as migrations já aplicadas (bloqueia drift/adulteração).
 * - Aplica apenas migrations pendentes em ordem determinística.
 */
export async function runPgMigrations(
  pool: Pool,
  options: RunPgMigrationsOptions = {}
): Promise<RunPgMigrationsResult> {
  const files = loadMigrationFiles(options.migrationsDir);
  const client = await pool.connect();
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [MIGRATION_ADVISORY_LOCK_KEY]);

    if (options.schemaName) {
      const safeSchema = assertSafeSchemaName(options.schemaName);
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${safeSchema}"`);
      await client.query(`SET LOCAL search_path TO "${safeSchema}"`);
    }

    await ensureMigrationsTable(client);

    const existingRes = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations ORDER BY version ASC'
    );
    const existingMap = new Map(existingRes.rows.map((r) => [r.version, r.checksum]));

    for (const file of files) {
      const recordedChecksum = existingMap.get(file.version);
      if (recordedChecksum !== undefined) {
        if (recordedChecksum !== file.checksum) {
          throw new Error(
            `MIGRATION_CHECKSUM_MISMATCH: A migration "${file.version}" já foi aplicada com checksum ${recordedChecksum}, mas o arquivo atual possui ${file.checksum}. Crie uma nova migration em vez de editar arquivos já aplicados.`
          );
        }
        skipped.push(file.version);
        continue;
      }

      await client.query(file.sql);
      await client.query(
        'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
        [file.version, file.checksum]
      );
      applied.push(file.version);
    }

    await client.query('COMMIT');
    return { applied, skipped, totalFiles: files.length };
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

export async function getPgMigrationsStatus(
  pool: Pool,
  options: RunPgMigrationsOptions = {}
): Promise<{
  applied: AppliedMigrationRecord[];
  pending: string[];
}> {
  const files = loadMigrationFiles(options.migrationsDir);
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    if (options.schemaName) {
      const safeSchema = assertSafeSchemaName(options.schemaName);
      await client.query(`SET LOCAL search_path TO "${safeSchema}"`);
    }
    const tableCheck = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_name = 'schema_migrations'
      ) AS exists`
    );
    if (!tableCheck.rows[0]?.exists) {
      await client.query('COMMIT');
      return { applied: [], pending: files.map((f) => f.version) };
    }

    const res = await client.query<{ version: string; checksum: string; applied_at: string }>(
      'SELECT version, checksum, applied_at::text AS applied_at FROM schema_migrations ORDER BY version ASC'
    );
    await client.query('COMMIT');
    const appliedSet = new Set(res.rows.map((r) => r.version));
    return {
      applied: res.rows.map((r) => ({
        version: r.version,
        checksum: r.checksum,
        appliedAt: r.applied_at,
      })),
      pending: files.filter((f) => !appliedSet.has(f.version)).map((f) => f.version),
    };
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

// Execução direta via CLI:
// - Status somente leitura: npm run db:migrate:pg:status
// - Aplicar em schema isolado: npm run db:migrate:pg -- --schema=meu_schema_teste
// - Aplicar em produção (public): exige confirmação explícita --confirm-public-migration
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const args = process.argv.slice(2);
  const statusOnly = args.includes('--status');
  const confirmPublic =
    args.includes('--confirm-public-migration') ||
    process.env.ALLOW_PUBLIC_PG_MIGRATION === 'true';
  const schemaArg = args.find((a) => a.startsWith('--schema='))?.slice('--schema='.length);

  if (!statusOnly && (!schemaArg || schemaArg.toLowerCase() === 'public') && !confirmPublic) {
    console.error(
      '[PostgreSQL Migrations] Bloqueio de segurança: aplicação de migrations no schema "public" exige confirmação explícita.'
    );
    console.error(
      '  Para consultar status (somente leitura): npm run db:migrate:pg:status'
    );
    console.error(
      '  Para aplicar no schema "public" quando autorizado: npm run db:migrate:pg -- --confirm-public-migration'
    );
    process.exit(1);
  }

  const pool = getPgPool();
  const runPromise = statusOnly
    ? getPgMigrationsStatus(pool, schemaArg ? { schemaName: schemaArg } : {}).then((status) => {
        console.log(
          JSON.stringify(
            {
              schema: schemaArg || 'public',
              applied: status.applied,
              pending: status.pending,
            },
            null,
            2
          )
        );
      })
    : runPgMigrations(pool, schemaArg ? { schemaName: schemaArg } : {}).then((result) => {
        console.log(
          `[PostgreSQL Migrations] Concluído (schema=${schemaArg || 'public'}): ${result.applied.length} aplicada(s), ${result.skipped.length} já existente(s), total=${result.totalFiles}.`
        );
        if (result.applied.length > 0) {
          console.log('  Aplicadas:', result.applied.join(', '));
        }
      });

  runPromise
    .catch((err) => {
      console.error('[PostgreSQL Migrations] Erro:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closePgPoolGracefully();
    });
}
