/**
 * Restaurant facts (design-lab/ui/restaurant-parts.js R.facts and friends), computed from the API's
 * EstablishmentDetail + inspections: visits newest first with severity counts, corrected-on-site counts, follow-up
 * flags and what happened after a fail ("Passed again 18 days later"); every violation across visits grouped by
 * severity; relative dates from the data's as-of date (`ref`, never the clock); how many visits show before "Show
 * older visits"; where a location's estimate sits among its chain's locations. Pure functions, no fetching.
 * Visits the City filed without a pass or fail ("other") stay in the timeline but are never the latest result.
 */
import type { Inspection, ResultCategory, Severity, Violation } from "@safeplate/shared";
import { daysBetween, formatDate, minusDays, plural } from "../../ui";

export { daysBetween };

export const SEV = [3, 2, 1] as const;
export const SEVERITY: Record<Severity, string> = { 3: "Critical", 2: "Major", 1: "Minor" };
export const SEV_LINE: Record<Severity, string> = {
  3: "Can make people sick directly, like food held at the wrong temperature.",
  2: "Can lead to a critical problem if it isn't fixed.",
  1: "Upkeep and paperwork.",
};
export const RESULT_LINE: Record<ResultCategory, string> = {
  pass: "The kitchen met the food code at this visit.",
  conditional: "Violations to fix by a set date; the City checks again.",
  fail: "The inspector found violations that must be fixed; the City inspects again.",
  closed: "The City closed the kitchen or suspended its permit until the problems were fixed.",
  other: "The City filed this visit without a pass or fail result.",
};
/** the app's one word per result, the same as the stickers */
export const RESULT_WORD: Record<ResultCategory, string> = { pass: "Pass", conditional: "Conditional", fail: "Fail", closed: "Closed", other: "Other" };

export interface Visit {
  i: number;
  inspectionId: number;
  date: string;
  year: number;
  category: ResultCategory;
  /** the City's result code and its wording ("HE_FailExt", "Failed, more time given to fix") */
  code: string;
  label: string;
  violations: Violation[];
  counts: Record<Severity, number>;
  total: number;
  corrected: number;
  /** days since the visit before (older), null for the first on file */
  gap: number | null;
  /** a follow-up within 30 days of a fail */
  reinspection: boolean;
  /** after a fail: the next pass (date + days later), or null while there's none yet */
  passedAgain: { date: string; days: number } | null;
  /** after a fail: the next pass / fail / closed visit was another fail */
  failedAgain: boolean;
}

/** the latest pass / fail / closed visit (the place's latest result); "other" rows are skipped */
export const latestDecided = (visits: readonly Visit[]): Visit | null => visits.find((v) => v.category !== "other") ?? null;

/** visits newest first (the API's order), with the lab's derived fields */
export function visitsOf(items: readonly Inspection[]): Visit[] {
  const list = items.slice().sort((a, b) => b.date.localeCompare(a.date) || b.inspectionId - a.inspectionId);
  const decided = (from: number, step: 1 | -1) => {
    for (let j = from; j >= 0 && j < list.length; j += step) if (list[j]!.result.category !== "other") return list[j]!;
    return null;
  };
  return list.map((v, i) => {
    const prev = list[i + 1] ?? null;
    const prevDecided = decided(i + 1, 1);
    const counts: Record<Severity, number> = { 3: 0, 2: 0, 1: 0 };
    for (const x of v.violations) counts[x.severity]++;
    const gap = prev ? daysBetween(prev.date, v.date) : null;
    const sinceFail = prevDecided && prevDecided.result.category === "fail" ? daysBetween(prevDecided.date, v.date) : null;
    let passedAgain: Visit["passedAgain"] = null;
    let failedAgain = false;
    if (v.result.category === "fail") {
      for (let j = i - 1; j >= 0; j--) { const x = list[j]!; if (x.result.category === "pass") { passedAgain = { date: x.date, days: daysBetween(v.date, x.date) }; break; } }
      failedAgain = decided(i - 1, -1)?.result.category === "fail";
    }
    return {
      i, inspectionId: v.inspectionId, date: v.date, year: Number(v.date.slice(0, 4)), category: v.result.category,
      code: v.result.code, label: v.result.label,
      violations: v.violations, counts, total: v.violations.length,
      corrected: v.violations.filter((x) => x.status === "Corrected").length,
      gap: v.result.category !== "other" && sinceFail != null ? sinceFail : gap,
      reinspection: v.result.category !== "other" && sinceFail != null && sinceFail <= 30,
      passedAgain, failedAgain,
    };
  });
}

