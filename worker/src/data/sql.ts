/**
 * The one database interface the data code uses, with two implementations: Cloudflare D1 in the Worker
 * (src/db.ts) and node:sqlite in the build script (scripts/d1-build.ts). Values are always bound parameters (`?`);
 * no statement is ever built from user text. A list goes in as ONE parameter, JSON text, read with json_each
 * (D1 allows 100 bound parameters per statement).
 */

export type Param = string | number | null;
export type Row = Record<string, unknown>;

export interface Stmt {
  sql: string;
  params?: Param[];
}

export interface Sql {
  all<T = Row>(sql: string, params?: Param[]): Promise<T[]>;
  first<T = Row>(sql: string, params?: Param[]): Promise<T | null>;
  /** one write; `changes` = rows changed, `lastId` = the new row's id for an INSERT */
  run(sql: string, params?: Param[]): Promise<{ changes: number; lastId: number }>;
  /** several statements in one transaction (all or nothing) */
  batch(stmts: Stmt[]): Promise<void>;
}

/** A JSON list for `IN (SELECT value FROM json_each(?))`. */
export const list = (xs: readonly (string | number)[]) => JSON.stringify(xs);
