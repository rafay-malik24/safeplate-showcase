/**
 * Data-wide answers, built once per data load (scripts/d1-build.ts) and stored in SNAPSHOT as the API's JSON,
 * so the Worker never scans inspection history for them. Ported from the MySQL procedures (git tag course-final,
 * db/schema/05_procedures.sql): sp_city_insights, sp_neighborhood_insights, sp_recovery, sp_risk_distribution,
 * v_neighborhood_summary and v_violation_type_usage. Each is checked against its shared/ schema before storing.
 *
 *   city                       CityInsight (12 months before the as-of date; also feeds /meta)
 *   insights:neighborhoods     { items: NeighborhoodInsight[], city }
 *   recovery:<kind>:<hood|all> { summary, rows } (rows: up to 100, cards are added live)
 *   risk:city, risk:hood:<id>  RiskScope ("how it compares")
 *   neighborhoods              { items: NeighborhoodListItem[] }
 *   violation-types            { items: ViolationType[] } (the 40 most cited in 12 months)
 */
import {
  CityInsight,
  NeighborhoodInsight,
  NeighborhoodListItem,
  RecoverySummary,
  RiskScope,
  ViolationType,
  type MonthlyResults,
  type ResultCategory,
  type Severity,
  type ViolationCount,
} from "@safeplate/shared";
import { z } from "zod";
import { asOfDate } from "./derive";
import { dateDiff, dayStart, isoDate, minusMonths, monthStart, plusDays } from "./dates";
import type { Row, Sql } from "./sql";

const num = (v: unknown) => (v == null ? 0 : Number(v));
const rate = (part: unknown, whole: unknown) => (num(whole) > 0 ? num(part) / num(whole) : null);
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Median the MySQL way: the mean of the middle one or two values, rounded (null for none). */
export function median(sorted: number[]): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  const a = sorted[Math.floor((n + 1) / 2) - 1]!;
  const b = sorted[Math.ceil((n + 1) / 2) - 1]!;
  return Math.round((a + b) / 2);
}

const toMonth = (r: Row): MonthlyResults => ({ month: String(r.month), inspections: num(r.inspections), passed: num(r.passed), failed: num(r.failed) });
const toViolationCount = (r: Row): ViolationCount => ({
  code: String(r.code),
  description: String(r.description),
  plain: r.plain == null ? null : String(r.plain),
  severity: num(r.severity) as Severity,
  category: String(r.category),
  citations: num(r.citations),
});

interface Windows {
  asOf: string;
  end: string; // the whole as-of day
  from12: string;
  from24: string;
  months: string; // first day of the month 11 months back
}

const windows = (asOf: string): Windows => ({
  asOf,
  end: dayStart(plusDays(asOf, 1)),
  from12: dayStart(minusMonths(asOf, 12)),
  from24: dayStart(minusMonths(asOf, 24)),
  months: monthStart(asOf, 11),
});

const DECISIVE = "rt.category <> 'other'";
const CITED = "(iv.status = 'Fail' OR iv.status IS NULL)";

