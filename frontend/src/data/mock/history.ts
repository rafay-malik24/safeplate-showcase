/**
 * Per-place inspection history, ported from design-lab/app.js `detail()` / `violationsFor()` with the lab's
 * rng call order, so every visit, violation, note and follower count matches the lab. The generated latest visit
 * is the roster's result, date, violation and critical counts (a non-lab place may have a City closure after
 * it, see CLOSURES). Dates use the Boston clock (time.ts).
 *
 * Results use the City's codes (data/results.ts): the lab's "conditional" becomes HE_FailExt ("Failed, more time
 * given to fix", a fail), a fail is HE_Fail (some HE_Hearing), the closure HE_Closure. Some histories also get a
 * row the City files without a pass or fail (HE_Filed / HE_NotReq), from their own seed so the lab facts stay.
 */
import type { ResultCategory, Severity } from "@safeplate/shared";
import { RESULT_CODES, resultCode, type ResultCode } from "../results";
import { rng, seedOf, type RosterPlace, type RosterResult } from "./roster";
import { bostonDate, bostonMidnight, DAY_MS } from "./time";

export interface ViolationType {
  code: string;
  /** the City's wording */
  description: string;
  /** the plain-language line the app shows first */
  plain: string;
  severity: Severity;
  category: string;
}

/** design-lab/app.js VT (key → type). */
export const VT = {
  coldHold: { code: "V-301", description: "Cold-held food above 41°F", plain: "Some cold food was warmer than 41°F, where bacteria grow quickly.", severity: 3, category: "temperature" },
  hotHold: { code: "V-302", description: "Hot-held food below 135°F", plain: "Some hot food had cooled below 135°F while it waited to be served.", severity: 3, category: "temperature" },
  pests: { code: "V-110", description: "Evidence of rodent or insect activity", plain: "The inspector found signs of mice or insects.", severity: 3, category: "pests" },
  bareHand: { code: "V-120", description: "Bare-hand contact with ready-to-eat food", plain: "Staff handled food that won't be cooked again without gloves or utensils.", severity: 3, category: "hygiene" },
  crossCont: { code: "V-140", description: "Raw animal food stored above ready-to-eat food", plain: "Raw meat was stored where it could drip onto food that won't be cooked.", severity: 3, category: "storage" },
  handSink: { code: "V-205", description: "Hand sink blocked or missing soap", plain: "A hand sink was blocked or had no soap, so staff couldn't wash properly.", severity: 2, category: "hygiene" },
  sanitize: { code: "V-410", description: "Food-contact surfaces not sanitized", plain: "Surfaces that touch food weren't sanitized between uses.", severity: 2, category: "hygiene" },
  dateMark: { code: "V-330", description: "Ready-to-eat food missing date marks", plain: "Prepared food had no date label, so its age couldn't be checked.", severity: 2, category: "storage" },
  cooler: { code: "V-512", description: "Refrigeration unit not holding temperature", plain: "A fridge wasn't keeping food cold enough.", severity: 2, category: "equipment" },
  manager: { code: "V-705", description: "Certified food protection manager not on site", plain: "No certified food-safety manager was on duty.", severity: 2, category: "documentation" },
  cloths: { code: "V-210", description: "Wiping cloths not stored in sanitizer", plain: "Wiping cloths were left out instead of kept in sanitizer.", severity: 1, category: "hygiene" },
  thermo: { code: "V-515", description: "Thermometer missing from cooler", plain: "A fridge had no thermometer to check its temperature.", severity: 1, category: "equipment" },
  floors: { code: "V-620", description: "Floors, walls, or ceilings in disrepair", plain: "Floors, walls or ceilings needed cleaning or repair.", severity: 1, category: "facility" },
  allergen: { code: "V-703", description: "Allergen awareness notice not posted", plain: "The allergen notice for customers wasn't posted.", severity: 1, category: "documentation" },
  lighting: { code: "V-630", description: "Inadequate lighting in food preparation area", plain: "Lighting in a prep area was too dim to work safely.", severity: 1, category: "facility" },
} as const satisfies Record<string, ViolationType>;
export type ViolationKey = keyof typeof VT;
/** Every violation type, for the admin form and code lookups. */
export const VIOLATION_TYPES: readonly ViolationType[] = Object.values(VT);
export const violationTypeByCode = new Map<string, ViolationType>(VIOLATION_TYPES.map((t) => [t.code, t]));

