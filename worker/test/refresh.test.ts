/**
 * The City data refresh (scripts/refresh-core.ts) on two node:sqlite databases built like the real ones: a "live"
 * database with users in it and a "fresh" build of newer City files. The plan is applied as one SQL script, the way
 * `wrangler d1 execute --file` sends it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { nodeSql } from "../scripts/node-sql";
import { type Live, lit, MAX_STATEMENT, planRefresh } from "../scripts/refresh-core";
import { deriveInspections, derivePlaces } from "../src/data/derive";
import { buildSnapshots } from "../src/data/snapshots";
import { splitSql } from "./setup";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8");
const SCHEMA = [...splitSql(read("d1/schema.sql")), ...splitSql(read("d1/lookups.sql"))];

interface City {
  asOf: string;
  sourceRows?: number;
  chains: string[];
  places: string[];
  inspections: string[];
  violations: string[];
}

// places: (license_no, business_name, address, zip, latitude, longitude, license_category, license_status, neighborhood_id, chain_id, cuisine)
const BASE: City = {
  asOf: "2026-11-02",
  chains: ["(1, 'Harbor Pizza')"],
  places: [
    "('L-1', 'Harbor Pizza', '1 Main St', '02108', 42.3601, -71.0589, 'FS', 'Active', 1, 1, 'Pizza')",
    "('L-2', 'Harbor Pizza', '9 Elm St', '02110', 42.361, -71.057, 'FS', 'Active', 1, 1, 'Pizza')",
    "('L-3', 'Quiet Noodle', '5 Oak St', '02115', 42.342, -71.09, 'FS', 'Active', 2, NULL, 'Noodles')",
  ],
  // (inspection_id, license_no, result_code, inspected_at)
  inspections: [
    "(1, 'L-1', 'HE_Pass', '2026-03-01 10:00:00')",
    "(2, 'L-1', 'HE_Fail', '2026-09-01 10:00:00')",
    "(3, 'L-2', 'HE_Pass', '2026-08-01 10:00:00')",
    "(4, 'L-3', 'HE_Fail', '2025-12-01 10:00:00')",
    "(5, 'L-3', 'HE_Pass', '2026-02-01 10:00:00')",
  ],
  // (inspection_id, violation_code, status, status_date)
  violations: ["(2, 'V-PEST', 'Fail', NULL)", "(2, 'V-TEMP', 'Fail', NULL)", "(4, 'V-TEMP', 'Fail', NULL)"],
};

/** A database the way d1-build makes one: schema, lookups, City rows (no alerts while loading), derive, snapshots. */
async function city(c: City): Promise<DatabaseSync> {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const s of SCHEMA) db.exec(s);
  db.exec(
    "INSERT INTO VIOLATION_TYPE (violation_code, description, severity, category, plain_description) VALUES " +
      "('V-PEST', 'Controlling Pests', 3, 'pests', 'Pests seen.'), ('V-TEMP', 'Cold Holding', 2, 'temperature', 'Cold food too warm.')",
  );
  if (c.chains.length) db.exec(`INSERT INTO CHAIN (chain_id, chain_name) VALUES ${c.chains.join(", ")}`);
  db.exec(
    "INSERT INTO ESTABLISHMENT (license_no, business_name, address, zip, latitude, longitude, license_category, license_status, " +
      `neighborhood_id, chain_id, cuisine) VALUES ${c.places.join(", ")}`,
  );
  db.exec("INSERT INTO SETTING (key, value) VALUES ('disable_alerts', '1')");
  db.exec(`INSERT INTO INSPECTION (inspection_id, license_no, result_code, inspected_at) VALUES ${c.inspections.join(", ")}`);
  if (c.violations.length)
    db.exec(`INSERT INTO INSPECTION_VIOLATION (inspection_id, violation_code, status, status_date) VALUES ${c.violations.join(", ")}`);
  db.exec("DELETE FROM SETTING WHERE key = 'disable_alerts'");
  db.exec(`INSERT INTO DATA_LOAD (as_of_date, source_rows) VALUES (${lit(c.asOf)}, ${c.sourceRows ?? 100})`);
  const sql = nodeSql(db);
  await deriveInspections(sql, { all: true });
  await derivePlaces(sql, { all: true });
  const snaps = await buildSnapshots(sql);
  await sql.batch(snaps.map(([key, value]) => ({ sql: "INSERT INTO SNAPSHOT (key, json) VALUES (?, ?)", params: [key, JSON.stringify(value)] })));
  return db;
}

const asLive = (db: DatabaseSync): Live => ({ query: async <T>(s: string) => db.prepare(s).all() as T[] });
const apply = (db: DatabaseSync, statements: string[]) => db.exec(statements.join(";\n") + ";");
const all = (db: DatabaseSync, s: string) => db.prepare(s).all();

