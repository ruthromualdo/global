import { resolveDbDriver } from '../../db/dbDriver';
import { getPgPool } from '../../db/pgClient';
import { createPgMissionEngineRepository } from './missionEngineRepository.pg';
import { createSqliteMissionEngineRepository } from './missionEngineRepository.sqlite';
import type { MissionEngineRepository } from './missionEngineRepository.types';

export * from './missionEngineRepository.types';

let cachedSqliteRepo: MissionEngineRepository | null = null;
let cachedPgRepo: MissionEngineRepository | null = null;

/**
 * Seleciona o repositório do motor administrativo de missões e timers (Etapa 3.4A)
 * exclusivamente pela variável `DB_DRIVER` (`sqlite` padrão).
 */
export function getMissionEngineRepository(
  env: NodeJS.ProcessEnv = process.env
): MissionEngineRepository {
  const driver = resolveDbDriver(env);
  if (driver === 'postgres') {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgMissionEngineRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }

  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteMissionEngineRepository();
  }
  return cachedSqliteRepo;
}

export { createSqliteMissionEngineRepository, createPgMissionEngineRepository };
