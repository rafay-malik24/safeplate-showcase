/**
 * /search URL parameters. The query and every filter live in the URL (updated with setSearchParams(…, { replace: true }),
 * so the page changes in place and Back leaves Search), which means any link can open Search pre-filtered:
 *
 *   q          free text: a name, cuisine, neighborhood or street                ?q=pho
 *   result     latest City result, comma list: pass | fail | closed               ?result=pass,closed
 *              (Boston has no conditional result; an old ?result=conditional link is ignored)
 *   hood       neighborhoods, comma list of name slugs (numeric ids work too)     ?hood=south-end,back-bay
 *   cuisine    cuisine groups: bakery | noodles | seafood | grill | pizza | mexican | indian | market
 *   inspected  latest inspection within N days: 30 | 90 | 180 | 365 ("90d" too)  ?inspected=90
 *   risk       SafePlate's estimate range lo-hi, 0–100 (lower is better)          ?risk=0-39
 *   viol       cited for this violation category in the 12 months before the     ?viol=pests
 *              data's as-of date (a slug from GET /violation-categories; the API's `violation`)
 *   noviol     not cited for this category in those 12 months (the API's        ?noviol=temperature
 *              `excludeViolation`); one of each at a time, never the same slug in both
 *              (viol / noviol don't apply to preset=improved: that list comes from /insights/recovery)
 *   sort       near (default, nearest first) | risk (lowest first) | recent (newest result first) | name (A to Z)
 *   preset     a Home row's list as a removable context: recent ("Recently inspected", newest result first) |
 *              improved ("Most improved": places that passed again after a failed inspection)
 *   focus      1 = put the cursor in the search field on arrival (a search entry); removed once used.
 *              Router state { focusSearch: true } does the same without touching the URL.
 *
 * Also accepted (the API's names, as Home writes them) and rewritten to the names above on arrival:
 *   results=pass,fail · cuisines=bakery · neighborhoods=<id,id> · withinDays=90 · riskMin=0 · riskMax=39 ·
 *   violation=pests · excludeViolation=pests
 *
 * Examples: /search?sort=recent&inspected=30 · /search?result=pass&hood=fenway · /search?preset=improved&sort=recent ·
 *           /search?noviol=pests&hood=fenway (Fenway kitchens with no pest citations in the last 12 months)
 */
import type { QueryOf } from "../../data";
import type { ResultCategory } from "@safeplate/shared";

export type SortId = "near" | "risk" | "recent" | "name";
export type PresetId = "recent" | "improved";
export const PRESET_META: Record<PresetId, { title: string; sub: string }> = {
  recent: { title: "Recently inspected", sub: "Newest City results first" },
  improved: { title: "Most improved", sub: "Passed again after a failed inspection" },
};
export type FacetId = "result" | "risk" | "hood" | "cuisine" | "within" | "viol";
export type FilterResult = Extract<ResultCategory, "pass" | "fail" | "closed">;

export interface Filters {
  q: string;
  results: FilterResult[];
  /** neighborhood tokens as written in the URL (slugs or ids) */
  hoods: string[];
  cuisines: string[];
  /** 0 = any time */
  within: number;
  lo: number;
  hi: number;
  sort: SortId;
  preset: PresetId | null;
  /** violation category slug: cited in the 12 months before the as-of date (API `violation`) */
  viol: string | null;
  /** violation category slug: not cited in those 12 months (API `excludeViolation`) */
  noviol: string | null;
}

export const RESULTS: { id: FilterResult; label: string }[] = [{ id: "pass", label: "Pass" }, { id: "fail", label: "Fail" }, { id: "closed", label: "Closed" }];
export const WITHIN = [{ id: 0, label: "Any time" }, { id: 30, label: "Last 30 days" }, { id: 90, label: "Last 3 months" }, { id: 180, label: "Last 6 months" }, { id: 365, label: "Last 12 months" }] as const;
export const PRESETS = [{ lo: 0, hi: 100, label: "Any" }, { lo: 0, hi: 19, label: "Under 20" }, { lo: 0, hi: 39, label: "Under 40" }, { lo: 0, hi: 59, label: "Under 60" }] as const;
export const SORTS: { id: SortId; label: string; line: string; short: string }[] = [
  { id: "near", label: "Nearest", line: "Closest to you first", short: "nearest first" },
  { id: "risk", label: "Lowest risk", line: "SafePlate's estimate, lowest first", short: "lowest risk first" },
  { id: "recent", label: "Most recently inspected", line: "Newest City result first", short: "newest result first" },
  { id: "name", label: "Name", line: "A to Z", short: "A to Z" },
];
export const FACETS: { id: FacetId; pill: string; title: string; help: string | null }[] = [
  { id: "result", pill: "Result", title: "Latest result", help: "Each kitchen's most recent City inspection." },
  { id: "risk", pill: "Risk", title: "Risk estimate", help: "SafePlate's estimate, 0–100. Lower is better." },
  { id: "hood", pill: "Neighborhood", title: "Neighborhood", help: "Nearest to you first, then A to Z." },
  { id: "cuisine", pill: "Cuisine", title: "Cuisine", help: null },
  { id: "within", pill: "Inspected", title: "Inspected within", help: "How recent the latest City result is." },
  { id: "viol", pill: "Violations", title: "Violations", help: "What the City cited at any inspection in the last 12 months of data." },
];

