export type DbDriver = 'sqlite' | 'postgres';

export const DEFAULT_DB_DRIVER: DbDriver = 'sqlite';

const ALLOWED_DB_DRIVERS: ReadonlySet<string> = new Set<DbDriver>(['sqlite', 'postgres']);

/**
 * Resolve o driver de persistência configurado via variável de ambiente `DB_DRIVER`.
 *
 * Regras:
 * - Quando `DB_DRIVER` não está definida ou está vazia, retorna `'sqlite'` (padrão seguro).
 * - Aceita exclusivamente `'sqlite'` ou `'postgres'` (case-insensitive, com trim).
 * - Falha explicitamente (`INVALID_DB_DRIVER`) se um valor desconhecido for informado,
 *   evitando fallback silencioso em caso de erro de digitação em produção.
 */
export function resolveDbDriver(env: NodeJS.ProcessEnv = process.env): DbDriver {
  const raw = env.DB_DRIVER;
  if (raw === undefined || raw === null || raw.trim() === '') {
    return DEFAULT_DB_DRIVER;
  }

  const normalized = raw.trim().toLowerCase();
  if (ALLOWED_DB_DRIVERS.has(normalized)) {
    return normalized as DbDriver;
  }

  const err = new Error(
    `[DB_DRIVER] Valor inválido "${raw}". Valores suportados: "sqlite" (padrão) ou "postgres".`
  ) as Error & { code?: string };
  err.code = 'INVALID_DB_DRIVER';
  throw err;
}

export function isSqliteDriver(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveDbDriver(env) === 'sqlite';
}

export function isPostgresDriver(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveDbDriver(env) === 'postgres';
}