async function cityInsight(sql: Sql, w: Windows): Promise<CityInsight> {
  const head = await sql.first(
    `SELECT COUNT(*) AS inspections, COALESCE(SUM(rt.category = 'pass'), 0) AS passed,
            COALESCE(SUM(rt.category = 'conditional'), 0) AS conditional,
            COALESCE(SUM(rt.category IN ('fail', 'closed')), 0) AS failed
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     JOIN ESTABLISHMENT e ON e.license_no = i.license_no
     WHERE i.inspected_at > ? AND i.inspected_at < ? AND ${DECISIVE}`,
    [w.from12, w.end],
  );
  const prev = await sql.first(
    `SELECT SUM(rt.category = 'pass') AS passed, COUNT(*) AS n
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     JOIN ESTABLISHMENT e ON e.license_no = i.license_no
     WHERE i.inspected_at > ? AND i.inspected_at <= ? AND ${DECISIVE}`,
    [w.from24, w.from12],
  );
  const critical = await sql.first(
    `SELECT COUNT(*) AS n FROM INSPECTION i
     JOIN INSPECTION_VIOLATION iv ON iv.inspection_id = i.inspection_id
     JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
     JOIN ESTABLISHMENT e ON e.license_no = i.license_no
     WHERE i.inspected_at > ? AND i.inspected_at < ? AND vt.severity = 3 AND ${CITED}`,
    [w.from12, w.end],
  );
  const places = await sql.first(
    `SELECT COUNT(*) AS establishments, COUNT(DISTINCT neighborhood_id) AS neighborhoods
     FROM ESTABLISHMENT WHERE license_status = 'Active'`,
  );
  const months = await sql.all(
    `SELECT substr(i.inspected_at, 1, 7) AS month, COUNT(*) AS inspections, SUM(rt.category = 'pass') AS passed,
            SUM(rt.category IN ('fail', 'closed')) AS failed
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     JOIN ESTABLISHMENT e ON e.license_no = i.license_no
     WHERE i.inspected_at >= ? AND i.inspected_at < ? AND ${DECISIVE}
     GROUP BY month ORDER BY month`,
    [w.months, w.end],
  );
  const top = await sql.all(
    `SELECT vt.violation_code AS code, vt.description, vt.plain_description AS plain, vt.severity, vt.category,
            COUNT(*) AS citations
     FROM INSPECTION i
     JOIN INSPECTION_VIOLATION iv ON iv.inspection_id = i.inspection_id
     JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
     JOIN ESTABLISHMENT e ON e.license_no = i.license_no
     WHERE i.inspected_at > ? AND i.inspected_at < ? AND ${CITED}
     GROUP BY vt.violation_code ORDER BY citations DESC, vt.violation_code LIMIT 8`,
    [w.from12, w.end],
  );
  return CityInsight.parse({
    periodStart: plusDays(minusMonths(w.asOf, 12), 1),
    periodEnd: w.asOf,
    inspections: num(head?.inspections),
    passRate: rate(head?.passed, head?.inspections) ?? 0,
    establishments: num(places?.establishments),
    neighborhoods: num(places?.neighborhoods),
    passed: num(head?.passed),
    conditional: num(head?.conditional),
    failed: num(head?.failed),
    passRatePrevYear: rate(prev?.passed, prev?.n),
    criticalCitations: num(critical?.n),
    months: months.map(toMonth),
    topViolations: top.map(toViolationCount),
  });
}

