import { resolveDbDriver } from '../../db/dbDriver';
import { getPgPool } from '../../db/pgClient';
import { createPgParticipantsBootstrapRepository } from './participantsBootstrapRepository.pg';
import { createSqliteParticipantsBootstrapRepository } from './participantsBootstrapRepository.sqlite';
import type { ParticipantsBootstrapRepository } from './participantsBootstrapRepository.types';

export * from './participantsBootstrapRepository.types';

let cachedSqliteRepo: ParticipantsBootstrapRepository | null = null;
let cachedPgRepo: ParticipantsBootstrapRepository | null = null;

export function getParticipantsBootstrapRepository(
  env: NodeJS.ProcessEnv = process.env
): ParticipantsBootstrapRepository {
  const driver = resolveDbDriver(env);
  if (driver === 'postgres') {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgParticipantsBootstrapRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }

  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteParticipantsBootstrapRepository();
  }
  return cachedSqliteRepo;
}

export { createSqliteParticipantsBootstrapRepository, createPgParticipantsBootstrapRepository };
