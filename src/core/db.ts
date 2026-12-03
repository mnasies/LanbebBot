// Runtime-agnostic async database client and Cloudflare D1 adapter.

export interface DbRunResult {
  lastRowId: number | null;
  changes: number;
}

export interface DbStatementSpec {
  sql: string;
  params?: unknown[];
}

export interface DbClient {
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<DbRunResult>;
  batch(statements: DbStatementSpec[]): Promise<DbRunResult[]>;
}

export interface D1Meta {
  last_row_id?: number;
  changes?: number;
}

export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<unknown>>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<D1Result<T>[]>;
}

function bindStatement(
  d1: D1DatabaseLike,
  sql: string,
  params?: unknown[]
): D1PreparedStatementLike {
  const stmt = d1.prepare(sql);
  return params && params.length > 0 ? stmt.bind(...params) : stmt;
}

function toRunResult(meta?: D1Meta): DbRunResult {
  return {
    lastRowId: meta?.last_row_id !== undefined ? Number(meta.last_row_id) : null,
    changes: meta?.changes !== undefined ? Number(meta.changes) : 0,
  };
}

/**
 * Wraps a Cloudflare D1Database binding in the async DbClient interface.
 */
export function createD1Db(d1: D1DatabaseLike): DbClient {
  return {
    async get<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<T | null> {
      const row = await bindStatement(d1, sql, params).first<T>();
      return row ?? null;
    },

    async all<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<T[]> {
      const res = await bindStatement(d1, sql, params).all<T>();
      return res.results ?? [];
    },

    async run(sql: string, params?: unknown[]): Promise<DbRunResult> {
      const res = await bindStatement(d1, sql, params).run();
      return toRunResult(res.meta);
    },

    async batch(statements: DbStatementSpec[]): Promise<DbRunResult[]> {
      if (statements.length === 0) return [];
      const prepared = statements.map((s) => bindStatement(d1, s.sql, s.params));
      const results = await d1.batch(prepared);
      return results.map((r) => toRunResult(r.meta));
    },
  };
}
