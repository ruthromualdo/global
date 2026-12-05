import { resolveDbDriver } from '../../db/dbDriver';
import { getPgPool } from '../../db/pgClient';
import { createPgEvidenceValidationRepository } from './evidenceValidationRepository.pg';
import {
  createSqliteEvidenceValidationRepository,
  type SqliteEvidenceValidationRepositoryOptions,
} from './evidenceValidationRepository.sqlite';
import type { EvidenceValidationRepository } from './evidenceValidationRepository.types';

export * from './evidenceValidationRepository.types';

let cachedSqliteRepo: EvidenceValidationRepository | null = null;
let cachedPgRepo: EvidenceValidationRepository | null = null;

/**
 * Seleciona o repositório de evidências, validações, revisões e estornos
 * exclusivamente pela variável `DB_DRIVER` (`sqlite` padrão).
 */
export function getEvidenceValidationRepository(
  env: NodeJS.ProcessEnv = process.env,
  sqliteOptions?: SqliteEvidenceValidationRepositoryOptions
): EvidenceValidationRepository {
  const driver = resolveDbDriver(env);
  if (driver === 'postgres') {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgEvidenceValidationRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }

  if (sqliteOptions) {
    return createSqliteEvidenceValidationRepository(sqliteOptions);
  }
  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteEvidenceValidationRepository();
  }
  return cachedSqliteRepo;
}

export { createSqliteEvidenceValidationRepository, createPgEvidenceValidationRepository };