/** "Passed again 18 days later (Oct 29, 2026)" · "Failed again at the next inspection" · "Not passed again yet" */
export function afterFailLine(v: Visit): string | null {
  if (v.category !== "fail") return null;
  if (v.passedAgain) return `Passed again ${plural(v.passedAgain.days, "day")} later (${formatDate(v.passedAgain.date)})${v.failedAgain ? ", after failing again first" : ""}.`;
  return v.failedAgain ? "Failed again at the next inspection; no pass since." : "No pass since this inspection yet.";
}

/** relative time from the data's as-of date `ref`: "7 weeks ago", "2 years ago" */
export function ago(iso: string, ref: string): string {
  const days = daysBetween(iso, ref);
  if (days <= 0) return "On " + formatDate(ref);
  if (days === 1) return "1 day earlier";
  if (days < 14) return days + " days ago";
  if (days < 60) return Math.round(days / 7) + " weeks ago";
  if (days < 730) { const m = Math.round(days / 30.44); return m + (m === 1 ? " month ago" : " months ago"); }
  const y = Math.floor(days / 365.25);
  return y + (y === 1 ? " year ago" : " years ago");
}
/** a date the data can vouch for: never later than the as-of date */
export const capDate = (iso: string, ref: string) => (iso.slice(0, 10) > ref ? ref : iso.slice(0, 10));

/** "3 violations · 1 critical" | "2 violations · none critical" | "No violations" */
export const visitSummary = (v: Visit) =>
  v.total ? plural(v.total, "violation") + (v.counts[3] ? ` · ${v.counts[3]} critical` : " · none critical") : "No violations";

/** "Latest visit · 7 weeks ago" | "Follow-up visit, 21 days after a fail" | "1 year ago" */
export const visitMeta = (v: Visit, ref: string) =>
  v.reinspection ? `Follow-up visit, ${v.gap} days after a fail` : v.i === 0 ? "Latest visit · " + ago(v.date, ref) : ago(v.date, ref);

/** what changed since the visit before (option D) */
export function changeLine(v: Visit, prev: Visit | null): string {
  if (!prev) return "The first visit on file.";
  if (v.category === "other") return "Filed without an inspection result, so no violations to compare.";
  const d = v.total - prev.total;
  const when = ` than the visit before (${formatDate(prev.date)})`;
  if (d < 0) return plural(-d, "fewer violation", "fewer violations") + when + ".";
  if (d > 0) return plural(d, "more violation", "more violations") + when + ".";
  return `The same number of violations as the visit before (${formatDate(prev.date)}).`;
}

export interface ViolationEntry {
  code: string;
  description: string;
  plain: string | null | undefined;
  severity: Severity;
  seen: { date: string; status: string | null; comments: string | null }[];
}
/** every violation across visits, one entry per City code, grouped Critical / Major / Minor */
export function allViolations(visits: readonly Visit[]): { s: Severity; list: ViolationEntry[] }[] {
  const by = new Map<string, ViolationEntry>();
  for (const v of visits) {
    for (const x of v.violations) {
      let e = by.get(x.code);
      if (!e) by.set(x.code, (e = { code: x.code, description: x.description, plain: x.plain, severity: x.severity, seen: [] }));
      e.seen.push({ date: v.date, status: x.status, comments: x.comments });
    }
  }
  return SEV.map((s) => ({
    s,
    list: [...by.values()].filter((e) => e.severity === s).sort((a, b) => b.seen[0]!.date.localeCompare(a.seen[0]!.date) || b.seen.length - a.seen.length),
  }));
}