const list = (v: string | null) => (v ? v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : []);
const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** the API-style names Home (and other links) may use, accepted alongside ours */
export const ALIASES = ["results", "cuisines", "neighborhoods", "withinDays", "riskMin", "riskMax", "violation", "excludeViolation"] as const;
const both = (sp: URLSearchParams, a: string, b: string) => [...list(sp.get(a)), ...list(sp.get(b))];
const int = (v: string | null) => (v != null && /^\d{1,4}$/.test(v.trim()) ? Number(v) : null);

export function parseFilters(sp: URLSearchParams): Filters {
  const results = uniq(both(sp, "result", "results").filter((x): x is FilterResult => x === "pass" || x === "fail" || x === "closed"));
  const hoods = uniq(both(sp, "hood", "neighborhoods").filter((x) => /^[a-z0-9-]{1,80}$/.test(x)));
  const cuisines = uniq(both(sp, "cuisine", "cuisines").filter((x) => /^[a-z-]{1,40}$/.test(x)));
  const w = int((sp.get("inspected") ?? sp.get("withinDays") ?? "").replace(/d$/i, ""));
  const within = w != null && w >= 1 && w <= 3650 ? w : 0;
  let lo = 0, hi = 100;
  const m = /^(\d{1,3})-(\d{1,3})$/.exec(sp.get("risk") ?? "");
  if (m) { lo = clamp(+m[1]!); hi = clamp(+m[2]!); }
  const rMin = int(sp.get("riskMin")), rMax = int(sp.get("riskMax"));
  if (rMin != null) lo = clamp(rMin);
  if (rMax != null) hi = clamp(rMax);
  if (lo > hi) [lo, hi] = [hi, lo];
  const s = sp.get("sort");
  const sort: SortId = s === "risk" || s === "recent" || s === "name" ? s : "near";
  const p = sp.get("preset");
  const preset: PresetId | null = p === "recent" || p === "improved" ? p : null;
  const viol = slugOf(sp.get("viol") ?? sp.get("violation"));
  let noviol = slugOf(sp.get("noviol") ?? sp.get("excludeViolation"));
  if (noviol && noviol === viol) noviol = null; // "cited" and "not cited" for one category can't both hold
  return { q: (sp.get("q") ?? "").trim().slice(0, 100), results, hoods, cuisines, within, lo, hi, sort, preset, viol, noviol };
}
function slugOf(v: string | null): string | null {
  const x = v?.trim().toLowerCase() ?? "";
  return /^[a-z-]{1,40}$/.test(x) ? x : null;
}

/** the URL for a set of filters (only what's set; `focus` is never written) */
export function writeFilters(f: Filters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", f.q);
  if (f.results.length) sp.set("result", f.results.join(","));
  if (f.lo > 0 || f.hi < 100) sp.set("risk", `${f.lo}-${f.hi}`);
  if (f.hoods.length) sp.set("hood", f.hoods.join(","));
  if (f.cuisines.length) sp.set("cuisine", f.cuisines.join(","));
  if (f.within) sp.set("inspected", String(f.within));
  if (f.viol) sp.set("viol", f.viol);
  if (f.noviol) sp.set("noviol", f.noviol);
  if (f.sort !== "near") sp.set("sort", f.sort);
  if (f.preset) sp.set("preset", f.preset);
  return sp;
}

export const isOn = (f: Filters, id: FacetId) =>
  id === "result" ? f.results.length > 0 : id === "risk" ? f.lo > 0 || f.hi < 100 : id === "hood" ? f.hoods.length > 0 : id === "cuisine" ? f.cuisines.length > 0
  : id === "viol" ? !!(f.viol || f.noviol) : f.within > 0;
export const activeFacets = (f: Filters) => FACETS.map((x) => x.id).filter((id) => isOn(f, id));
export function clearFacet(f: Filters, id: FacetId): Filters {
  if (id === "result") return { ...f, results: [] };
  if (id === "risk") return { ...f, lo: 0, hi: 100 };
  if (id === "hood") return { ...f, hoods: [] };
  if (id === "cuisine") return { ...f, cuisines: [] };
  if (id === "viol") return { ...f, viol: null, noviol: null };
  return { ...f, within: 0 };
}
export const clearAll = (f: Filters): Filters => ({ ...f, results: [], hoods: [], cuisines: [], within: 0, lo: 0, hi: 100, viol: null, noviol: null });

/** API query for the filters (hood tokens resolved to ids by the caller) */
export function toQuery(f: Filters, hoodIds: number[], origin: { lat: number; lng: number }, limit: number): QueryOf<"search"> {
  return {
    ...(f.q ? { q: f.q } : {}),
    ...(f.results.length ? { results: f.results } : {}),
    ...(hoodIds.length ? { neighborhoods: hoodIds } : {}),
    ...(f.cuisines.length ? { cuisines: f.cuisines } : {}),
    ...(f.lo > 0 ? { riskMin: f.lo } : {}),
    ...(f.hi < 100 ? { riskMax: f.hi } : {}),
    ...(f.within ? { withinDays: f.within } : {}),
    ...(f.viol ? { violation: f.viol } : {}),
    ...(f.noviol ? { excludeViolation: f.noviol } : {}),
    sort: f.sort === "near" ? "relevance" : f.sort,
    lat: origin.lat,
    lng: origin.lng,
    limit,
  };
}
