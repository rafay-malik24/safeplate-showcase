/**
 * City data refresh, the careful part: brings a live D1 database up to date with a fresh build of the City data
 * (data/build/safeplate.sqlite) without touching anything users made (accounts, follows, reviews, alerts,
 * sessions). scripts/d1-refresh.ts is the command around it.
 *
 * planRefresh() reads a small slice of the live database (chains, violation types, places, snapshots, and the
 * inspections of a recent window with a fingerprint of their violations), diffs it against the fresh build and
 * returns only the SQL needed. Rows are matched on natural keys (license, inspection time, chain name, violation
 * code, snapshot key), so the live database keeps its own row ids, and running a plan twice changes nothing.
 *
 * It never deletes a place or an inspection: a place missing from the new files is marked Inactive, an inspection
 * missing from them stays. New inspections go in through the alerts trigger, so followers of a place that fails
 * get their alert. It never writes app tables.
 *
 * Cost: a plan reads about 11k places, the window's ~5k inspections (and their ~15k violations) and ~100 snapshots
 * from the live database (well under a cent of D1 reads even past the included amount), and writes only rows that
 * changed. Guards stop a plan built from an older or truncated download, and any unexpectedly large change.
 */
import type { DatabaseSync } from "node:sqlite";

export type Row = Record<string, unknown>;

/** Read-only access to a database: one SQL text in (values already inlined with lit()), rows out. */
export interface Live {
  query<T = Row>(sql: string): Promise<T[]>;
}

export interface RefreshOptions {
  /** Inspections re-checked: those on or after (the older as-of date − windowDays). Default 120. */
  windowDays?: number;
  /** Go past the size guards (after reading the plan). */
  allowLarge?: boolean;
  /** Recorded in SETTING city_source: which files the build came from. */
  source?: string | null;
  /** Size guards (tests lower them). */
  maxNewInspections?: number;
  maxChangedPlaces?: number;
}

export interface RefreshSummary {
  liveAsOf: string | null;
  freshAsOf: string | null;
  windowFrom: string | null;
  chainsAdded: number;
  chainsRemoved: number;
  violationTypes: number;
  placesAdded: number;
  placesChanged: number;
  placesInactivated: number;
  inspectionsAdded: number;
  /** New inspections that are fails or closures: each one alerts the place's followers. */
  failsAdded: number;
  inspectionsChanged: number;
  violationSetsReplaced: number;
  /** Window inspections in the live database but not in the new files (left in place). */
  inspectionsOnlyLive: number;
  snapshotsChanged: number;
  snapshotsRemoved: number;
  statements: number;
  bytes: number;
}

export interface RefreshPlan {
  statements: string[];
  summary: RefreshSummary;
  /** Reasons not to apply this plan. Empty = safe to apply. */
  problems: string[];
}

/** D1 caps one statement at 100 KB. */
export const MAX_STATEMENT = 90_000;
const PAGE = 2_000;
const SNAPSHOT_PAGE = 50;
const LIST_CHUNK = 2_500;

/** A SQL literal. The refresh SQL is a file run by `wrangler d1 execute --file`, which takes no bound parameters. */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`can't write ${v} as SQL`);
    return String(v);
  }
  if (typeof v === "string") {
    if (v.includes("\u0000")) throw new Error("text with a NUL character");
    return "'" + v.replaceAll("'", "''") + "'";
  }
  throw new Error(`can't write a ${typeof v} as SQL`);
}

const norm = (v: unknown) => (v === undefined ? null : typeof v === "bigint" ? Number(v) : v);
const same = (a: unknown, b: unknown) => norm(a) === norm(b);
const differs = (a: Row, b: Row, cols: readonly string[]) => cols.some((c) => !same(a[c], b[c]));

function minusDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Multi-row statements (`head` + tuples + `tail`), each under MAX_STATEMENT. */
function chunked(head: string, tuples: string[], tail = ""): string[] {
  const out: string[] = [];
  let buf: string[] = [];
  let size = head.length + tail.length;
  for (const t of tuples) {
    if (buf.length && size + t.length + 2 > MAX_STATEMENT) {
      out.push(head + buf.join(", ") + tail);
      buf = [];
      size = head.length + tail.length;
    }
    buf.push(t);
    size += t.length + 2;
  }
  if (buf.length) out.push(head + buf.join(", ") + tail);
  return out;
}

