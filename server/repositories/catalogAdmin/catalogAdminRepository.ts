import { resolveDbDriver } from '../../db/dbDriver';
import { getPgPool } from '../../db/pgClient';
import { createPgCatalogAdminRepository } from './catalogAdminRepository.pg';
import { createSqliteCatalogAdminRepository } from './catalogAdminRepository.sqlite';
import type { CatalogAdminRepository } from './catalogAdminRepository.types';

export * from './catalogAdminRepository.types';

let cachedSqliteRepo: CatalogAdminRepository | null = null;
let cachedPgRepo: CatalogAdminRepository | null = null;

/**
 * Seleciona o repositório de catálogo, configurações, startups, governança e usuários administrativos
 * exclusivamente pela variável `DB_DRIVER` (`sqlite` padrão).
 */
export function getCatalogAdminRepository(
  env: NodeJS.ProcessEnv = process.env
): CatalogAdminRepository {
  const driver = resolveDbDriver(env);
  if (driver === 'postgres') {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgCatalogAdminRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }

  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteCatalogAdminRepository();
  }
  return cachedSqliteRepo;
}

export { createSqliteCatalogAdminRepository, createPgCatalogAdminRepository };
