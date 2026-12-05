import { resolveDbDriver } from '../../db/dbDriver';
import { getPgPool } from '../../db/pgClient';
import { createPgAuthRepository } from './authRepository.pg';
import { createSqliteAuthRepository } from './authRepository.sqlite';
import type { AuthRepository } from './authRepository.types';

export * from './authRepository.types';

let cachedSqliteRepo: AuthRepository | null = null;
let cachedPgRepo: AuthRepository | null = null;

/**
 * Seleciona o repositório de autenticação exclusivamente com base na variável `DB_DRIVER`.
 * Mantém `sqlite` como padrão seguro enquanto o cutover para PostgreSQL não for ativado.
 */
export function getAuthRepository(env: NodeJS.ProcessEnv = process.env): AuthRepository {
  const driver = resolveDbDriver(env);
  if (driver === 'postgres') {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgAuthRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }

  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteAuthRepository();
  }
  return cachedSqliteRepo;
}

export { createSqliteAuthRepository, createPgAuthRepository };