/** `prefix json_each(list) suffix` statements over a list of keys. */
function forKeys(keys: string[], build: (jsonList: string) => string): string[] {
  const out: string[] = [];
  for (let i = 0; i < keys.length; i += LIST_CHUNK) out.push(build(lit(JSON.stringify(keys.slice(i, i + LIST_CHUNK)))));
  return out;
}

/** Keyset pages of one query until a short page. */
async function pages<T extends Row>(db: Live, sqlFor: (after: T | null) => string, size = PAGE): Promise<T[]> {
  const out: T[] = [];
  let after: T | null = null;
  for (;;) {
    const rows: T[] = await db.query<T>(sqlFor(after));
    out.push(...rows);
    if (rows.length < size) return out;
    after = rows[rows.length - 1]!;
  }
}

const byKey = <T extends Row>(rows: T[], key: (r: T) => string) => new Map(rows.map((r) => [key(r), r]));

// ---------- the queries (the same text runs on the live database and on the fresh build)

interface Basics extends Row {
  as_of: string | null;
  /** Rows in the inspections file of the latest load: a cut-short download has fewer. */
  source_rows: number | null;
  active: number;
}
const BASICS = `SELECT (SELECT as_of_date FROM DATA_LOAD ORDER BY load_id DESC LIMIT 1) AS as_of,
  (SELECT source_rows FROM DATA_LOAD ORDER BY load_id DESC LIMIT 1) AS source_rows,
  (SELECT COUNT(*) FROM ESTABLISHMENT WHERE license_status = 'Active') AS active`;

const VT_COLS = ["violation_code", "description", "severity", "category", "plain_description"] as const;
const vtSql = (after: Row | null) =>
  `SELECT ${VT_COLS.join(", ")} FROM VIOLATION_TYPE${after ? ` WHERE violation_code > ${lit(after.violation_code)}` : ""} ORDER BY violation_code LIMIT ${PAGE}`;

const chainSql = (after: Row | null) =>
  `SELECT chain_name FROM CHAIN${after ? ` WHERE chain_name > ${lit(after.chain_name)}` : ""} ORDER BY chain_name LIMIT ${PAGE}`;

/** Cited violations of one inspection as one comparable string (same text on both sides; ordered aggregate). */
const FINGERPRINT = `(SELECT COALESCE(group_concat(iv.violation_code || char(30) || COALESCE(iv.status, '') || char(30) ||
    COALESCE(iv.status_date, '') || char(30) || COALESCE(iv.comments, ''), char(31)
    ORDER BY iv.violation_code, iv.status, iv.status_date, iv.comments), '')
  FROM INSPECTION_VIOLATION iv WHERE iv.inspection_id = i.inspection_id)`;
const INSP_COLS = ["result_code", "violation_count", "critical_count"] as const;
const inspSql = (from: string) => (after: Row | null) =>
  `SELECT i.license_no, i.inspected_at, ${INSP_COLS.map((c) => "i." + c).join(", ")}, ${FINGERPRINT} AS fp
   FROM INSPECTION i WHERE i.inspected_at >= ${lit(from)}${
     after ? ` AND (i.inspected_at, i.license_no) > (${lit(after.inspected_at)}, ${lit(after.license_no)})` : ""
   } ORDER BY i.inspected_at, i.license_no LIMIT ${PAGE}`;

const snapSql = (after: Row | null) =>
  `SELECT key, json FROM SNAPSHOT${after ? ` WHERE key > ${lit(after.key)}` : ""} ORDER BY key LIMIT ${SNAPSHOT_PAGE}`;

// ---------- the plan

