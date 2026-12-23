/** The worker's Sql interface over a node:sqlite database (the D1 build, the refresh and its tests). */
import type { DatabaseSync } from "node:sqlite";
import type { Param, Sql, Stmt } from "../src/data/sql";

export function nodeSql(db: DatabaseSync): Sql {
  const p = (params: Param[] = []) => params as (string | number | null)[];
  return {
    async all<T>(sql: string, params?: Param[]) {
      return db.prepare(sql).all(...p(params)) as T[];
    },
    async first<T>(sql: string, params?: Param[]) {
      return (db.prepare(sql).get(...p(params)) as T | undefined) ?? null;
    },
    async run(sql: string, params?: Param[]) {
      const r = db.prepare(sql).run(...p(params));
      return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
    },
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN");
      try {
        const cache = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
        for (const s of stmts) {
          let st = cache.get(s.sql);
          if (!st) cache.set(s.sql, (st = db.prepare(s.sql)));
          st.run(...p(s.params));
        }
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