const NOTES: Partial<Record<ViolationKey, string[]>> = {
  coldHold: ["Prepared sauces held at 48°F.", "Cut tomatoes at 46°F in the prep cooler."],
  hotHold: ["Rice held at 118°F on the line.", "Soup at 121°F in the steam well."],
  pests: ["Droppings observed in dry storage.", "Fruit flies near the bar drain."],
  crossCont: ["Raw chicken stored above cut vegetables in the walk-in."],
  cooler: ["Reach-in cooler at 45°F; serviced the same day."],
  dateMark: ["Two containers of cooked rice unlabeled."],
  sanitize: ["Slicer not sanitized between uses."],
};
const POOL: Record<Severity, ViolationKey[]> = {
  3: ["coldHold", "hotHold", "pests", "bareHand", "crossCont"],
  2: ["handSink", "sanitize", "dateMark", "cooler", "manager"],
  1: ["cloths", "thermo", "floors", "allergen", "lighting"],
};

/** RESULT_TYPE rows (the City's codes, db/schema/02_lookups.sql); /admin accepts any of them. */
export const RESULT_TYPES: readonly ResultCode[] = RESULT_CODES;

/**
 * City closures added on top of the generator (which only makes pass / conditional / fail). Only on places that
 * are not in the lab (key "name|neighborhood"), so no lab fact changes: the Downtown Copper Café failed on
 * Oct 21, 2026 and the City closed it at the follow-up visit.
 */
const CLOSURES: Readonly<Record<string, { date: string; keys: ViolationKey[]; note: string }>> = {
  "Copper Café|Downtown": { date: "2026-10-30", keys: ["pests", "coldHold", "handSink"], note: "Rodent activity in dry storage not corrected since the last visit." },
};
/** a visit's RESULT_TYPE row (unknown codes read as "other") */
export const resultOf = (code: string): ResultCode => resultCode(code) ?? { code, label: code, category: "other" };
/** the generator's result → the City's code (the lab's conditional = failed, more time given to fix) */
const codeFor = (r: RosterResult, hearing: boolean) => (r === "pass" ? "HE_Pass" : r === "conditional" ? "HE_FailExt" : hearing ? "HE_Hearing" : "HE_Fail");
const categoryOf = (r: RosterResult): ResultCategory => (r === "pass" ? "pass" : "fail");

export interface MockViolation extends ViolationType {
  /** 1..n within the visit (the lab's id); the API id is inspectionId × 100 + this */
  n: number;
  status: "Corrected" | "Cited";
  comments: string | null;
}
export interface MockVisit {
  inspectionId: number;
  date: string;
  /** RESULT_TYPE.category */
  result: ResultCategory;
  /** RESULT_TYPE.result_code */
  code: string;
  violations: MockViolation[];
  /** a follow-up visit two to three weeks after a fail */
  reinspection?: boolean;
}

function violationsFor(r: () => number, total: number, critical: number, result: RosterResult): MockViolation[] {
  const rest = Math.max(0, total - critical);
  const major = result === "pass" ? 0 : result === "conditional" ? Math.ceil(rest / 2) : Math.ceil(rest * 0.6);
  const counts: Record<Severity, number> = { 3: Math.min(critical, 5), 2: Math.min(major, 5), 1: Math.min(rest - major, 5) };
  const out: MockViolation[] = [];
  let n = 1;
  for (const sev of [3, 2, 1] as const) {
    const pool = POOL[sev].slice();
    for (let i = 0; i < counts[sev] && pool.length; i++) {
      const key = pool.splice(Math.floor(r() * pool.length), 1)[0]!;
      const t = VT[key];
      const notes = NOTES[key];
      const corrected = sev < 3 ? r() < 0.35 : r() < 0.5;
      const comments = notes && r() < 0.75 ? notes[Math.floor(r() * notes.length)]! : null;
      out.push({ ...t, n: n++, status: corrected ? "Corrected" : "Cited", comments });
    }
  }
  return out;
}