async function neighborhoodInsights(sql: Sql, w: Windows): Promise<NeighborhoodInsight[]> {
  const hoods = await sql.all<{ id: number; name: string; establishments: number; average_risk: number | null }>(
    `SELECT n.neighborhood_id AS id, n.name,
            (SELECT COUNT(*) FROM ESTABLISHMENT x WHERE x.neighborhood_id = n.neighborhood_id AND x.license_status = 'Active') AS establishments,
            (SELECT AVG(x.risk_score) FROM ESTABLISHMENT x
             WHERE x.neighborhood_id = n.neighborhood_id AND x.license_status = 'Active' AND x.risk_score IS NOT NULL) AS average_risk
     FROM NEIGHBORHOOD n ORDER BY n.name`,
  );
  const cur = new Map(
    (await sql.all(
      `SELECT e.neighborhood_id AS id, COUNT(*) AS inspections, SUM(rt.category = 'pass') AS passed,
              SUM(rt.category IN ('fail', 'closed')) AS failed
       FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
       JOIN ESTABLISHMENT e ON e.license_no = i.license_no
       WHERE i.inspected_at > ? AND i.inspected_at < ? AND ${DECISIVE} AND e.neighborhood_id IS NOT NULL
       GROUP BY e.neighborhood_id`,
      [w.from12, w.end],
    )).map((r) => [num(r.id), r]),
  );
  const prev = new Map(
    (await sql.all(
      `SELECT e.neighborhood_id AS id, SUM(rt.category = 'pass') AS passed, COUNT(*) AS n
       FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
       JOIN ESTABLISHMENT e ON e.license_no = i.license_no
       WHERE i.inspected_at > ? AND i.inspected_at <= ? AND ${DECISIVE} AND e.neighborhood_id IS NOT NULL
       GROUP BY e.neighborhood_id`,
      [w.from24, w.from12],
    )).map((r) => [num(r.id), rate(r.passed, r.n)]),
  );
  const months = new Map<number, MonthlyResults[]>();
  for (const r of await sql.all(
    `SELECT e.neighborhood_id AS id, substr(i.inspected_at, 1, 7) AS month, COUNT(*) AS inspections,
            SUM(rt.category = 'pass') AS passed, SUM(rt.category IN ('fail', 'closed')) AS failed
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     JOIN ESTABLISHMENT e ON e.license_no = i.license_no
     WHERE i.inspected_at >= ? AND i.inspected_at < ? AND ${DECISIVE} AND e.neighborhood_id IS NOT NULL
     GROUP BY e.neighborhood_id, month ORDER BY e.neighborhood_id, month`,
    [w.months, w.end],
  )) {
    const id = num(r.id);
    months.set(id, [...(months.get(id) ?? []), toMonth(r)]);
  }
  const top = new Map<number, ViolationCount[]>();
  for (const r of await sql.all(
    `SELECT id, code, description, plain, severity, category, citations FROM (
       SELECT e.neighborhood_id AS id, vt.violation_code AS code, vt.description, vt.plain_description AS plain,
              vt.severity, vt.category, COUNT(*) AS citations,
              ROW_NUMBER() OVER (PARTITION BY e.neighborhood_id ORDER BY COUNT(*) DESC, vt.violation_code) AS rn
       FROM INSPECTION i
       JOIN INSPECTION_VIOLATION iv ON iv.inspection_id = i.inspection_id
       JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
       JOIN ESTABLISHMENT e ON e.license_no = i.license_no
       WHERE i.inspected_at > ? AND i.inspected_at < ? AND ${CITED} AND e.neighborhood_id IS NOT NULL
       GROUP BY e.neighborhood_id, vt.violation_code
     ) WHERE rn <= 5 ORDER BY id, rn`,
    [w.from12, w.end],
  )) {
    const id = num(r.id);
    top.set(id, [...(top.get(id) ?? []), toViolationCount(r)]);
  }
  return hoods.map((h) => {
    const c = cur.get(h.id);
    return NeighborhoodInsight.parse({
      neighborhood: { id: h.id, name: h.name },
      establishments: num(h.establishments),
      failRate: rate(c?.failed, c?.inspections) ?? 0,
      averageRiskScore: h.average_risk == null ? null : round1(Number(h.average_risk)),
      inspections: num(c?.inspections),
      passed: num(c?.passed),
      conditional: 0,
      failed: num(c?.failed),
      passRatePrevYear: prev.get(h.id) ?? null,
      months: months.get(h.id) ?? [],
      topViolations: top.get(h.id) ?? [],
    });
  });
}

export interface RecoveryRowOut {
  licenseNo: string;
  businessName: string;
  inspectionId: number;
  failDate: string;
  nextPassDate: string | null;
  daysToRecover: number | null;
  isRepeatFailure: boolean;
}
export const RecoverySnapshot = z.object({
  summary: RecoverySummary,
  rows: z.array(
    z.object({
      licenseNo: z.string(),
      businessName: z.string(),
      inspectionId: z.number().int(),
      failDate: z.string(),
      nextPassDate: z.string().nullable(),
      daysToRecover: z.number().int().nullable(),
      isRepeatFailure: z.boolean(),
    }),
  ),
});
export type RecoverySnapshot = z.infer<typeof RecoverySnapshot>;
export const RECOVERY_KINDS = ["improved", "repeat", "all"] as const;
export const RECOVERY_ROWS = 100;

interface Fail {
  license_no: string;
  business_name: string;
  license_status: string;
  neighborhood_id: number | null;
  inspection_id: number;
  fail_at: string;
  next_pass_at: string | null;
  days: number | null;
  repeat: boolean;
}

