import assert from 'node:assert/strict';
import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import { asyncHandler } from '../http/asyncHandler';
import {
  DEFAULT_DB_DRIVER,
  isPostgresDriver,
  isSqliteDriver,
  resolveDbDriver,
} from '../db/dbDriver';
import {
  getPgErrorCode,
  getPgErrorConstraint,
  isPgFkViolation,
  isPgUniqueViolation,
  parseJsonField,
  PG_ERROR_CODE_FK_VIOLATION,
  PG_ERROR_CODE_UNIQUE_VIOLATION,
  type PgClientLike,
  type PgPoolLike,
  toBool,
  toSafeNumber,
  withPgTransaction,
} from '../db/pgHelpers';

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

interface MockTxHarness {
  pool: PgPoolLike;
  executedSql: string[];
  connectCount: number;
  releaseCount: number;
}

function createMockPgPool(options?: {
  failOnQuery?: (sql: string) => Error | null;
}): MockTxHarness {
  const executedSql: string[] = [];
  let connectCount = 0;
  let releaseCount = 0;

  const client: PgClientLike = {
    async query<R extends QueryResultRow = QueryResultRow>(
      text: string,
      _values?: unknown[]
    ): Promise<QueryResult<R>> {
      executedSql.push(text);
      const err = options?.failOnQuery?.(text);
      if (err) {
        throw err;
      }
      return {
        command: text.split(/\s+/)[0] || '',
        rowCount: 0,
        oid: 0,
        rows: [],
        fields: [],
      };
    },
    release(): void {
      releaseCount += 1;
    },
  };

  const pool: PgPoolLike = {
    async connect(): Promise<PgClientLike> {
      connectCount += 1;
      return client;
    },
  };

  return {
    pool,
    executedSql,
    get connectCount() {
      return connectCount;
    },
    get releaseCount() {
      return releaseCount;
    },
  };
}

async function httpGetJson(
  port: number,
  pathname: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode || 0,
            body: JSON.parse(text) as Record<string, unknown>,
          });
        });
      }
    );
    req.on('error', reject);
  });
}

