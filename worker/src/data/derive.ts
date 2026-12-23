/**
 * Derived values, computed once per data load (scripts/d1-build.ts, every place) and again for one place when
 * the admin demo adds an inspection. Ported from the MySQL views (git tag course-final, db/schema/04_views.sql):
 *
 *   INSPECTION.violation_count / critical_count   cited violations (status 'Fail' or none) at that visit
 *   ESTABLISHMENT.latest_*                         the latest decisive (pass / fail / closed) inspection
 *   ESTABLISHMENT.inspection_count, recent_json    decisive inspections, and the newest 5 as the API's JSON
 *   ESTABLISHMENT.risk_score                       SafePlate's estimate (formula below), NULL = no visits in 24 months
 *   ESTABLISHMENT.cited_cats                       violation categories cited in the 12 months before the as-of date
 *   ESTABLISHMENT.name_key / all_key               search normal form (text.ts)
 *
 * Risk, 0-100, lower is better, over inspections in the 24 months before the as-of date with recency
 * r = 1 - days_ago / 730.5 (clamped to 0..1; visits after the as-of date count as fully recent):
 *   V = sum over cited violations of w(severity) * r      w(1) = 1, w(2) = 3, w(3) = 5
 *   F = sum over failed or closed inspections of 8 * r
 *   R = 12 when there are 2+ failed or closed inspections in the window, else 0
 *   risk = round(100 * (1 - exp(-(V + F + R) / 40)))      (K = 40 calibrated on the Nov 2026 data)
 */
import type { LatestResult, ResultCategory } from "@safeplate/shared";
import { daysBetween, dayStart, isoDate, minusMonths } from "./dates";
import { list, type Param, type Sql, type Stmt } from "./sql";
import { keyOf } from "./text";

export type Scope = { all: true } | { licenseNos: string[] };

const where = (scope: Scope, col: string): { sql: string; params: Param[] } =>
  "all" in scope ? { sql: "1 = 1", params: [] } : { sql: `${col} IN (SELECT value FROM json_each(?))`, params: [list(scope.licenseNos)] };

export const RISK_K = 40;

export function riskScore(points: number, failures: number): number {
  return Math.min(100, Math.round(100 * (1 - Math.exp(-(points + (failures >= 2 ? 12 : 0)) / RISK_K))));
}

/** The date the loaded City data runs to (latest DATA_LOAD), or today before any load. */
export async function asOfDate(sql: Sql): Promise<string> {
  const r = await sql.first<{ as_of_date: string }>("SELECT as_of_date FROM DATA_LOAD ORDER BY load_id DESC LIMIT 1");
  return r?.as_of_date.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
}

/** Cited-violation counts per inspection. */
export async function deriveInspections(sql: Sql, scope: Scope): Promise<void> {
  const w = where(scope, "license_no");
  await sql.run(
    `UPDATE INSPECTION SET
       violation_count = (SELECT COUNT(*) FROM INSPECTION_VIOLATION iv
                          WHERE iv.inspection_id = INSPECTION.inspection_id AND (iv.status = 'Fail' OR iv.status IS NULL)),
       critical_count = (SELECT COUNT(*) FROM INSPECTION_VIOLATION iv
                         JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
                         WHERE iv.inspection_id = INSPECTION.inspection_id AND (iv.status = 'Fail' OR iv.status IS NULL)
                           AND vt.severity = 3)
     WHERE ${w.sql}`,
    w.params,
  );
}

interface DecisiveRow {
  license_no: string;
  inspection_id: number;
  inspected_at: string;
  result_code: string;
  label: string;
  category: ResultCategory;
  violation_count: number;
  critical_count: number;
}