/** The City data as natural keys only (no row ids), for comparing a live database with a build. */
function cityView(db: DatabaseSync, licenses: string[]) {
  const ls = lit(JSON.stringify(licenses));
  const cols = (all(db, "PRAGMA table_info(ESTABLISHMENT)") as { name: string }[])
    .map((c) => c.name)
    .filter((c) => c !== "latest_inspection_id" && c !== "chain_id");
  return {
    places: all(db, `SELECT ${cols.map((c) => "e." + c).join(", ")}, c.chain_name FROM ESTABLISHMENT e LEFT JOIN CHAIN c USING (chain_id)
                     WHERE e.license_no IN (SELECT value FROM json_each(${ls})) ORDER BY e.license_no`),
    inspections: all(db, `SELECT license_no, inspected_at, result_code, violation_count, critical_count FROM INSPECTION
                          WHERE license_no IN (SELECT value FROM json_each(${ls})) ORDER BY license_no, inspected_at`),
    violations: all(db, `SELECT i.license_no, i.inspected_at, iv.violation_code, iv.status, iv.status_date, iv.comments
                         FROM INSPECTION_VIOLATION iv JOIN INSPECTION i USING (inspection_id)
                         WHERE i.license_no IN (SELECT value FROM json_each(${ls})) ORDER BY 1, 2, 3, 4, 5, 6`),
    snapshots: all(db, "SELECT key, json FROM SNAPSHOT ORDER BY key"),
    asOf: all(db, "SELECT as_of_date FROM DATA_LOAD ORDER BY load_id DESC LIMIT 1"),
  };
}

