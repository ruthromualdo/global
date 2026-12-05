import fs from 'node:fs';
import { Pool, PoolClient, PoolConfig } from 'pg';
import type { ConnectionOptions } from 'node:tls';

export interface PgClientEnv {
  DATABASE_URL?: string;
  DATABASE_SSL?: string;
  DATABASE_SSL_REJECT_UNAUTHORIZED?: string;
  DATABASE_SSL_CA?: string;
  DATABASE_SSL_CA_BASE64?: string;
  PG_POOL_MAX?: string;
  PG_IDLE_TIMEOUT_MS?: string;
  PG_CONNECTION_TIMEOUT_MS?: string;
  NODE_ENV?: string;
}

export interface PgHealthResult {
  ok: boolean;
  database: string;
  serverTimeIso: string;
  latencyMs: number;
}

/**
 * Resolve a configuração TLS/SSL para conexão PostgreSQL (Supabase Session Pooler).
 *
 * Regra de segurança obrigatória:
 * - Por padrão, quando TLS está habilitado, `rejectUnauthorized` é SEMPRE `true`.
 * - Nunca utiliza `rejectUnauthorized: false` como padrão.
 * - `DATABASE_SSL=disable` desativa TLS apenas para bancos locais de desenvolvimento.
 * - `DATABASE_SSL_CA` aceita tanto conteúdo PEM inline quanto caminho de arquivo .crt/.pem.
 */
export function resolvePgSslConfig(
  env: PgClientEnv = process.env
): false | ConnectionOptions {
  const mode = (env.DATABASE_SSL || 'require').trim().toLowerCase();

  if (mode === 'disable' || mode === 'false' || mode === 'off') {
    return false;
  }

  const rejectUnauthorized =
    (env.DATABASE_SSL_REJECT_UNAUTHORIZED || 'true').trim().toLowerCase() !== 'false';

  const sslOptions: ConnectionOptions = {
    rejectUnauthorized,
  };

  const rawCa = env.DATABASE_SSL_CA?.trim();
  const rawCaBase64 = env.DATABASE_SSL_CA_BASE64?.trim();
  if (rawCa) {
    if (rawCa.includes('-----BEGIN CERTIFICATE-----')) {
      sslOptions.ca = rawCa.replace(/\\n/g, '\n');
    } else if (fs.existsSync(rawCa)) {
      sslOptions.ca = fs.readFileSync(rawCa, 'utf-8');
    } else {
      throw new Error(
        `DATABASE_SSL_CA configurado com caminho inexistente ou PEM inválido: "${rawCa}".`
      );
    }
  } else if (rawCaBase64) {
    const decoded = Buffer.from(rawCaBase64, 'base64').toString('utf-8').trim();
    if (!decoded.includes('-----BEGIN CERTIFICATE-----')) {
      throw new Error(
        'DATABASE_SSL_CA_BASE64 inválido: o conteúdo decodificado não contém um certificado PEM.'
      );
    }
    sslOptions.ca = decoded;
  }

  return sslOptions;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Math.trunc(Number(raw));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

/**
 * Monta o `PoolConfig` otimizado para o Supabase Session Pooler (IPv4, porta 5432),
 * com limite conservador de conexões (`max` padrão = 5) e timeouts explícitos.
 */
export function createPgPoolConfig(env: PgClientEnv = process.env): PoolConfig {
  const connectionString = env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL não configurada. Defina a string de conexão do PostgreSQL (Session Pooler) nas variáveis de ambiente.'
    );
  }

  return {
    connectionString,
    ssl: resolvePgSslConfig(env),
    max: parsePositiveInt(env.PG_POOL_MAX, 5, 1, 50),
    idleTimeoutMillis: parsePositiveInt(env.PG_IDLE_TIMEOUT_MS, 30_000, 1_000, 300_000),
    connectionTimeoutMillis: parsePositiveInt(env.PG_CONNECTION_TIMEOUT_MS, 10_000, 1_000, 60_000),
    allowExitOnIdle: false,
  };
}

let sharedPool: Pool | null = null;

export function createPgPool(env: PgClientEnv = process.env): Pool {
  const pool = new Pool(createPgPoolConfig(env));
  pool.on('error', (err) => {
    console.error('[PostgreSQL] Erro inesperado em conexão ociosa do pool:', err.message);
  });
  return pool;
}

export function getPgPool(env: PgClientEnv = process.env): Pool {
  if (!sharedPool) {
    sharedPool = createPgPool(env);
  }
  return sharedPool;
}

/**
 * Executa um bloco dentro de uma transação PostgreSQL dedicada (`BEGIN` / `COMMIT` / `ROLLBACK`),
 * garantindo liberação segura da conexão do pool em `finally`.
 */
export async function withPgTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  pool: Pool = getPgPool()
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // conexão pode já ter sido encerrada pelo servidor
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function checkPgHealth(pool: Pool = getPgPool()): Promise<PgHealthResult> {
  const startedAt = Date.now();
  const { rows } = await pool.query<{ db: string; now: string }>(
    "SELECT current_database() AS db, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS now"
  );
  const row = rows[0];
  return {
    ok: true,
    database: row?.db || 'unknown',
    serverTimeIso: row?.now || new Date().toISOString(),
    latencyMs: Date.now() - startedAt,
  };
}

export async function closePgPoolGracefully(): Promise<{ closed: boolean }> {
  if (!sharedPool) {
    return { closed: true };
  }
  const poolToClose = sharedPool;
  sharedPool = null;
  try {
    await poolToClose.end();
    return { closed: true };
  } catch (err) {
    console.error('[PostgreSQL] Erro ao encerrar pool PostgreSQL:', err);
    return { closed: false };
  }
}
