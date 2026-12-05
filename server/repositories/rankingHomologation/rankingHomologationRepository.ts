import { resolveDbDriver } from '../../db/dbDriver';
import { getPgPool } from '../../db/pgClient';
import { createPgRankingHomologationRepository } from './rankingHomologationRepository.pg';
import { createSqliteRankingHomologationRepository } from './rankingHomologationRepository.sqlite';
import type { RankingHomologationRepository } from './rankingHomologationRepository.types';

export * from './rankingHomologationRepository.types';

let cachedSqliteRepo: RankingHomologationRepository | null = null;
let cachedPgRepo: RankingHomologationRepository | null = null;

/**
 * Seleciona o repositório de ranking, fechamento diário, homologações, desclassificação
 * e métricas exclusivamente pela variável `DB_DRIVER` (`sqlite` padrão).
 */
export function getRankingHomologationRepository(
  env: NodeJS.ProcessEnv = process.env
): RankingHomologationRepository {
  const driver = resolveDbDriver(env);
  if (driver === 'postgres') {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgRankingHomologationRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }

  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteRankingHomologationRepository();
  }
  return cachedSqliteRepo;
}

export { createSqliteRankingHomologationRepository, createPgRankingHomologationRepository };
