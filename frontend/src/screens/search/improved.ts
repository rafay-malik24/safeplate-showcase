/**
 * preset=improved ("Most improved"): the places whose latest result is a pass after a failed inspection
 * (/insights/recovery?kind=improved). The search route can't filter by that, so this list is
 * filtered, counted (facets) and sorted here with the same rules as the search route, from the rows the API sent.
 */
import type { EstablishmentSummary, Neighborhood, RecoveryInsight, SearchFacets } from "@safeplate/shared";
import { distanceM, LATEST_CATEGORIES } from "../../data";
import { minusDays } from "../../ui";
import { slug } from "../restaurant/facts";
import type { Filters } from "./params";

type Facet = "result" | "hood" | "cuisine" | "within";
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export interface LocalResult {
  items: EstablishmentSummary[];
  total: number;
  facets: SearchFacets;
  /** licenseNo → its recovery (for the card's "Passed again …" line) */
  why: Map<string, RecoveryInsight>;
}

/** `ref` = the data's as-of date ("inspected within N days" counts back from it) */
export function improvedSearch(rows: readonly RecoveryInsight[], f: Filters, hoods: readonly Neighborhood[], origin: { lat: number; lng: number }, ref: string): LocalResult {
  const minus = (days: number) => minusDays(ref, days);
  const list = rows.filter((r) => r.establishment).map((r) => ({ r, p: r.establishment! }));
  const tokens = norm(f.q).split(/\s+/).filter(Boolean);
  const hoodNames = new Set(f.hoods.map((tk) => hoods.find((n) => String(n.id) === tk || slug(n.name) === tk)?.name).filter((x): x is string => !!x));
  const since = f.within ? minus(f.within) : null;
  const dist = (p: EstablishmentSummary) => (p.latitude != null && p.longitude != null ? distanceM(origin, { lat: p.latitude, lng: p.longitude }) : Infinity);
  const match = (p: EstablishmentSummary, skip: Facet | null) => {
    if (tokens.length) { const h = norm([p.businessName, p.dbaName ?? "", p.neighborhood ?? "", p.cuisine ?? "", p.address].join(" ")); if (!tokens.every((t) => h.includes(t))) return false; }
    if (skip !== "result" && f.results.length && !(p.latestResult && (f.results as string[]).includes(p.latestResult.category))) return false;
    if ((f.lo > 0 || f.hi < 100) && (p.riskScore == null || p.riskScore < f.lo || p.riskScore > f.hi)) return false;
    if (skip !== "hood" && hoodNames.size && !(p.neighborhood && hoodNames.has(p.neighborhood))) return false;
    if (skip !== "cuisine" && f.cuisines.length && !(p.cuisineGroup && f.cuisines.includes(p.cuisineGroup))) return false;
    if (skip !== "within" && since && !(p.latestResult && p.latestResult.date >= since)) return false;
    return true;
  };
  const out = list.filter((x) => match(x.p, null));
  const near = (a: EstablishmentSummary, b: EstablishmentSummary) => dist(a) - dist(b) || a.businessName.localeCompare(b.businessName);
  const date = (p: EstablishmentSummary) => p.latestResult?.date ?? "";
  out.sort((a, b) =>
    f.sort === "risk" ? (a.p.riskScore ?? 999) - (b.p.riskScore ?? 999) || near(a.p, b.p)
    : f.sort === "recent" ? date(b.p).localeCompare(date(a.p)) || near(a.p, b.p)
    : f.sort === "name" ? a.p.businessName.localeCompare(b.p.businessName)
    : near(a.p, b.p));
  const pool = (skip: Facet) => list.filter((x) => match(x.p, skip)).map((x) => x.p);
  const byR = pool("result"), byH = pool("hood"), byC = pool("cuisine"), byW = pool("within");
  const facets: SearchFacets = {
    result: LATEST_CATEGORIES.map((value) => ({ value, count: byR.filter((p) => p.latestResult?.category === value).length })),
    neighborhood: hoods.map((n) => ({ id: n.id, name: n.name, count: byH.filter((p) => p.neighborhood === n.name).length })),
    cuisine: [...new Set(list.map((x) => x.p.cuisineGroup).filter((x): x is string => !!x))].map((value) => ({ value, count: byC.filter((p) => p.cuisineGroup === value).length })),
    withinDays: [30, 90, 180, 365].map((days) => { const s = minus(days); return { days, count: byW.filter((p) => date(p) >= s).length }; }),
  };
  return { items: out.map((x) => x.p), total: out.length, facets, why: new Map(out.map((x) => [x.p.licenseNo, x.r])) };
}
