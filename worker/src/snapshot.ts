/** Reads a SNAPSHOT row (built per data load by snapshots.ts), cached in the isolate. null if it's missing. */
import { cache } from "./cache";
import type { Ctx } from "./types";

export function snapshot<T>(c: Ctx, key: string): Promise<T | null> {
  return cache.get(`snap:${key}`, async () => {
    const row = await c.var.sql.first<{ json: string }>("SELECT json FROM SNAPSHOT WHERE key = ?", [key]);
    return row ? (JSON.parse(row.json) as T) : null;
  });
}