export async function planRefresh(fresh: DatabaseSync, live: Live, opts: RefreshOptions = {}): Promise<RefreshPlan> {
  const local: Live = { query: async <T>(sql: string) => fresh.prepare(sql).all() as T[] };
  const problems: string[] = [];
  const summary: RefreshSummary = {
    liveAsOf: null, freshAsOf: null, windowFrom: null, chainsAdded: 0, chainsRemoved: 0, violationTypes: 0,
    placesAdded: 0, placesChanged: 0, placesInactivated: 0, inspectionsAdded: 0, failsAdded: 0, inspectionsChanged: 0,
    violationSetsReplaced: 0, inspectionsOnlyLive: 0, snapshotsChanged: 0, snapshotsRemoved: 0, statements: 0, bytes: 0,
  };
  const done = (statements: string[]): RefreshPlan => {
    summary.statements = statements.length;
    summary.bytes = statements.reduce((n, s) => n + s.length + 2, 0);
    return { statements, summary, problems };
  };

  // ---- basics and the guards that make a plan unsafe to apply
  const [lb] = await live.query<Basics>(BASICS);
  const [fb] = await local.query<Basics>(BASICS);
  summary.liveAsOf = lb?.as_of ?? null;
  summary.freshAsOf = fb?.as_of ?? null;
  if (!lb?.as_of) problems.push("The live database has no City data yet. Do the first load instead (docs/DEPLOY.md).");
  if (!fb?.as_of) problems.push("The fresh build has no City data. Run npm run d1:build first.");
  if (!lb?.as_of || !fb?.as_of) return done([]);
  if (fb.as_of < lb.as_of) problems.push(`The new files run to ${fb.as_of}, older than the live data (${lb.as_of}).`);
  // A cut-short download: compared with the last load's file and the live active places, not with live row counts
  // (the live database keeps places and inspections the City drops, so its counts only grow).
  if (!opts.allowLarge && (fb.source_rows ?? 0) < (lb.source_rows ?? 0) * 0.98)
    problems.push(`The new inspections file has ${(fb.source_rows ?? 0).toLocaleString()} rows, fewer than 98% of the last load's ${(lb.source_rows ?? 0).toLocaleString()}. Was the download cut short? If the City really removed rows, rerun with --allow-large.`);
  if (!opts.allowLarge && fb.active < lb.active * 0.9)
    problems.push(`The new build has ${fb.active.toLocaleString()} active places, fewer than 90% of the live ${lb.active.toLocaleString()}. Was the licenses download cut short? If not, rerun with --allow-large.`);

  const chainsFirst: string[] = [];
  const vtypes: string[] = [];
  const places: string[] = [];
  const inspections: string[] = [];
  const violations: string[] = [];
  const latest: string[] = [];
  const snapshots: string[] = [];
  const cleanup: string[] = [];
  const last: string[] = [];

  // ---- chains, matched by name (the live ids stay, so /chains/:id links keep working)
  const liveChains = new Set((await pages(live, chainSql)).map((r) => String(r.chain_name)));
  const freshChains = new Set((await pages(local, chainSql)).map((r) => String(r.chain_name)));
  const chainsAdded = [...freshChains].filter((n) => !liveChains.has(n));
  const chainsRemoved = [...liveChains].filter((n) => !freshChains.has(n));
  summary.chainsAdded = chainsAdded.length;
  summary.chainsRemoved = chainsRemoved.length;
  chainsFirst.push(...chunked("INSERT INTO CHAIN (chain_name) VALUES ", chainsAdded.map((n) => `(${lit(n)})`), " ON CONFLICT (chain_name) DO NOTHING"));
  cleanup.push(...forKeys(chainsRemoved, (list) => `DELETE FROM CHAIN WHERE chain_name IN (SELECT value FROM json_each(${list}))`));

  // ---- violation types
  const liveVt = byKey(await pages(live, vtSql), (r) => String(r.violation_code));
  const vtChanged = (await pages(local, vtSql)).filter((r) => {
    const l = liveVt.get(String(r.violation_code));
    return !l || differs(r, l, VT_COLS);
  });
  summary.violationTypes = vtChanged.length;
  vtypes.push(
    ...chunked(
      `INSERT INTO VIOLATION_TYPE (${VT_COLS.join(", ")}) VALUES `,
      vtChanged.map((r) => `(${VT_COLS.map((c) => lit(r[c])).join(", ")})`),
      ` ON CONFLICT (violation_code) DO UPDATE SET ${VT_COLS.slice(1).map((c) => `${c} = excluded.${c}`).join(", ")}`,
    ),
  );

  // ---- places: every column except latest_inspection_id (an id, re-pointed below) and chain_id (by chain name)
  const cols = (fresh.prepare("PRAGMA table_info(ESTABLISHMENT)").all() as { name: string }[])
    .map((c) => c.name)
    .filter((c) => c !== "latest_inspection_id" && c !== "chain_id");
  const estSql = (after: Row | null) =>
    `SELECT ${cols.map((c) => "e." + c).join(", ")}, c.chain_name FROM ESTABLISHMENT e LEFT JOIN CHAIN c ON c.chain_id = e.chain_id${
      after ? ` WHERE e.license_no > ${lit(after.license_no)}` : ""
    } ORDER BY e.license_no LIMIT ${PAGE}`;
  const livePlaces = byKey(await pages(live, estSql), (r) => String(r.license_no));
  const freshPlaces = await pages(local, estSql);
  const freshKeys = new Set(freshPlaces.map((r) => String(r.license_no)));
  const cmp = [...cols, "chain_name"];
  const placeChanges = freshPlaces.filter((r) => {
    const l = livePlaces.get(String(r.license_no));
    if (!l) summary.placesAdded += 1;
    return !l || differs(r, l, cmp);
  });
  summary.placesChanged = placeChanges.length - summary.placesAdded;
  const insCols = [...cols, "chain_id"];
  places.push(
    ...chunked(
      `INSERT INTO ESTABLISHMENT (${insCols.join(", ")}) VALUES `,
      placeChanges.map(
        (r) =>
          `(${cols.map((c) => lit(r[c])).join(", ")}, ${
            r.chain_name == null ? "NULL" : `(SELECT chain_id FROM CHAIN WHERE chain_name = ${lit(r.chain_name)})`
          })`,
      ),
      ` ON CONFLICT (license_no) DO UPDATE SET ${insCols.filter((c) => c !== "license_no").map((c) => `${c} = excluded.${c}`).join(", ")}`,
    ),
  );
  const gone = [...livePlaces.values()].filter((r) => !freshKeys.has(String(r.license_no)) && r.license_status === "Active");
  summary.placesInactivated = gone.length;
  places.push(
    ...forKeys(
      gone.map((r) => String(r.license_no)),
      (list) => `UPDATE ESTABLISHMENT SET license_status = 'Inactive' WHERE license_status = 'Active' AND license_no IN (SELECT value FROM json_each(${list}))`,
    ),
  );
  latest.push(
    ...forKeys(
      placeChanges.map((r) => String(r.license_no)),
      (list) =>
        `UPDATE ESTABLISHMENT SET latest_inspection_id = (SELECT i.inspection_id FROM INSPECTION i
           WHERE i.license_no = ESTABLISHMENT.license_no AND i.inspected_at = ESTABLISHMENT.latest_at)
         WHERE license_no IN (SELECT value FROM json_each(${list}))`,
    ),
  );

  // ---- inspections in the window (the City adds new ones and sometimes corrects recent ones)
  const from = minusDays(lb.as_of < fb.as_of ? lb.as_of : fb.as_of, opts.windowDays ?? 120);
  summary.windowFrom = from;
  const ik = (r: Row) => `${r.license_no}|${r.inspected_at}`;
  const liveInsp = byKey(await pages(live, inspSql(from)), ik);
  const freshInsp = await pages(local, inspSql(from));
  const freshInspKeys = new Set(freshInsp.map(ik));
  summary.inspectionsOnlyLive = [...liveInsp.keys()].filter((k) => !freshInspKeys.has(k)).length;
  const category = new Map(
    (fresh.prepare("SELECT result_code, category FROM RESULT_TYPE").all() as { result_code: string; category: string }[]).map((r) => [r.result_code, r.category]),
  );
  const upserts: Row[] = [];
  const replaceViolations: Row[] = [];
  for (const r of freshInsp) {
    const l = liveInsp.get(ik(r));
    if (!l) {
      summary.inspectionsAdded += 1;
      if (["fail", "closed"].includes(category.get(String(r.result_code)) ?? "")) summary.failsAdded += 1;
      upserts.push(r);
      if (r.fp) replaceViolations.push(r);
      continue;
    }
    if (differs(r, l, INSP_COLS)) {
      summary.inspectionsChanged += 1;
      upserts.push(r);
    }
    if (!same(r.fp, l.fp)) {
      summary.violationSetsReplaced += 1;
      replaceViolations.push(r);
      violations.push(
        `DELETE FROM INSPECTION_VIOLATION WHERE inspection_id = (SELECT inspection_id FROM INSPECTION WHERE license_no = ${lit(r.license_no)} AND inspected_at = ${lit(r.inspected_at)})`,
      );
    }
  }
  inspections.push(
    ...chunked(
      "INSERT INTO INSPECTION (license_no, inspected_at, result_code, violation_count, critical_count) VALUES ",
      upserts.map((r) => `(${[r.license_no, r.inspected_at, ...INSP_COLS.map((c) => r[c])].map(lit).join(", ")})`),
      ` ON CONFLICT (license_no, inspected_at) DO UPDATE SET ${INSP_COLS.map((c) => `${c} = excluded.${c}`).join(", ")}`,
    ),
  );
  const ivOf = fresh.prepare(
    `SELECT iv.violation_code, iv.status, iv.status_date, iv.comments
     FROM INSPECTION_VIOLATION iv JOIN INSPECTION i ON i.inspection_id = iv.inspection_id
     WHERE i.license_no = ? AND i.inspected_at = ? ORDER BY iv.inspection_violation_id`,
  );
  for (const r of replaceViolations) {
    const rows = ivOf.all(String(r.license_no), String(r.inspected_at)) as Row[];
    const tail = `) AS v WHERE i.license_no = ${lit(r.license_no)} AND i.inspected_at = ${lit(r.inspected_at)}`;
    violations.push(
      ...chunked(
        "INSERT INTO INSPECTION_VIOLATION (inspection_id, violation_code, status, status_date, comments) " +
          "SELECT i.inspection_id, v.column1, v.column2, v.column3, v.column4 FROM INSPECTION i, (VALUES ",
        rows.map((v) => `(${[v.violation_code, v.status, v.status_date, v.comments].map(lit).join(", ")})`),
        tail,
      ),
    );
  }

  // ---- snapshots (data-wide answers), by key
  const liveSnaps = byKey(await pages(live, snapSql, SNAPSHOT_PAGE), (r) => String(r.key));
  const freshSnaps = await pages(local, snapSql, SNAPSHOT_PAGE);
  const freshSnapKeys = new Set(freshSnaps.map((r) => String(r.key)));
  for (const r of freshSnaps) {
    if (same(r.json, liveSnaps.get(String(r.key))?.json)) continue;
    summary.snapshotsChanged += 1;
    const s = `INSERT INTO SNAPSHOT (key, json) VALUES (${lit(r.key)}, ${lit(r.json)}) ON CONFLICT (key) DO UPDATE SET json = excluded.json, built_at = excluded.built_at`;
    if (s.length > MAX_STATEMENT) problems.push(`Snapshot ${String(r.key)} is ${s.length.toLocaleString()} bytes, over D1's statement limit.`);
    snapshots.push(s);
  }
  const snapsGone = [...liveSnaps.keys()].filter((k) => !freshSnapKeys.has(k));
  summary.snapshotsRemoved = snapsGone.length;
  snapshots.push(...forKeys(snapsGone, (list) => `DELETE FROM SNAPSHOT WHERE key IN (SELECT value FROM json_each(${list}))`));

  // ---- size guards
  if (!opts.allowLarge) {
    const maxNew = opts.maxNewInspections ?? 10_000;
    const maxPlaces = opts.maxChangedPlaces ?? 6_000;
    if (summary.inspectionsAdded > maxNew)
      problems.push(`${summary.inspectionsAdded.toLocaleString()} new inspections is more than the ${maxNew.toLocaleString()} expected. Check the summary, then rerun with --allow-large.`);
    if (placeChanges.length > maxPlaces)
      problems.push(`${placeChanges.length.toLocaleString()} changed places is more than the ${maxPlaces.toLocaleString()} expected. Check the summary, then rerun with --allow-large.`);
  }

  // ---- the load record (the as-of date every time window counts back from) and where the files came from
  const data = [...chainsFirst, ...vtypes, ...places, ...inspections, ...violations, ...latest, ...snapshots, ...cleanup];
  if (data.length || fb.as_of !== lb.as_of) {
    const dl = fresh.prepare("SELECT as_of_date, source_rows, rejected_rows FROM DATA_LOAD ORDER BY load_id DESC LIMIT 1").get() as Row;
    last.push(`INSERT INTO DATA_LOAD (as_of_date, source_rows, rejected_rows) VALUES (${[dl.as_of_date, dl.source_rows, dl.rejected_rows].map(lit).join(", ")})`);
  }
  if (last.length && opts.source)
    last.push(`INSERT INTO SETTING (key, value) VALUES ('city_source', ${lit(opts.source)}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
  return done([...data, ...last]);
}
