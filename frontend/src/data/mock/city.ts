/**
 * Boston-wide numbers. Two kinds, kept apart on purpose:
 * - CANONICAL (mock): the City-wide numbers the mock's /meta and /insights send (the UI never hard-codes them):
 *   9,412 inspections in the 12 months ending Oct 31, 2026, 71 % passed (6,683 passed, 2,589 failed, 140 closed
 *   or filed; Boston has no conditional result), 3,184 active licensed food establishments, 22 neighborhoods
 *   (db/schema/02_lookups.sql), 1,260 critical citations, data as of Nov 1, 2026. The monthly and per-neighborhood
 *   tables are the lab's mock splits (its conditional share counted as failed), and they sum exactly to those totals.
 * - ROSTER-DERIVED: anything computed from the ~390-place mock sample (risk medians, search facet counts).
 *   The sample's pass share (~68 %) is close to, not equal to, the City's 71 %; screens never present a
 *   sample number as a City total.
 */
import type { CityInsight, CityStats, MonthlyResults, Neighborhood, NeighborhoodInsight, ViolationCategory, ViolationCount } from "@safeplate/shared";
import { VT, type ViolationKey } from "./history";
import { DATA_AS_OF } from "./time";

/* ------------------------------------------------------------------ CANONICAL constants */

export const CANON = {
  asOf: DATA_AS_OF,
  periodStart: "2025-11-01",
  periodEnd: "2026-10-31",
  inspections: 9412,
  passed: 6683,
  /** closed + other (filed, not required) results: neither passed nor failed */
  neither: 140,
  failed: 9412 - 6683 - 140, // 2,589
  passRate: 0.71, // 6,683 / 9,412 = 0.7100
  establishments: 3184,
  neighborhoods: 22,
  criticalCitations: 1260,
  /** last ETL load (the data's as-of morning) */
  lastLoadedAt: "2026-11-01T06:00:00-05:00",
} as const;

/** The 22 neighborhoods the ETL assigns, ids in db/schema/02_lookups.sql insert order. */
export const NEIGHBORHOODS: readonly Neighborhood[] = ["Allston", "Back Bay", "Beacon Hill", "Brighton", "Charlestown", "Chinatown", "Dorchester", "Downtown", "East Boston", "Fenway", "Hyde Park", "Jamaica Plain", "Mattapan", "Mission Hill", "North End", "Roslindale", "Roxbury", "South Boston", "South Boston Waterfront", "South End", "West End", "West Roxbury"].map((name, i) => ({ id: i + 1, name }));
export const neighborhoodByName = new Map(NEIGHBORHOODS.map((n) => [n.name, n]));
export const neighborhoodById = new Map(NEIGHBORHOODS.map((n) => [n.id, n]));

/** VIOLATION_CATEGORY rows (db/schema/02_lookups.sql). */
export const VIOLATION_CATEGORIES: readonly ViolationCategory[] = [
  { slug: "temperature", label: "Temperature" },
  { slug: "pests", label: "Pests" },
  { slug: "hygiene", label: "Hygiene" },
  { slug: "storage", label: "Food storage" },
  { slug: "equipment", label: "Equipment" },
  { slug: "facility", label: "Facility" },
  { slug: "documentation", label: "Paperwork & training" },
  { slug: "other", label: "Other" },
];

/** CANONICAL (mock split): month, inspections, passed, the lab's failed (its conditional is added below). Sums: 9,412 · 6,683. */
const MONTHS_LAB: readonly [month: string, inspections: number, passed: number, failed: number][] = [
  ["2025-11", 640, 462, 55], ["2025-12", 560, 410, 45], ["2026-01", 470, 349, 36], ["2026-02", 520, 381, 42],
  ["2026-03", 690, 498, 59], ["2026-04", 820, 588, 73], ["2026-05", 960, 674, 89], ["2026-06", 1104, 753, 111],
  ["2026-07", 1010, 683, 102], ["2026-08", 930, 648, 89], ["2026-09", 880, 631, 78], ["2026-10", 828, 606, 68],
];

/** CANONICAL (mock split): neighborhood, licensed places, inspections, passed, the lab's failed, share passed the year before (%). Sums: 3,184 · 9,412 · 6,683. */
const HOODS_LAB: readonly [name: string, places: number, inspections: number, passed: number, failed: number, prevShare: number][] = [
  ["Allston", 160, 468, 323, 45, 66], ["Back Bay", 291, 865, 640, 70, 73], ["Beacon Hill", 60, 167, 127, 12, 75],
  ["Brighton", 137, 393, 275, 37, 68], ["Charlestown", 77, 216, 162, 17, 73], ["Chinatown", 164, 538, 344, 60, 60], ["Dorchester", 257, 752, 518, 73, 67],
  ["Downtown", 324, 1005, 723, 87, 71], ["East Boston", 172, 503, 342, 50, 63], ["Fenway", 183, 557, 390, 52, 69], ["Hyde Park", 67, 184, 134, 16, 72],
  ["Jamaica Plain", 147, 422, 308, 35, 72], ["Mattapan", 50, 139, 97, 13, 66], ["Mission Hill", 54, 155, 108, 15, 69], ["North End", 147, 447, 317, 40, 70],
  ["Roslindale", 75, 211, 156, 17, 71], ["Roxbury", 174, 509, 346, 51, 66], ["South Boston", 158, 462, 332, 40, 71], ["South End", 203, 594, 433, 50, 72],
  ["West End", 48, 136, 98, 12, 73], ["West Roxbury", 66, 182, 140, 13, 76], ["South Boston Waterfront", 170, 507, 370, 42, 74],
];

