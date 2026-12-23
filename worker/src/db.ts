/** The data code's Sql interface over Cloudflare D1 (bound parameters only; a batch is one transaction). */
import type { Param, Sql, Stmt } from "./data/sql";

export function d1Sql(db: D1Database): Sql {
  const prep = (sql: string, params: Param[] = []) => db.prepare(sql).bind(...params);
  return {
    async all<T>(sql: string, params?: Param[]) {
      return (await prep(sql, params).all<T>()).results;
    },
    async first<T>(sql: string, params?: Param[]) {
      return (await prep(sql, params).first<T>()) ?? null;
    },
    async run(sql: string, params?: Param[]) {
      const r = await prep(sql, params).run();
      return { changes: r.meta.changes ?? 0, lastId: Number(r.meta.last_row_id ?? 0) };
    },
    async batch(stmts: Stmt[]) {
      if (stmts.length) await db.batch(stmts.map((s) => prep(s.sql, s.params)));
    },
  };
}
