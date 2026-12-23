/**
 * Test harness: a real local D1 (wrangler getPlatformProxy, in memory) with d1/schema.sql + lookups and a small
 * fixture, derived and snapshotted the same way scripts/d1-build.ts does it. Requests go straight to the Hono app
 * with an env whose secrets are test values (never the developer's .dev.vars).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
import app from "../src/app";
import { cache } from "../src/cache";
import { deriveInspections, derivePlaces } from "../src/data/derive";
import { buildSnapshots } from "../src/data/snapshots";
import { d1Sql } from "../src/db";
import type { Bindings } from "../src/env";

export const ORIGIN = "http://localhost:5173";
export const ADMIN = "admin@example.test";

/** Splits a .sql file into statements (a trigger's BEGIN … END; stays one statement). */
export function splitSql(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let inTrigger = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/--.*$/, "").trimEnd();
    if (!line.trim()) continue;
    cur.push(line);
    if (/\bCREATE\s+TRIGGER\b/i.test(line)) inTrigger = true;
    const ends = line.endsWith(";") && (!inTrigger || /^\s*END;$/i.test(line));
    if (ends) {
      out.push(cur.join("\n"));
      cur = [];
      inTrigger = false;
    }
  }
  return out;
}

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8");

const FIXTURE = [
  "INSERT INTO CHAIN (chain_id, chain_name) VALUES (1, 'Test Chain')",
  "INSERT INTO VIOLATION_TYPE (violation_code, description, severity, category, plain_description) VALUES ('V-PEST', 'Controlling Pests', 3, 'pests', 'Pests seen.'), ('V-TEMP', 'Cold Holding', 2, 'temperature', 'Cold food too warm.')",
  `INSERT INTO ESTABLISHMENT (license_no, business_name, address, zip, latitude, longitude, license_category, license_status, neighborhood_id, chain_id, cuisine)
   VALUES ('L-1', 'Harbor Pizza', '1 Main St', '02108', 42.3601, -71.0589, 'FS', 'Active', 1, 1, 'Pizza'),
          ('L-2', 'Harbor Pizza', '9 Elm St', '02110', 42.3610, -71.0570, 'FS', 'Active', 1, 1, 'Pizza'),
          ('L-3', 'Quiet Noodle', '5 Oak St', '02115', 42.3420, -71.0900, 'FS', 'Active', 2, NULL, 'Noodles')`,
  `INSERT INTO INSPECTION (inspection_id, license_no, result_code, inspected_at) VALUES
     (1, 'L-1', 'HE_Pass', '2026-03-01 10:00:00'), (2, 'L-1', 'HE_Fail', '2026-06-01 10:00:00'),
     (3, 'L-2', 'HE_Pass', '2026-05-01 10:00:00'), (4, 'L-3', 'HE_Fail', '2025-12-01 10:00:00'), (5, 'L-3', 'HE_Pass', '2026-02-01 10:00:00')`,
  `INSERT INTO INSPECTION_VIOLATION (inspection_id, violation_code, status) VALUES
     (2, 'V-PEST', 'Fail'), (2, 'V-TEMP', 'Fail'), (4, 'V-TEMP', 'Fail')`,
  "INSERT INTO DATA_LOAD (as_of_date, source_rows) VALUES ('2026-11-02', 5)",
];

export interface Harness {
  env: Bindings;
  /** one request to the app; `cookies` is a jar shared across calls */
  req(path: string, init?: RequestInit & { jar?: Jar }): Promise<Response>;
  dispose(): Promise<void>;
}

export class Jar {
  readonly cookies = new Map<string, string>();
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  take(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const i = pair!.indexOf("=");
      const name = pair!.slice(0, i).trim();
      const value = pair!.slice(i + 1).trim();
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === "";
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}

export async function harness(overrides: Partial<Bindings> = {}): Promise<Harness> {
  const proxy = await getPlatformProxy<Bindings>({ configPath: join(import.meta.dirname, "..", "wrangler.jsonc"), persist: false, envFiles: [] });
  const DB = proxy.env.DB;
  for (const s of [...splitSql(read("d1/schema.sql")), ...splitSql(read("d1/lookups.sql")), ...FIXTURE]) await DB.prepare(s).run();
  const sql = d1Sql(DB);
  await deriveInspections(sql, { all: true });
  await derivePlaces(sql, { all: true });
  const snaps = await buildSnapshots(sql);
  await sql.batch(snaps.map(([key, value]) => ({ sql: "INSERT INTO SNAPSHOT (key, json) VALUES (?, ?)", params: [key, JSON.stringify(value)] })));

  const env: Bindings = {
    DB,
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    SESSION_SECRET: "t".repeat(24) + "-session-secret-for-tests",
    ADMIN_EMAILS: ADMIN,
    DEV_LOGIN: "1",
    ...overrides,
  };
  return {
    env,
    async req(path, init = {}) {
      cache.clear();
      const { jar, ...rest } = init;
      const headers = new Headers(rest.headers);
      if (jar?.cookies.size) headers.set("Cookie", jar.header());
      const res = await app.fetch(new Request(`http://localhost:5173/api/v1${path}`, { ...rest, headers, redirect: "manual" }), env);
      jar?.take(res);
      return res;
    },
    dispose: () => proxy.dispose(),
  };
}

/** Signs in through the local-only /auth/dev route and returns a jar holding the session + a CSRF token. */
export async function signIn(h: Harness, email: string, name = "Test Person") {
  const jar = new Jar();
  const res = await h.req(`/auth/dev?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`, { jar });
  if (res.status !== 302) throw new Error(`dev sign-in failed: ${res.status}`);
  const { token } = (await (await h.req("/auth/csrf", { jar })).json()) as { token: string };
  return { jar, token };
}

/** A state-changing JSON request the way the app sends it (same Origin + CSRF token). */
export function send(h: Harness, method: string, path: string, s: { jar: Jar; token: string }, body?: unknown) {
  return h.req(path, {
    method,
    jar: s.jar,
    headers: { Origin: ORIGIN, "X-CSRF-Token": s.token, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