/** CANONICAL (mock): citations in the 12 months by violation type, plain-language name first (critical sum 1,260). */
const VIOL: readonly [key: ViolationKey, plain: string, citations: number][] = [
  ["floors", "Floors, walls or ceilings need cleaning or repair", 2140],
  ["sanitize", "Food surfaces not sanitized between uses", 1610],
  ["cloths", "Wiping cloths left out of sanitizer", 1380],
  ["dateMark", "Prepared food missing a date label", 980],
  ["handSink", "Hand sink blocked or out of soap", 870],
  ["thermo", "No thermometer in a fridge", 760],
  ["cooler", "A fridge not keeping food cold enough", 640],
  ["allergen", "Allergen notice not posted", 590],
  ["coldHold", "Cold food kept warmer than 41°F", 520],
  ["manager", "No certified food-safety manager on duty", 450],
  ["pests", "Signs of mice or insects", 410],
  ["lighting", "Prep area too dim to work safely", 330],
  ["hotHold", "Hot food cooled below 135°F", 160],
  ["crossCont", "Raw meat stored above ready-to-eat food", 110],
  ["bareHand", "Ready-to-eat food touched with bare hands", 60],
];

const sum = (a: readonly number[]) => a.reduce((s, x) => s + x, 0);
/** largest-remainder split of `total` in proportion to `weights` (integers that add up exactly); the lab's alloc */
function alloc(total: number, weights: readonly number[]): number[] {
  const W = sum(weights) || 1;
  const raw = weights.map((w) => (w * total) / W);
  const out = raw.map(Math.floor);
  const rem = total - sum(out);
  raw.map((x, i) => [x - out[i]!, i] as const).sort((a, b) => b[0] - a[0]).slice(0, rem).forEach(([, i]) => { out[i]!++; });
  return out;
}

/** Boston has no conditional result: what didn't pass failed, except a small share that was closed or filed */
const neitherMonth = alloc(CANON.neither, MONTHS_LAB.map((m) => m[1]));
const MONTHS = MONTHS_LAB.map(([month, ins, pass], i) => [month, ins, pass, ins - pass - neitherMonth[i]!] as const);
const neitherHood = alloc(CANON.neither, HOODS_LAB.map((h) => h[2]));
const HOODS = HOODS_LAB.map(([name, places, ins, pass, , prev], i) => [name, places, ins, pass, ins - pass - neitherHood[i]!, prev] as const);

const violationCounts = (scale: number): ViolationCount[] =>
  VIOL.map(([key, plain, n]) => {
    const t = VT[key];
    return { code: t.code, description: t.description, plain, severity: t.severity, category: t.category, citations: Math.round(n * scale) };
  });

/** the year-before Boston share, weighted by each neighborhood's inspections (the lab's PREV_BOSTON) */
const PREV_BOSTON = sum(HOODS.map((h) => h[2] * h[5])) / CANON.inspections / 100;

export const CITY_STATS: CityStats = {
  periodStart: CANON.periodStart,
  periodEnd: CANON.periodEnd,
  inspections: CANON.inspections,
  passRate: CANON.passRate,
  establishments: CANON.establishments,
  neighborhoods: CANON.neighborhoods,
};

export const CITY_INSIGHT: CityInsight = {
  ...CITY_STATS,
  passed: CANON.passed,
  conditional: 0,
  failed: CANON.failed,
  passRatePrevYear: Math.round(PREV_BOSTON * 10_000) / 10_000,
  criticalCitations: CANON.criticalCitations,
  months: MONTHS.map(([month, inspections, passed, failed]) => ({ month, inspections, passed, failed })),
  topViolations: violationCounts(1),
};

/** CANONICAL (mock split) per neighborhood, months allocated like the lab's model(hood). */
export const NEIGHBORHOOD_INSIGHTS: readonly NeighborhoodInsight[] = HOODS.map(([name, places, ins, pass, fail, prev]) => {
  const share = (pass / ins) * 100;
  const jitter = (Array.from(name).reduce((s, c) => s + c.charCodeAt(0), 0) % 5) - 2;
  const t = alloc(ins, MONTHS.map((m) => m[1]));
  const p = alloc(pass, MONTHS.map((m) => m[2]));
  const f = alloc(fail, MONTHS.map((m) => m[3]));
  const months: MonthlyResults[] = MONTHS.map(([month], i) => {
    const passed = Math.min(p[i]!, t[i]!);
    return { month, inspections: t[i]!, passed, failed: Math.min(f[i]!, t[i]! - passed) };
  });
  return {
    neighborhood: neighborhoodByName.get(name)!,
    establishments: places,
    failRate: Math.round((fail / ins) * 10_000) / 10_000,
    averageRiskScore: Math.round(24 + (71 - share) * 1.6 + jitter),
    inspections: ins,
    passed: pass,
    conditional: 0,
    failed: fail,
    passRatePrevYear: prev / 100,
    months,
    topViolations: violationCounts(ins / CANON.inspections),
  };
});

/** sums the check script asserts against CANON */
export const CANON_SUMS = {
  monthInspections: sum(MONTHS.map((m) => m[1])),
  monthPassed: sum(MONTHS.map((m) => m[2])),
  monthFailed: sum(MONTHS.map((m) => m[3])),
  hoodPlaces: sum(HOODS.map((h) => h[1])),
  hoodInspections: sum(HOODS.map((h) => h[2])),
  hoodPassed: sum(HOODS.map((h) => h[3])),
  hoodFailed: sum(HOODS.map((h) => h[4])),
  criticalCitations: sum(VIOL.filter(([k]) => VT[k].severity === 3).map((v) => v[2])),
};