describe("City data refresh", () => {
  it("has nothing to do when the live data matches the build", async () => {
    const plan = await planRefresh(await city(BASE), asLive(await city(BASE)));
    expect(plan.problems).toEqual([]);
    expect(plan.statements).toEqual([]);
  });

  it("adds new inspections and places, keeps users' rows and ids, alerts followers, and is idempotent", async () => {
    const live = await city(BASE);
    live.exec("INSERT INTO APP_USER (user_id, google_sub, name, email) VALUES (1, 'sub-1', 'Sam', 'sam@example.test')");
    live.exec("INSERT INTO FOLLOW (user_id, license_no) VALUES (1, 'L-3'), (1, 'L-1')");
    live.exec("INSERT INTO REVIEW (user_id, license_no, rating, body) VALUES (1, 'L-1', 4, 'Good slice.')");

    // Newer files: L-1 is gone, L-4 is new, a new chain, the build's own ids differ from the live ones,
    // and L-3 failed a new inspection.
    const fresh = await city({
      asOf: "2026-11-30",
      chains: ["(7, 'Noodle Bros')", "(9, 'Harbor Pizza')"],
      places: [
        "('L-2', 'Harbor Pizza', '9 Elm St', '02110', 42.361, -71.057, 'FS', 'Active', 1, 9, 'Pizza')",
        "('L-3', 'Quiet Noodle', '5 Oak St', '02115', 42.342, -71.09, 'FS', 'Active', 2, 7, 'Noodles')",
        "('L-4', 'Noodle Bros', '2 Pine St', '02116', 42.35, -71.07, 'FS', 'Active', 2, 7, 'Noodles')",
      ],
      inspections: [
        "(11, 'L-2', 'HE_Pass', '2026-08-01 10:00:00')",
        "(12, 'L-3', 'HE_Fail', '2025-12-01 10:00:00')",
        "(13, 'L-3', 'HE_Pass', '2026-02-01 10:00:00')",
        "(14, 'L-3', 'HE_Fail', '2026-11-20 09:00:00')",
        "(15, 'L-4', 'HE_Pass', '2026-11-25 09:00:00')",
      ],
      violations: ["(12, 'V-TEMP', 'Fail', NULL)", "(14, 'V-PEST', 'Fail', NULL)"],
    });

    const plan = await planRefresh(fresh, asLive(live), { source: '{"test":true}' });
    expect(plan.problems).toEqual([]);
    expect(plan.summary).toMatchObject({
      placesAdded: 1,
      placesInactivated: 1,
      inspectionsAdded: 2,
      failsAdded: 1,
      chainsAdded: 1,
      chainsRemoved: 0,
      inspectionsOnlyLive: 1, // L-1's September fail, which isn't in the new files: left alone
    });
    for (const s of plan.statements) expect(s.length).toBeLessThanOrEqual(MAX_STATEMENT);
    apply(live, plan.statements);

    // The live data now says what the build says, for every place in the build.
    const licenses = ["L-2", "L-3", "L-4"];
    expect(cityView(live, licenses)).toEqual(cityView(fresh, licenses));

    // Users' rows are untouched; the place that left the City files stays, marked inactive, with its history.
    expect(all(live, "SELECT license_no FROM FOLLOW ORDER BY license_no")).toEqual([{ license_no: "L-1" }, { license_no: "L-3" }]);
    expect(all(live, "SELECT COUNT(*) AS n FROM REVIEW")).toEqual([{ n: 1 }]);
    expect(all(live, "SELECT license_status, inspection_count FROM ESTABLISHMENT WHERE license_no = 'L-1'")).toEqual([
      { license_status: "Inactive", inspection_count: 2 },
    ]);
    expect(all(live, "SELECT COUNT(*) AS n FROM INSPECTION WHERE license_no = 'L-1'")).toEqual([{ n: 2 }]);

    // The follower of L-3 got exactly one alert, for the new fail.
    expect(
      all(live, "SELECT a.user_id, i.license_no, i.inspected_at FROM ALERT a JOIN INSPECTION i USING (inspection_id)"),
    ).toEqual([{ user_id: 1, license_no: "L-3", inspected_at: "2026-11-20 09:00:00" }]);

    // Live ids are kept (chain 1 is still Harbor Pizza) and stored ids point at live rows.
    expect(all(live, "SELECT chain_id FROM CHAIN WHERE chain_name = 'Harbor Pizza'")).toEqual([{ chain_id: 1 }]);
    expect(
      all(live, `SELECT e.latest_inspection_id = i.inspection_id AS ok FROM ESTABLISHMENT e
                 JOIN INSPECTION i ON i.license_no = e.license_no AND i.inspected_at = e.latest_at WHERE e.license_no IN ('L-2', 'L-3', 'L-4')`),
    ).toEqual([{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
    expect(all(live, "SELECT value FROM SETTING WHERE key = 'city_source'")).toEqual([{ value: '{"test":true}' }]);

    // Running the refresh again changes nothing.
    const again = await planRefresh(fresh, asLive(live));
    expect(again.problems).toEqual([]);
    expect(again.statements).toEqual([]);
  });

  it("replaces a recent inspection's violations when the City corrects them", async () => {
    const live = await city(BASE);
    const fresh = await city({ ...BASE, violations: ["(2, 'V-PEST', 'Fail', NULL)", "(2, 'V-TEMP', 'Pass', '2026-09-15')", "(4, 'V-TEMP', 'Fail', NULL)"] });
    const plan = await planRefresh(fresh, asLive(live));
    expect(plan.problems).toEqual([]);
    expect(plan.summary).toMatchObject({ violationSetsReplaced: 1, inspectionsChanged: 1, inspectionsAdded: 0 });
    apply(live, plan.statements);
    expect(cityView(live, ["L-1", "L-2", "L-3"])).toEqual(cityView(fresh, ["L-1", "L-2", "L-3"]));
    expect((await planRefresh(fresh, asLive(live))).statements).toEqual([]);
  });

  it("splits big changes into statements under D1's size limit", async () => {
    const many = Array.from({ length: 1_500 }, (_, i) => `('M-${i}', ${lit(`Place ${i} ${"x".repeat(180)}`)}, '${i} Long St', '02118', 42.34, -71.07, 'FS', 'Active', 1, NULL, NULL)`);
    const live = await city(BASE);
    const fresh = await city({ ...BASE, places: [...BASE.places, ...many] });
    const plan = await planRefresh(fresh, asLive(live));
    expect(plan.problems).toEqual([]);
    expect(plan.summary.placesAdded).toBe(1_500);
    expect(plan.statements.length).toBeGreaterThan(5);
    for (const s of plan.statements) expect(s.length).toBeLessThanOrEqual(MAX_STATEMENT);
    apply(live, plan.statements);
    expect(all(live, "SELECT COUNT(*) AS n FROM ESTABLISHMENT")).toEqual([{ n: 1_503 }]);
  });

  it("refuses to apply a build from older, truncated or missing data, or an unexpectedly large change", async () => {
    const live = await city(BASE);
    const older = await planRefresh(await city({ ...BASE, asOf: "2026-10-01" }), asLive(live));
    expect(older.problems.join(" ")).toMatch(/older than the live data/);

    const truncated = await planRefresh(await city({ ...BASE, sourceRows: 60 }), asLive(live));
    expect(truncated.problems.join(" ")).toMatch(/fewer than 98% of the last load/);
    const fewActive = await planRefresh(await city({ ...BASE, places: BASE.places.map((p, i) => (i ? p.replace("'Active'", "'Inactive'") : p)) }), asLive(live));
    expect(fewActive.problems.join(" ")).toMatch(/active places, fewer than 90%/);

    const empty = new DatabaseSync(":memory:");
    for (const s of SCHEMA) empty.exec(s);
    const first = await planRefresh(await city(BASE), asLive(empty));
    expect(first.problems.join(" ")).toMatch(/no City data yet/);
    expect(first.statements).toEqual([]);

    const newer = await city({ ...BASE, asOf: "2026-11-30", inspections: [...BASE.inspections, "(6, 'L-2', 'HE_Pass', '2026-11-20 09:00:00')"] });
    const large = await planRefresh(newer, asLive(live), { maxNewInspections: 0 });
    expect(large.problems.join(" ")).toMatch(/--allow-large/);
    expect((await planRefresh(newer, asLive(live), { maxNewInspections: 0, allowLarge: true })).problems).toEqual([]);
  });

  it("writes SQL literals safely", () => {
    expect(lit("O'Brien's")).toBe("'O''Brien''s'");
    expect(lit(null)).toBe("NULL");
    expect(lit(42.3601)).toBe("42.3601");
    expect(() => lit(Number.NaN)).toThrow();
    expect(() => lit("a\u0000b")).toThrow();
  });
});