/* ------------------------------------------------------------------ how much history shows at first */

/** the first window shows at least this many visits; each "Show older visits" reveals at least this many more */
export const FIRST_VISITS = 8;
export const MORE_VISITS = 10;
const WINDOW_DAYS = 730;
/** never leave one or two visits behind a button: they show with the rest */
const SLACK = 2;
const slack = (k: number, n: number) => (n - k <= SLACK ? n : Math.min(k, n));

/** how many visits (newest first) show at first: the last 8, or every visit in the 2 years to `ref`, whichever is more */
export function firstShown(visits: readonly Visit[], ref: string): number {
  const cutoff = minusDays(ref, WINDOW_DAYS);
  let k = 0;
  while (k < visits.length && visits[k]!.date >= cutoff) k++;
  return slack(Math.max(FIRST_VISITS, k), visits.length);
}

/** the next window after `shown`: 10 more, or every visit in the 2 years before the oldest one shown, whichever is more */
export function nextShown(visits: readonly Visit[], shown: number): number {
  const n = visits.length;
  if (shown >= n) return n;
  const cutoff = minusDays(visits[Math.max(0, shown - 1)]!.date, WINDOW_DAYS);
  let k = shown;
  while (k < n && visits[k]!.date >= cutoff) k++;
  return slack(Math.max(shown + MORE_VISITS, k), n);
}

/** reveal window by window from `shown` until visit `i` is in view */
export function shownFor(visits: readonly Visit[], shown: number, i: number): number {
  let k = shown;
  while (k <= i && k < visits.length) k = nextShown(visits, k);
  return k;
}

/* ------------------------------------------------------------------ chain locations side by side */

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return n + (["th", "st", "nd", "rd"][n % 10] ?? "th");
}

/** the middle estimate (the mean of the middle two, rounded, for an even count); null for none */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

/**
 * One factual line on where this location's estimate sits among the chain's locations (all of them, this one
 * included). Lower is better; the words are "lowest" / "highest", never "best" / "worst".
 * "This location: risk estimate 34 (lower is better), 4th lowest of 12 Juniper Grill locations in Boston · chain median 41."
 */
export function chainLine(self: number | null, all: readonly (number | null)[], chain: string): string {
  const n = all.length;
  if (n <= 1) return `This is the only active ${chain} location in the City's data, so there's no other location to compare it with.`;
  const scored = all.filter((x): x is number => x != null);
  const med = median(scored);
  if (self == null) {
    return med == null
      ? `None of the ${n} ${chain} locations has a risk estimate yet (too few recent City inspections), so they're listed by neighborhood.`
      : `This location has no risk estimate yet (too few recent City inspections), so it's listed last · chain median ${med} across ${plural(scored.length, "location")} with an estimate.`;
  }
  const k = scored.length;
  const head = `This location: risk estimate ${self} (lower is better)`;
  if (k <= 1) return `${head}, the only one of the ${n} ${chain} locations with an estimate.`;
  const rank = scored.filter((x) => x < self).length + 1;
  const ties = scored.filter((x) => x === self).length - 1;
  const tied = ties > 0 ? "tied for " : "";
  const pos = rank === 1 ? `${tied}the lowest` : rank + ties === k ? `${tied}the highest` : `${tied}${ordinal(rank)} lowest`;
  const of = k === n ? `of ${n} ${chain} locations in Boston` : `of the ${k} ${chain} locations with an estimate`;
  return `${head}, ${pos} ${of} · chain median ${med}.`;
}

/** "Juniper Grill" → "juniper-grill" (neighborhood slugs in Search URLs) */
export { slug } from "../../lib/slug";