/** v_recovery for fails after (as-of - 12 months): the next decisive result and the first pass after each. */
async function fails(sql: Sql, w: Windows): Promise<Fail[]> {
  const rows = await sql.all<{ license_no: string; inspection_id: number; inspected_at: string; category: ResultCategory }>(
    `SELECT i.license_no, i.inspection_id, i.inspected_at, rt.category
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     WHERE ${DECISIVE} AND i.license_no IN (
       SELECT DISTINCT f.license_no FROM INSPECTION f JOIN RESULT_TYPE rf ON rf.result_code = f.result_code
       WHERE rf.category IN ('fail', 'closed') AND f.inspected_at > ?)
     ORDER BY i.license_no, i.inspected_at`,
    [w.from12],
  );
  const places = new Map(
    (await sql.all<{ license_no: string; business_name: string; license_status: string; neighborhood_id: number | null }>(
      "SELECT license_no, business_name, license_status, neighborhood_id FROM ESTABLISHMENT",
    )).map((p) => [p.license_no, p]),
  );
  const out: Fail[] = [];
  let start = 0;
  while (start < rows.length) {
    let end = start;
    while (end < rows.length && rows[end]!.license_no === rows[start]!.license_no) end++;
    for (let k = start; k < end; k++) {
      const f = rows[k]!;
      if ((f.category !== "fail" && f.category !== "closed") || f.inspected_at <= w.from12) continue;
      const next = k + 1 < end ? rows[k + 1]! : null;
      let pass: (typeof rows)[number] | null = null;
      for (let j = k + 1; j < end; j++) if (rows[j]!.category === "pass") { pass = rows[j]!; break; }
      const p = places.get(f.license_no)!;
      out.push({
        license_no: f.license_no,
        business_name: p.business_name,
        license_status: p.license_status,
        neighborhood_id: p.neighborhood_id,
        inspection_id: f.inspection_id,
        fail_at: f.inspected_at,
        next_pass_at: pass?.inspected_at ?? null,
        days: pass ? dateDiff(pass.inspected_at, f.inspected_at) : null,
        repeat: next != null && (next.category === "fail" || next.category === "closed"),
      });
    }
    start = end;
  }
  return out;
}

const newestFirst = (a: Fail, b: Fail) => (a.fail_at < b.fail_at ? 1 : a.fail_at > b.fail_at ? -1 : b.inspection_id - a.inspection_id);

function recovery(all: Fail[], kind: (typeof RECOVERY_KINDS)[number], hoodId: number | null): RecoverySnapshot {
  const fs = all.filter((f) => hoodId == null || f.neighborhood_id === hoodId).sort(newestFirst);
  const placeRank = new Map<string, number>();
  const kindRank = new Map<string, number>();
  const ranked = fs.map((f) => {
    const pr = (placeRank.get(f.license_no) ?? 0) + 1;
    placeRank.set(f.license_no, pr);
    const kk = `${f.license_no}|${f.repeat}`;
    const kr = (kindRank.get(kk) ?? 0) + 1;
    kindRank.set(kk, kr);
    return { f, pr, kr };
  });
  const days = fs.flatMap((f) => (f.days == null ? [] : [f.days])).sort((a, b) => a - b);
  const summary = {
    failedInspections: fs.length,
    recoveredShare: fs.length ? fs.filter((f) => f.next_pass_at != null).length / fs.length : null,
    medianDaysToRecover: median(days),
    repeatPlaces: new Set(fs.filter((f) => f.repeat).map((f) => f.license_no)).size,
  };
  const rows = ranked
    .filter(({ f, pr, kr }) =>
      f.license_status === "Active" &&
      (kind === "all" || (kind === "improved" && pr === 1 && f.next_pass_at != null) || (kind === "repeat" && f.repeat && kr === 1)),
    )
    .slice(0, RECOVERY_ROWS)
    .map(({ f }) => ({
      licenseNo: f.license_no,
      businessName: f.business_name,
      inspectionId: f.inspection_id,
      failDate: isoDate(f.fail_at),
      nextPassDate: f.next_pass_at == null ? null : isoDate(f.next_pass_at),
      daysToRecover: f.days,
      isRepeatFailure: f.repeat,
    }));
  return RecoverySnapshot.parse({ summary, rows });
}

async function riskScopes(sql: Sql): Promise<[string, RiskScope][]> {
  const rows = await sql.all<{ license_no: string; business_name: string; risk_score: number; neighborhood_id: number | null }>(
    `SELECT license_no, business_name, risk_score, neighborhood_id FROM ESTABLISHMENT
     WHERE license_status = 'Active' AND risk_score IS NOT NULL ORDER BY risk_score, business_name COLLATE NOCASE, license_no`,
  );
  const hoods = await sql.all<{ id: number; name: string }>("SELECT neighborhood_id AS id, name FROM NEIGHBORHOOD ORDER BY neighborhood_id");
  const out: [string, RiskScope][] = [
    ["risk:city", RiskScope.parse({ scope: "city", label: "Boston", median: median(rows.map((r) => r.risk_score)), count: rows.length })],
  ];
  for (const h of hoods) {
    const mine = rows.filter((r) => r.neighborhood_id === h.id);
    out.push([
      `risk:hood:${h.id}`,
      RiskScope.parse({
        scope: "neighborhood",
        label: h.name,
        median: median(mine.map((r) => r.risk_score)),
        count: mine.length,
        points: mine.map((r) => ({ licenseNo: r.license_no, name: r.business_name, risk: r.risk_score })),
      }),
    ]);
  }
  return out;
}