export interface MockHistory {
  /** newest first */
  visits: MockVisit[];
  followerCount: number;
}

const cache = new Map<string, MockHistory>();
/** The lab's detail(p): inspections newest first + the follower count. */
export function historyOf(p: RosterPlace): MockHistory {
  const hit = cache.get(p.id);
  if (hit) return hit;
  const seed = seedOf(p);
  const r = rng(seed);
  const hearing = seed % 9 === 0;
  const visits: MockVisit[] = [{ inspectionId: 0, date: p.inspected, result: categoryOf(p.result), code: codeFor(p.result, hearing), violations: violationsFor(r, p.violations, p.critical, p.result) }];
  const prevCount = 2 + Math.floor(r() * 3);
  let d = bostonMidnight(p.inspected);
  for (let i = 0; i < prevCount; i++) {
    d -= (150 + Math.floor(r() * 220)) * DAY_MS;
    const roll = r();
    const result: RosterResult = roll < 0.66 ? "pass" : roll < 0.9 ? "conditional" : "fail";
    const total = result === "pass" ? Math.floor(r() * 3) : result === "conditional" ? 2 + Math.floor(r() * 3) : 4 + Math.floor(r() * 4);
    const crit = result === "fail" ? 1 + Math.floor(r() * 2) : result === "conditional" ? Math.floor(r() * 2) : 0;
    const visit: MockVisit = { inspectionId: 0, date: bostonDate(d), result: categoryOf(result), code: codeFor(result, false), violations: violationsFor(r, total, crit, result) };
    // a failed visit is followed by a re-inspection two to three weeks later
    if (result === "fail") {
      const re = d + (14 + Math.floor(r() * 8)) * DAY_MS;
      const date = bostonDate(re);
      const count = Math.floor(r() * 2);
      visits.push({ inspectionId: 0, date, result: "pass", code: "HE_Pass", violations: violationsFor(r, count, 0, "pass"), reinspection: true });
    }
    visits.push(visit);
  }
  const closure = p.source !== "lab" ? CLOSURES[p.name + "|" + p.neighborhood] : undefined;
  if (closure) {
    visits.push({
      inspectionId: 0, date: closure.date, result: "closed", code: "HE_Closure",
      violations: closure.keys.map((k, i) => ({ ...VT[k], n: i + 1, status: "Cited" as const, comments: i === 0 ? closure.note : null })),
    });
  }
  visits.sort((a, b) => b.date.localeCompare(a.date));
  const followerCount = 9 + Math.floor(r() * 80);
  // a row the City filed without a pass or fail, between two visits at least 10 days apart (own seed: lab facts stay)
  const o = rng(seed * 31 + 11);
  if (o() < 0.2) {
    const gaps = visits.slice(0, -1).map((v, i) => [v, visits[i + 1]!] as const).filter(([newer, older]) => bostonMidnight(newer.date) - bostonMidnight(older.date) > 10 * DAY_MS);
    const pick = gaps.length ? gaps[Math.floor(o() * gaps.length)]! : null;
    if (pick) {
      const date = bostonDate(bostonMidnight(pick[1].date) + (2 + Math.floor(o() * 4)) * DAY_MS);
      visits.push({ inspectionId: 0, date, result: "other", code: o() < 0.65 ? "HE_Filed" : "HE_NotReq", violations: [] });
      visits.sort((a, b) => b.date.localeCompare(a.date));
    }
  }
  visits.forEach((v, i) => { v.inspectionId = seed * 20 + (visits.length - i); });
  const out = { visits, followerCount };
  cache.set(p.id, out);
  return out;
}
