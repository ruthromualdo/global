import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

export const PG_ERROR_CODE_UNIQUE_VIOLATION = '23505';
export const PG_ERROR_CODE_FK_VIOLATION = '23503';

export interface PgClientLike {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<R>>;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
}

export interface PgTransactionOptions {
  /** Executa `BEGIN READ ONLY` para transações exclusivamente de leitura. */
  readOnly?: boolean;
  /** Nível de isolamento opcional (padrão do PostgreSQL: READ COMMITTED). */
  isolationLevel?: 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';
}

/**
 * Executa uma unidade de trabalho transacional em PostgreSQL com garantias estritas:
 * 1. Adquire um `PoolClient` exclusivo do pool (`pool.connect()`).
 * 2. Inicia a transação com `BEGIN` (respeitando opções de isolamento / somente leitura).
 * 3. Executa o callback assíncrono recebendo o mesmo `client`.
 * 4. Confirma com `COMMIT` em caso de sucesso.
 * 5. Executa `ROLLBACK` em caso de falha (preservando o erro original mesmo se o rollback falhar).
 * 6. Libera obrigatoriamente a conexão (`client.release()`) no bloco `finally`.
 *
 * IMPORTANTE: Nunca realize I/O pesado de disco/rede (ex.: gravação de arquivos de evidência)
 * dentro da transação para não reter conexões do Supabase Session Pooler (`max=5`).
 */
export async function withPgTransaction<T, C extends PgClientLike = PoolClient>(
  pool: Pick<Pool, 'connect'> | PgPoolLike,
  fn: (client: C) => Promise<T>,
  options: PgTransactionOptions = {}
): Promise<T> {
  const client = (await pool.connect()) as C;
  let transactionStarted = false;

  try {
    const clauses: string[] = [];
    if (options.isolationLevel) {
      clauses.push(`ISOLATION LEVEL ${options.isolationLevel}`);
    }
    if (options.readOnly) {
      clauses.push('READ ONLY');
    }
    const beginSql = clauses.length > 0 ? `BEGIN ${clauses.join(' ')}` : 'BEGIN';

    await client.query(beginSql);
    transactionStarted = true;

    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserva o erro original da operação caso o ROLLBACK também falhe (ex.: queda de conexão)
      }
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Normaliza campos JSON tanto vindos do SQLite (`TEXT` contendo JSON serializado)
 * quanto do PostgreSQL (`JSONB`, que o driver `pg` já entrega desserializado como objeto/array).
 *
 * Nunca lança `SyntaxError`: retorna `fallback` para `null`, `undefined`, string vazia
 * ou JSON malformado.
 */
export function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return fallback;
    }
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }

  if (typeof value === 'object') {
    return value as T;
  }

  return fallback;
}

/**
 * Converte valores numéricos de forma segura entre SQLite e PostgreSQL.
 *
 * No driver `pg`, colunas `BIGINT` (`int8`) e agregações `COUNT(*)` / `SUM(...)`
 * são retornadas como `string` (ex.: `"0"`, `"1796390018849"`). Este helper evita
 * comparações falsas (`"0" === 0`) e concatenações acidentais de string (`"10" + 5`).
 */
export function toSafeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'bigint') {
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : fallback;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return fallback;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

/**
 * Normaliza flags booleanas entre PostgreSQL (`BOOLEAN`: `true`/`false`)
 * e SQLite (`INTEGER`: `1`/`0`), além de representações textuais comuns (`'true'`, `'t'`, `'1'`).
 */
export function toBool(value: unknown, fallback = false): boolean {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value !== 0 : fallback;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 't' || normalized === 'yes') {
      return true;
    }
    if (normalized === 'false' || normalized === '0' || normalized === 'f' || normalized === 'no') {
      return false;
    }
    return fallback;
  }

  return fallback;
}

/**
 * Extrai o SQLSTATE (`code`) de um erro PostgreSQL (`DatabaseError`), se presente.
 */
export function getPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') {
    return null;
  }
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && code.trim() !== '' ? code.trim() : null;
}

/**
 * Extrai o nome da constraint (`constraint`) de um erro PostgreSQL, se presente.
 */
export function getPgErrorConstraint(err: unknown): string | null {
  if (!err || typeof err !== 'object') {
    return null;
  }
  const constraint = (err as { constraint?: unknown }).constraint;
  return typeof constraint === 'string' && constraint.trim() !== '' ? constraint.trim() : null;
}

/**
 * Verifica se o erro corresponde a uma violação de unicidade no PostgreSQL (`23505`).
 * Quando `constraintName` é informado, exige correspondência exata com `err.constraint`.
 */
export function isPgUniqueViolation(err: unknown, constraintName?: string): boolean {
  if (getPgErrorCode(err) !== PG_ERROR_CODE_UNIQUE_VIOLATION) {
    return false;
  }
  if (constraintName !== undefined) {
    return getPgErrorConstraint(err) === constraintName;
  }
  return true;
}

/**
 * Verifica se o erro corresponde a uma violação de integridade referencial no PostgreSQL (`23503`),
 * incluindo bloqueios por `ON DELETE RESTRICT` nas tabelas de auditoria.
 * Quando `constraintName` é informado, exige correspondência exata com `err.constraint`.
 */
export function isPgFkViolation(err: unknown, constraintName?: string): boolean {
  if (getPgErrorCode(err) !== PG_ERROR_CODE_FK_VIOLATION) {
    return false;
  }
  if (constraintName !== undefined) {
    return getPgErrorConstraint(err) === constraintName;
  }
  return true;
}