async function neighborhoodList(sql: Sql) {
  const rows = await sql.all<Row>(
    `SELECT n.neighborhood_id AS id, n.name,
            (SELECT COUNT(*) FROM ESTABLISHMENT e WHERE e.neighborhood_id = n.neighborhood_id AND e.license_status = 'Active') AS places,
            (SELECT ROUND(AVG(e.latitude), 6) FROM ESTABLISHMENT e
             WHERE e.neighborhood_id = n.neighborhood_id AND e.license_status = 'Active' AND e.latitude IS NOT NULL) AS lat,
            (SELECT ROUND(AVG(e.longitude), 6) FROM ESTABLISHMENT e
             WHERE e.neighborhood_id = n.neighborhood_id AND e.license_status = 'Active' AND e.latitude IS NOT NULL) AS lng
     FROM NEIGHBORHOOD n ORDER BY n.name`,
  );
  const items = [];
  for (const r of rows) {
    const latest = await sql.first<Row>(
      `SELECT license_no, business_name, latest_code, latest_label, latest_category, latest_at FROM ESTABLISHMENT
       WHERE neighborhood_id = ? AND license_status = 'Active' AND latest_at IS NOT NULL
       ORDER BY latest_at DESC, license_no LIMIT 1`,
      [num(r.id)],
    );
    items.push(
      NeighborhoodListItem.parse({
        id: num(r.id),
        name: String(r.name),
        places: num(r.places),
        center: r.lat == null || r.lng == null ? null : { lat: Number(r.lat), lng: Number(r.lng) },
        latest: latest
          ? {
              licenseNo: String(latest.license_no),
              businessName: String(latest.business_name),
              result: {
                code: String(latest.latest_code),
                label: String(latest.latest_label ?? latest.latest_code),
                category: String(latest.latest_category ?? "other"),
                date: isoDate(String(latest.latest_at)),
              },
            }
          : null,
      }),
    );
  }
  return { items };
}

async function violationTypes(sql: Sql, w: Windows) {
  const rows = await sql.all(
    `SELECT vt.violation_code AS code, vt.description, vt.plain_description AS plain, vt.severity, vt.category, COUNT(*) AS citations
     FROM VIOLATION_TYPE vt
     JOIN INSPECTION_VIOLATION iv ON iv.violation_code = vt.violation_code AND ${CITED}
     JOIN INSPECTION i ON i.inspection_id = iv.inspection_id
     WHERE i.inspected_at > ?
     GROUP BY vt.violation_code ORDER BY citations DESC, vt.violation_code LIMIT 40`,
    [w.from12],
  );
  return {
    items: rows.map((r) =>
      ViolationType.parse({ code: r.code, description: r.description, plain: r.plain ?? null, severity: num(r.severity), category: r.category }),
    ),
  };
}

/** Every snapshot for the loaded data: [key, value] pairs ready for SNAPSHOT. */
export async function buildSnapshots(sql: Sql): Promise<[string, unknown][]> {
  const w = windows(await asOfDate(sql));
  const city = await cityInsight(sql, w);
  const out: [string, unknown][] = [
    ["city", city],
    ["insights:neighborhoods", { items: await neighborhoodInsights(sql, w), city }],
    ["neighborhoods", await neighborhoodList(sql)],
    ["violation-types", await violationTypes(sql, w)],
    ...(await riskScopes(sql)),
  ];
  const allFails = await fails(sql, w);
  const hoods = (await sql.all<{ id: number }>("SELECT neighborhood_id AS id FROM NEIGHBORHOOD")).map((h) => h.id);
  for (const kind of RECOVERY_KINDS) {
    out.push([`recovery:${kind}:all`, recovery(allFails, kind, null)]);
    for (const id of hoods) out.push([`recovery:${kind}:${id}`, recovery(allFails, kind, id)]);
  }
  return out;
}