async function main(): Promise<void> {
  // 1. DB_DRIVER padrão e validações
  await runTest('resolveDbDriver mantém sqlite como padrão quando ausente ou vazio', () => {
    assert.equal(DEFAULT_DB_DRIVER, 'sqlite');
    assert.equal(resolveDbDriver({}), 'sqlite');
    assert.equal(resolveDbDriver({ DB_DRIVER: '' }), 'sqlite');
    assert.equal(resolveDbDriver({ DB_DRIVER: '   ' }), 'sqlite');
    assert.equal(isSqliteDriver({}), true);
    assert.equal(isPostgresDriver({}), false);
  });

  await runTest('resolveDbDriver aceita sqlite/postgres (case-insensitive) e rejeita valores inválidos', () => {
    assert.equal(resolveDbDriver({ DB_DRIVER: 'SQLITE' }), 'sqlite');
    assert.equal(resolveDbDriver({ DB_DRIVER: ' postgres ' }), 'postgres');
    assert.equal(isPostgresDriver({ DB_DRIVER: 'postgres' }), true);
    assert.equal(isSqliteDriver({ DB_DRIVER: 'postgres' }), false);

    assert.throws(
      () => resolveDbDriver({ DB_DRIVER: 'mysql' }),
      (err: unknown) => {
        const e = err as Error & { code?: string };
        return e.code === 'INVALID_DB_DRIVER' && e.message.includes('mysql');
      }
    );
  });

  // 2. asyncHandler (unitário + Express 4.21.2 real)
  await runTest('asyncHandler encaminha rejeições assíncronas e exceções síncronas no Express 4', async () => {
    const app = express();

    app.get(
      '/ok',
      asyncHandler(async (_req, res) => {
        await Promise.resolve();
        res.json({ ok: true });
      })
    );

    app.get(
      '/async-err',
      asyncHandler(async () => {
        await Promise.resolve();
        throw new Error('ASYNC_BOOM');
      })
    );

    app.get(
      '/sync-err',
      asyncHandler(() => {
        throw new Error('SYNC_BOOM');
      })
    );

    app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).json({ caught: err.message });
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');

      const okRes = await httpGetJson(addr.port, '/ok');
      assert.equal(okRes.status, 200);
      assert.deepEqual(okRes.body, { ok: true });

      const asyncErrRes = await httpGetJson(addr.port, '/async-err');
      assert.equal(asyncErrRes.status, 500);
      assert.deepEqual(asyncErrRes.body, { caught: 'ASYNC_BOOM' });

      const syncErrRes = await httpGetJson(addr.port, '/sync-err');
      assert.equal(syncErrRes.status, 500);
      assert.deepEqual(syncErrRes.body, { caught: 'SYNC_BOOM' });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  // 3. withPgTransaction — sucesso, opções, falhas e release obrigatório
  await runTest('withPgTransaction executa BEGIN -> callback -> COMMIT e libera conexão', async () => {
    const harness = createMockPgPool();
    const result = await withPgTransaction(harness.pool, async (client) => {
      await client.query('SELECT 1');
      return { saved: true };
    });

    assert.deepEqual(result, { saved: true });
    assert.deepEqual(harness.executedSql, ['BEGIN', 'SELECT 1', 'COMMIT']);
    assert.equal(harness.connectCount, 1);
    assert.equal(harness.releaseCount, 1);
  });

  await runTest('withPgTransaction suporta readOnly e isolationLevel', async () => {
    const harness = createMockPgPool();
    await withPgTransaction(
      harness.pool,
      async (client) => {
        await client.query('SELECT 2');
      },
      { readOnly: true, isolationLevel: 'REPEATABLE READ' }
    );

    assert.deepEqual(harness.executedSql, [
      'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
      'SELECT 2',
      'COMMIT',
    ]);
    assert.equal(harness.releaseCount, 1);
  });

  await runTest('withPgTransaction executa ROLLBACK e libera conexão quando o callback falha', async () => {
    const harness = createMockPgPool();

    await assert.rejects(
      () =>
        withPgTransaction(harness.pool, async (client) => {
          await client.query('INSERT INTO test VALUES (1)');
          throw new Error('CALLBACK_FAILURE');
        }),
      /CALLBACK_FAILURE/
    );

    assert.deepEqual(harness.executedSql, [
      'BEGIN',
      'INSERT INTO test VALUES (1)',
      'ROLLBACK',
    ]);
    assert.equal(harness.connectCount, 1);
    assert.equal(harness.releaseCount, 1);
  });

  await runTest('withPgTransaction executa ROLLBACK e libera conexão quando COMMIT falha', async () => {
    const harness = createMockPgPool({
      failOnQuery: (sql) => (sql === 'COMMIT' ? new Error('COMMIT_SERIALIZATION_FAILURE') : null),
    });

    await assert.rejects(
      () =>
        withPgTransaction(harness.pool, async (client) => {
          await client.query('UPDATE test SET x = 1');
        }),
      /COMMIT_SERIALIZATION_FAILURE/
    );

    assert.deepEqual(harness.executedSql, [
      'BEGIN',
      'UPDATE test SET x = 1',
      'COMMIT',
      'ROLLBACK',
    ]);
    assert.equal(harness.releaseCount, 1);
  });

  await runTest('withPgTransaction não chama ROLLBACK se BEGIN falhar, mas libera conexão', async () => {
    const harness = createMockPgPool({
      failOnQuery: (sql) => (sql === 'BEGIN' ? new Error('BEGIN_FAILED') : null),
    });

    await assert.rejects(
      () => withPgTransaction(harness.pool, async () => 'unreachable'),
      /BEGIN_FAILED/
    );

    assert.deepEqual(harness.executedSql, ['BEGIN']);
    assert.equal(harness.releaseCount, 1);
  });

  await runTest('withPgTransaction preserva o erro original e libera conexão mesmo se ROLLBACK falhar', async () => {
    const harness = createMockPgPool({
      failOnQuery: (sql) => (sql === 'ROLLBACK' ? new Error('ROLLBACK_SECONDARY_FAILURE') : null),
    });

    await assert.rejects(
      () =>
        withPgTransaction(harness.pool, async () => {
          throw new Error('PRIMARY_DOMAIN_ERROR');
        }),
      /PRIMARY_DOMAIN_ERROR/
    );

    assert.deepEqual(harness.executedSql, ['BEGIN', 'ROLLBACK']);
    assert.equal(harness.releaseCount, 1);
  });

  // 4. parseJsonField
  await runTest('parseJsonField suporta JSONB já parseado, string JSON do SQLite e fallbacks', () => {
    assert.deepEqual(parseJsonField<string[]>(['st-1', 'st-2'], []), ['st-1', 'st-2']);
    assert.deepEqual(parseJsonField<{ a: number }>({ a: 10 }, { a: 0 }), { a: 10 });
    assert.deepEqual(parseJsonField<string[]>('["st-1","st-2"]', []), ['st-1', 'st-2']);
    assert.deepEqual(parseJsonField<string[]>(null, []), []);
    assert.deepEqual(parseJsonField<string[]>(undefined, ['fallback']), ['fallback']);
    assert.deepEqual(parseJsonField<string[]>('   ', []), []);
    assert.deepEqual(parseJsonField<string[]>('{json-invalido', ['safe']), ['safe']);
  });

  // 5. toSafeNumber
  await runTest('toSafeNumber converte BIGINT/COUNT/SUM string do pg e trata valores inválidos', () => {
    assert.equal(toSafeNumber(42), 42);
    assert.equal(toSafeNumber('0'), 0);
    assert.equal(toSafeNumber('1796390018849'), 1796390018849);
    assert.equal(toSafeNumber(BigInt(1796390018849)), 1796390018849);
    assert.equal(toSafeNumber(' -25.5 '), -25.5);
    assert.equal(toSafeNumber(null, 5), 5);
    assert.equal(toSafeNumber(undefined, 7), 7);
    assert.equal(toSafeNumber('', 9), 9);
    assert.equal(toSafeNumber(Number.NaN, 1), 1);
    assert.equal(toSafeNumber(Number.POSITIVE_INFINITY, 2), 2);
    assert.equal(toSafeNumber(true, 0), 0);
  });

  // 6. toBool
  await runTest('toBool normaliza BOOLEAN (PG), 0/1 (SQLite) e strings', () => {
    assert.equal(toBool(true), true);
    assert.equal(toBool(false), false);
    assert.equal(toBool(1), true);
    assert.equal(toBool(0), false);
    assert.equal(toBool('true'), true);
    assert.equal(toBool('FALSE'), false);
    assert.equal(toBool('1'), true);
    assert.equal(toBool('0'), false);
    assert.equal(toBool('t'), true);
    assert.equal(toBool('f'), false);
    assert.equal(toBool(null, true), true);
    assert.equal(toBool(undefined, false), false);
    assert.equal(toBool('unknown', true), true);
  });

  // 7. isPgUniqueViolation & isPgFkViolation
  await runTest('isPgUniqueViolation e isPgFkViolation detectam 23505 e 23503 com e sem constraint', () => {
    const uniqueErr = Object.assign(new Error('duplicate key'), {
      code: PG_ERROR_CODE_UNIQUE_VIOLATION,
      constraint: 'participants_email_key',
    });
    const fkErr = Object.assign(new Error('violates foreign key'), {
      code: PG_ERROR_CODE_FK_VIOLATION,
      constraint: 'mission_completions_participant_id_fkey',
    });

    assert.equal(getPgErrorCode(uniqueErr), '23505');
    assert.equal(getPgErrorConstraint(uniqueErr), 'participants_email_key');
    assert.equal(isPgUniqueViolation(uniqueErr), true);
    assert.equal(isPgUniqueViolation(uniqueErr, 'participants_email_key'), true);
    assert.equal(isPgUniqueViolation(uniqueErr, 'other_constraint'), false);
    assert.equal(isPgFkViolation(uniqueErr), false);

    assert.equal(isPgFkViolation(fkErr), true);
    assert.equal(isPgFkViolation(fkErr, 'mission_completions_participant_id_fkey'), true);
    assert.equal(isPgFkViolation(fkErr, 'other_fk'), false);
    assert.equal(isPgUniqueViolation(fkErr), false);

    assert.equal(isPgUniqueViolation(null), false);
    assert.equal(isPgFkViolation(new Error('generic')), false);
  });

  console.log(`\nALL_PG_HELPER_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('TEST_PG_HELPERS_FAILED:', err);
  process.exit(1);
});