/** Every derived ESTABLISHMENT column for the places in scope (run deriveInspections first). */
export async function derivePlaces(sql: Sql, scope: Scope): Promise<{ places: number; scored: number }> {
  const asOf = await asOfDate(sql);
  const wi = where(scope, "i.license_no");
  const we = where(scope, "e.license_no");

  const decisive = await sql.all<DecisiveRow>(
    `SELECT i.license_no, i.inspection_id, i.inspected_at, i.result_code, rt.description AS label, rt.category,
            i.violation_count, i.critical_count
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     WHERE rt.category <> 'other' AND ${wi.sql}
     ORDER BY i.license_no, i.inspected_at DESC, i.inspection_id DESC`,
    wi.params,
  );
  const byPlace = new Map<string, DecisiveRow[]>();
  for (const r of decisive) {
    const xs = byPlace.get(r.license_no);
    if (xs) xs.push(r);
    else byPlace.set(r.license_no, [r]);
  }

  // risk window: every inspection after (as-of - 24 months), with its cited-violation points
  const windowRows = await sql.all<{ license_no: string; inspected_at: string; category: ResultCategory; points: number }>(
    `SELECT i.license_no, i.inspected_at, rt.category,
            (SELECT COALESCE(SUM(CASE vt.severity WHEN 1 THEN 1 WHEN 2 THEN 3 ELSE 5 END), 0)
             FROM INSPECTION_VIOLATION iv JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
             WHERE iv.inspection_id = i.inspection_id AND (iv.status = 'Fail' OR iv.status IS NULL)) AS points
     FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
     WHERE i.inspected_at > ? AND ${wi.sql}`,
    [dayStart(minusMonths(asOf, 24)), ...wi.params],
  );
  const risk = new Map<string, { points: number; failures: number }>();
  for (const r of windowRows) {
    const failed = r.category === "fail" || r.category === "closed";
    const recency = Math.min(1, Math.max(0, 1 - daysBetween(r.inspected_at, asOf) / 730.5));
    const acc = risk.get(r.license_no) ?? { points: 0, failures: 0 };
    acc.points += recency * ((failed ? 8 : 0) + Number(r.points));
    if (failed) acc.failures += 1;
    risk.set(r.license_no, acc);
  }

  const catRows = await sql.all<{ license_no: string; category: string }>(
    `SELECT DISTINCT i.license_no, vt.category
     FROM INSPECTION i
     JOIN INSPECTION_VIOLATION iv ON iv.inspection_id = i.inspection_id
     JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
     WHERE i.inspected_at > ? AND (iv.status = 'Fail' OR iv.status IS NULL) AND ${wi.sql}`,
    [dayStart(minusMonths(asOf, 12)), ...wi.params],
  );
  const cats = new Map<string, string[]>();
  for (const r of catRows) cats.set(r.license_no, [...(cats.get(r.license_no) ?? []), r.category]);

  const places = await sql.all<{ license_no: string; business_name: string; dba_name: string | null; cuisine: string | null; address: string | null; hood: string | null }>(
    `SELECT e.license_no, e.business_name, e.dba_name, e.cuisine, e.address, n.name AS hood
     FROM ESTABLISHMENT e LEFT JOIN NEIGHBORHOOD n ON n.neighborhood_id = e.neighborhood_id
     WHERE ${we.sql}`,
    we.params,
  );

  let scored = 0;
  const stmts: Stmt[] = places.map((p) => {
    const dec = byPlace.get(p.license_no) ?? [];
    const latest = dec[0];
    const recent: LatestResult[] = dec.slice(0, 5).map((r) => ({
      code: r.result_code,
      label: r.label,
      category: r.category,
      date: isoDate(r.inspected_at),
      violationCount: Number(r.violation_count),
      criticalCount: Number(r.critical_count),
    }));
    const rk = risk.get(p.license_no);
    if (rk) scored += 1;
    const cited = cats.get(p.license_no);
    return {
      sql: `UPDATE ESTABLISHMENT SET latest_inspection_id = ?, latest_at = ?, latest_code = ?, latest_label = ?,
              latest_category = ?, latest_violation_count = ?, latest_critical_count = ?, inspection_count = ?,
              recent_json = ?, risk_score = ?, cited_cats = ?, name_key = ?, all_key = ?
            WHERE license_no = ?`,
      params: [
        latest?.inspection_id ?? null,
        latest?.inspected_at ?? null,
        latest?.result_code ?? null,
        latest?.label ?? null,
        latest?.category ?? null,
        latest ? Number(latest.violation_count) : null,
        latest ? Number(latest.critical_count) : null,
        dec.length,
        JSON.stringify(recent),
        rk ? riskScore(rk.points, rk.failures) : null,
        cited ? `,${[...cited].sort().join(",")},` : ",",
        keyOf(p.business_name, p.dba_name),
        keyOf(p.business_name, p.dba_name, p.cuisine, p.hood, p.address),
        p.license_no,
      ],
    };
  });
  await sql.batch(stmts);
  return { places: places.length, scored };
}
