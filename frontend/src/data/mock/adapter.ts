/**
 * createMockApi(): the SafePlateApi over the canonical roster, mirroring the backend's behaviour: inputs are
 * parsed with the route's zod schemas (400 on bad input), auth is checked per route (401 / 403), user-owned rows
 * are checked per user (404 for someone else's alert), responses are parsed with the route's response schema
 * (unknown keys stripped, contract drift fails loudly), and /admin inspections fan out alerts to followers like
 * the future trg_inspection_after_insert.
 *
 * Latency: 350–700 ms from a seeded sequence (deterministic run to run). `?latency=0` (or `?latency=500`) in the
 * page URL, or `control.configure({ latency })`, changes it. Errors: none unless enabled, `?mockError=search`
 * (every call), `?mockError=search:0.3` (30 % of calls, seeded), `?mockError=*`, or `control.configure({ errors })`.
 */
import { z } from "zod";
import {
  AdminInspectionBody, FollowBody, IdParams, LicenseNoParams, MinReviewsQuery, NearbyQuery,
  RecoveryQuery, ReviewBody, routes, SearchQuery, SuggestQuery,
  type Alert, type EstablishmentDetail, type EstablishmentSummary, type Follow, type Inspection, type LatestResult,
  type RecoveryInsight, type RecoverySummary, type ResponseOf, type ResultCategory, type Review, type RiskScope, type RouteName,
  type SearchFacets, type User,
} from "@safeplate/shared";
import { ApiError, type ArgsOf, type SafePlateApi } from "../api";
import { distanceM } from "../places";
import { LATEST_CATEGORIES } from "../results";
import { CITY_INSIGHT, CITY_STATS, CANON, NEIGHBORHOOD_INSIGHTS, NEIGHBORHOODS, neighborhoodById, VIOLATION_CATEGORIES } from "./city";
import { ALERT_ON, clearStoredState, loadState, saveState, seedFollowerIds, seedState, type DbState, type StoredAlert } from "./db";
import { historyOf, RESULT_TYPES, resultOf, VIOLATION_TYPES, violationTypeByCode, type MockVisit } from "./history";
import { addressOf, businessNameOf, CHAINS, CUISINE_GROUPS, cuisineGroupOf, cuisineOf, licenseCategoryOf, place, rng, roster, type RosterPlace } from "./roster";
import { RISK_CHANGES, seedReviews, type MockUser, type SeedReview } from "./seed";
import { bostonDate, bostonDateTime, DATA_AS_OF, daysBetween, minusDays, mockNowMs } from "./time";

/* ------------------------------------------------------------------ options */

export type LatencySetting = number | readonly [min: number, max: number];
export type ErrorSetting = "*" | Partial<Record<RouteName, number>>;
export interface MockOptions {
  /** fixed ms, or a [min, max] range drawn from a seeded sequence; default [350, 700] */
  latency?: LatencySetting;
  /** routes that fail with a 503 mock_error, each with a rate 0–1 (1 = every call); default none */
  errors?: ErrorSetting;
  /** seed for the latency and error sequences */
  seed?: number;
  /** keep the mock database in sessionStorage (default: true in a browser) */
  persist?: boolean;
  /** read ?latency and ?mockError from the page URL (default true) */
  readUrl?: boolean;
}
export interface MockControl {
  configure(o: Pick<MockOptions, "latency" | "errors" | "seed">): void;
  /** back to the seed data (signed out, Sam's follows and alerts) */
  reset(): void;
  /** current settings, for a dev overlay */
  settings(): { latency: LatencySetting; errors: ErrorSetting };
  /** sign in as a seeded demo account (the real app signs in with Google instead) */
  signInAs(email: string): User;
}
export type MockApi = SafePlateApi & { readonly control: MockControl };

const ROUTE_NAMES = Object.keys(routes) as RouteName[];

function fromUrl(): Pick<MockOptions, "latency" | "errors"> {
  if (typeof window === "undefined" || !window.location) return {};
  const q = new URLSearchParams(window.location.search);
  const out: Pick<MockOptions, "latency" | "errors"> = {};
  const lat = q.get("latency");
  if (lat != null && /^\d{1,5}$/.test(lat)) out.latency = Number(lat);
  const err = q.get("mockError");
  if (err) {
    if (err.trim() === "*") out.errors = "*";
    else {
      const map: Partial<Record<RouteName, number>> = {};
      for (const part of err.split(",")) {
        const [name, rate] = part.trim().split(":");
        if (name && (ROUTE_NAMES as string[]).includes(name)) map[name as RouteName] = rate ? Math.max(0, Math.min(1, Number(rate) || 0)) : 1;
      }
      out.errors = map;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ helpers */

const clone = <T>(x: T): T => structuredClone(x);
const round1 = (x: number) => Math.round(x * 10) / 10;

function parseIn<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const where = issue?.path.length ? issue.path.join(".") + ": " : "";
  throw new ApiError(400, "validation_error", where + (issue?.message ?? "Invalid request."));
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** fn_search_key: lower case, accents off, apostrophes dropped ("Joe's" -> "joes"), any other run of non-letters ("&") a space. */
export const searchKey = (s: string) => norm(s).replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const FILLER = new Set(["and", "the", "of", "at", "n"]);
/** The query's words in search normal form, filler words dropped (unless that leaves none), and the key without them. */
export function queryWords(q: string): { key: string; words: string[] } {
  const key = searchKey(q);
  const all = [...new Set(key.split(" ").filter(Boolean))];
  const words = all.filter((w) => !FILLER.has(w));
  if (!words.length) return { key, words: all };
  return { key: key.split(" ").filter((w) => !FILLER.has(w)).join(" "), words };
}
/** a word starts a word somewhere in `key` (LIKE '% w%') */
const startsWord = (key: string, w: string) => (" " + key).includes(" " + w);
const SX: Record<string, string> = { b: "1", f: "1", p: "1", v: "1", c: "2", g: "2", j: "2", k: "2", q: "2", s: "2", x: "2", z: "2", d: "3", t: "3", l: "4", m: "5", n: "5", r: "6" };
/** MySQL SOUNDEX (the original algorithm: vowels dropped first, then repeats; at least 4 characters, not cut at 4). */
export function soundex(word: string): string {
  const s = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return "";
  let out = s[0]!.toUpperCase(), last = SX[s[0]!] ?? "";
  for (const ch of s.slice(1)) {
    const d = SX[ch];
    if (!d || d === last) continue;
    out += d;
    last = d;
  }
  return out.padEnd(4, "0");
}
/** a query word (4+ letters) sounds like a word of the name (3+ letters, length within 2) */
const soundsLike = (nameKey: string, w: string) => {
  if (w.length < 4) return false;
  const sx = soundex(w);
  return nameKey.split(" ").some((nw) => nw.length >= 3 && Math.abs(nw.length - w.length) <= 2 && soundex(nw) === sx);
};
const groupLabel = (id: string | null) => CUISINE_GROUPS.find((g) => g.id === id)?.label ?? "";

/** v_risk_score (docs/ARCHITECTURE.md 4.4), used only to move a roster estimate when /admin adds a visit. */
function riskFormula(visits: readonly MockVisit[]): number {
  const W = { 1: 1, 2: 3, 3: 5 } as const;
  let V = 0, F = 0, fails = 0;
  for (const v of visits) {
    const months = daysBetween(v.date, DATA_AS_OF) / 30.44;
    if (months < 0 || months > 24) continue;
    const r = 1 - months / 24;
    for (const x of v.violations) V += W[x.severity] * r;
    if (v.result === "fail") { F += 8 * r; fails++; }
  }
  const R = fails >= 2 ? 12 : 0;
  return 100 * (1 - Math.exp(-(V + F + R) / 40)); // K = 40, as db/schema/04_views.sql
}

/* ------------------------------------------------------------------ the adapter */

export function createMockApi(options: MockOptions = {}): MockApi {
  const persist = options.persist ?? typeof window !== "undefined";
  const url = options.readUrl === false ? {} : fromUrl();
  let latency: LatencySetting = url.latency ?? options.latency ?? [350, 700];
  let errors: ErrorSetting = url.errors ?? options.errors ?? {};
  let seq = rng(options.seed ?? 42);
  let db: DbState = loadState(persist);
  const commit = () => saveState(db, persist);

  /* ---------------------------------------------------------------- derived rows */

  const visitsOf = (p: RosterPlace): MockVisit[] => {
    const base = historyOf(p).visits;
    const added = db.addedInspections[p.id];
    return added?.length ? [...added, ...base].sort((a, b) => b.date.localeCompare(a.date) || b.inspectionId - a.inspectionId) : base;
  };
  const riskOf = (p: RosterPlace): number => {
    const added = db.addedInspections[p.id];
    if (!added?.length) return p.risk;
    const base = historyOf(p).visits;
    return Math.max(0, Math.min(100, Math.round(p.risk + riskFormula(visitsOf(p)) - riskFormula(base))));
  };
  const latestOf = (v: MockVisit): LatestResult => {
    const t = resultOf(v.code);
    return { code: t.code, label: t.label, category: t.category, date: v.date, violationCount: v.violations.length, criticalCount: v.violations.filter((x) => x.severity === 3).length };
  };
  /** pass / fail / closed visits only (v_latest_inspection): "other" rows show in the history, never as a result */
  const decided = (visits: readonly MockVisit[]) => visits.filter((v) => v.result !== "other");
  const toInspection = (v: MockVisit): Inspection => {
    const t = resultOf(v.code);
    return {
      inspectionId: v.inspectionId, date: v.date, result: { code: t.code, label: t.label, category: t.category },
      violations: v.violations.map((x) => ({ id: v.inspectionId * 100 + x.n, code: x.code, description: x.description, severity: x.severity, category: x.category, status: x.status, comments: x.comments, plain: x.plain })),
    };
  };

  function summary(p: RosterPlace): EstablishmentSummary {
    const visits = visitsOf(p);
    const results = decided(visits);
    const addr = addressOf(p);
    return {
      licenseNo: p.id, businessName: businessNameOf(p), dbaName: null, address: addr.street, zip: addr.zip, neighborhood: p.neighborhood,
      latitude: p.lat, longitude: p.lng, chainId: p.chainId,
      latestResult: results[0] ? latestOf(results[0]) : null,
      riskScore: riskOf(p),
      // the City publishes no photos: the UI picks an illustrative one from the cuisine group, or the designed tile
      photoUrl: null,
      cuisine: cuisineOf(p), cuisineGroup: cuisineGroupOf(p),
      recentResults: results.slice(0, 5).map(latestOf),
      inspectionCount: visits.length,
    };
  }

  const usersFollowing = (licenseNo: string) => db.users.filter((u) => db.follows[u.userId]?.[licenseNo]);
  const reviewsOf = (licenseNo: string): SeedReview[] => {
    const gone = new Set(db.deletedReviewIds);
    return [...db.addedReviews, ...seedReviews()].filter((r) => r.licenseNo === licenseNo && !gone.has(r.reviewId)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  };
  const toReview = (r: SeedReview, me: number | null = db.sessionUserId): Review => ({
    reviewId: r.reviewId, userName: r.userName, rating: r.rating, body: r.body, createdAt: r.createdAt,
    ...(me != null && r.userId === me ? { mine: true } : {}),
  });

  const median = (xs: number[]) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : null; };
  /** the median of whole days (an even count averages the middle two, rounded), like the API */
  const medianDays = (xs: number[]) => {
    const s = xs.slice().sort((a, b) => a - b);
    if (!s.length) return null;
    const m = s.length >> 1;
    return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
  };
  function scope(kind: RiskScope["scope"], label: string, list: RosterPlace[]): RiskScope {
    const points = list.map((q) => ({ licenseNo: q.id, name: q.name, risk: riskOf(q) }));
    return { scope: kind, label, median: median(points.map((x) => x.risk)), count: points.length, points };
  }

  function detail(p: RosterPlace): EstablishmentDetail {
    const s = summary(p);
    const chain = p.chainId ? CHAINS.find((c) => c.chainId === p.chainId)! : null;
    const reviews = reviewsOf(p.id);
    const all = roster().all;
    const followers = historyOf(p).followerCount - (seedFollowerIds().has(p.id) ? 1 : 0) + usersFollowing(p.id).length;
    return {
      ...s,
      licenseCategory: licenseCategoryOf(p), licenseStatus: "Active",
      chain: chain ? { id: chain.chainId, name: chain.chainName } : null,
      chainLocationCount: chain ? all.filter((q) => q.chainId === chain.chainId).length : null,
      followerCount: Math.max(0, followers),
      reviewSummary: { count: reviews.length, average: reviews.length ? round1(reviews.reduce((t, r) => t + r.rating, 0) / reviews.length) : null },
      riskChange: (p.source === "lab" && RISK_CHANGES[p.name]) || null,
      riskCompare: [scope("city", "Boston", all), scope("neighborhood", p.neighborhood, all.filter((q) => q.neighborhood === p.neighborhood))],
    };
  }

  const placeOr404 = (licenseNo: string) => {
    const p = roster().byId.get(licenseNo);
    if (!p) throw new ApiError(404, "not_found", "No establishment with that license number.");
    return p;
  };

  /* ---------------------------------------------------------------- auth */

  const currentUser = (): MockUser | null => db.users.find((u) => u.userId === db.sessionUserId) ?? null;
  const requireUser = (): MockUser => {
    const u = currentUser();
    if (!u) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    return u;
  };
  const requireAdmin = (): MockUser => {
    const u = requireUser();
    if (u.role !== "admin") throw new ApiError(403, "forbidden", "This needs an admin account.");
    return u;
  };
  const toUser = (u: MockUser): User => ({ userId: u.userId, name: u.name, email: u.email, role: u.role });
  const randomToken = () => {
    const b = new Uint8Array(32);
    globalThis.crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  };

  /* ---------------------------------------------------------------- follows + alerts */

  function toFollow(licenseNo: string, followedAt: string): Follow | null {
    const p = roster().byId.get(licenseNo);
    if (!p) return null;
    const s = summary(p);
    return { licenseNo, businessName: s.businessName, neighborhood: p.neighborhood, followedAt, latestResult: s.latestResult, riskScore: s.riskScore, establishment: s };
  }
  function toAlert(a: StoredAlert): Alert | null {
    const p = roster().byId.get(a.licenseNo);
    if (!p) return null;
    const visits = visitsOf(p);
    const i = Math.max(0, visits.findIndex((v) => v.inspectionId === a.inspectionId));
    const visit = visits[i]!;
    const prev = decided(visits.slice(i + 1))[0] ?? null;
    const t = resultOf(visit.code);
    return {
      alertId: a.alertId, inspectionId: visit.inspectionId, licenseNo: p.id, businessName: businessNameOf(p), inspectionDate: visit.date,
      result: { code: t.code, label: t.label, category: t.category }, createdAt: a.createdAt, isRead: a.isRead,
      previousResult: prev ? latestOf(prev) : null,
      violationCount: visit.violations.length, criticalCount: visit.violations.filter((x) => x.severity === 3).length,
      establishment: summary(p),
    };
  }

  /* ---------------------------------------------------------------- search */

  // v_search_text: each place's name, and everything about it (name + cuisine + neighborhood + street), in search normal form
  const hay = new Map<string, { name: string; all: string }>();
  const haystack = (p: RosterPlace) => {
    let h = hay.get(p.id);
    if (!h) {
      const name = searchKey(businessNameOf(p));
      hay.set(p.id, (h = { name, all: searchKey([businessNameOf(p), cuisineOf(p) ?? "", groupLabel(cuisineGroupOf(p)), p.neighborhood, addressOf(p).street].join(" ")) }));
    }
    return h;
  };
  const yearAgo = minusDays(DATA_AS_OF, 365);

  type Facet = "result" | "hood" | "cuisine" | "within";
  /**
   * sp_search: q's words (normal form, filler words dropped) each start a word in the place's text. When no place
   * matches every word (with the filters), a word may instead sound like a name word (tier 2); when still nothing,
   * places matching any name word (tier 3). Either fallback sets similar = true ("showing similar names").
   */
  function search(q: z.output<typeof SearchQuery>): ResponseOf<"search"> {
    const point = q.lat != null && q.lng != null ? { lat: q.lat, lng: q.lng } : undefined;
    const { key, words } = q.q ? queryWords(q.q) : { key: "", words: [] as string[] };
    const results = new Set<ResultCategory>([...(q.results ?? []), ...(q.result ? [q.result] : [])]);
    const hoodIds = new Set<number>([...(q.neighborhoods ?? []), ...(q.neighborhood ? [q.neighborhood] : [])]);
    const hoods = new Set([...hoodIds].map((id) => neighborhoodById.get(id)?.name).filter((x): x is string => !!x));
    const cuisines = new Set(q.cuisines ?? []);
    const since = q.withinDays ? minusDays(DATA_AS_OF, q.withinDays) : null;
    const lo = q.riskMin ?? 0, hi = q.riskMax ?? 100;

    const cited = (visits: readonly MockVisit[], slug: string) => visits.some((v) => v.date >= yearAgo && v.violations.some((x) => x.category === slug));
    const rows = roster().all.map((p) => {
      const v = visitsOf(p);
      const h = haystack(p);
      const hits = words.filter((w) => startsWord(h.all, w)).length;
      const nameHits = words.filter((w) => startsWord(h.name, w)).length;
      return { p, name: businessNameOf(p), latest: decided(v)[0]!, risk: riskOf(p), visits: v, dist: point ? distanceM(point, p) : 0, h, hits, nameHits, sound: 0, okQ: true, rel: 0 };
    });
    type Row = (typeof rows)[number];
    const filters = (r: Row, skip: Facet | null) => {
      if (skip !== "result" && results.size && !results.has(r.latest.result)) return false;
      if (r.risk < lo || r.risk > hi) return false;
      if (skip !== "hood" && hoodIds.size && !hoods.has(r.p.neighborhood)) return false;
      if (skip !== "cuisine" && cuisines.size && !cuisines.has(cuisineGroupOf(r.p) ?? "")) return false;
      if (skip !== "within" && since && r.latest.date < since) return false;
      if (q.violation && !cited(r.visits, q.violation)) return false;
      if (q.excludeViolation && cited(r.visits, q.excludeViolation)) return false;
      return true;
    };
    let similar = false;
    if (words.length) {
      for (const r of rows) r.okQ = r.hits === words.length;
      if (!rows.some((r) => r.okQ && filters(r, null))) {
        similar = true;
        for (const r of rows) {
          r.sound = words.filter((w) => !startsWord(r.h.all, w) && soundsLike(r.h.name, w)).length;
          r.okQ = r.hits + r.sound === words.length;
        }
        if (!rows.some((r) => r.okQ && filters(r, null))) for (const r of rows) r.okQ = r.nameHits + r.sound >= 1;
      }
      for (const r of rows) r.rel = 10 * Number(r.h.name.startsWith(key)) + 6 * Number(startsWord(r.h.name, key)) + 3 * r.nameHits + r.hits + r.sound;
    }
    const match = (r: Row, skip: Facet | null) => r.okQ && filters(r, skip);
    const out = rows.filter((r) => match(r, null));
    const near = (a: Row, b: Row) => (point ? a.dist - b.dist : 0) || a.name.localeCompare(b.name);
    const sorters: Record<z.output<typeof SearchQuery>["sort"], (a: Row, b: Row) => number> = {
      // with a point: nearest first (the Search design's "Nearest") after the best name matches; without: newest result first
      relevance: (a, b) => (words.length ? b.rel - a.rel : 0) || (point ? near(a, b) : b.latest.date.localeCompare(a.latest.date) || a.name.localeCompare(b.name)),
      name: (a, b) => a.name.localeCompare(b.name) || a.p.neighborhood.localeCompare(b.p.neighborhood),
      risk: (a, b) => a.risk - b.risk || near(a, b),
      recent: (a, b) => b.latest.date.localeCompare(a.latest.date) || near(a, b),
    };
    out.sort(sorters[q.sort]);

    const pool = (skip: Facet) => rows.filter((r) => match(r, skip));
    const byResult = pool("result"), byHood = pool("hood"), byCuisine = pool("cuisine"), byWithin = pool("within");
    const facets: SearchFacets = {
      result: LATEST_CATEGORIES.map((value) => ({ value, count: byResult.filter((r) => r.latest.result === value).length })),
      neighborhood: NEIGHBORHOODS.map((n) => ({ id: n.id, name: n.name, count: byHood.filter((r) => r.p.neighborhood === n.name).length })),
      cuisine: CUISINE_GROUPS.map((g) => ({ value: g.id, count: byCuisine.filter((r) => cuisineGroupOf(r.p) === g.id).length })),
      withinDays: [30, 90, 180, 365].map((days) => { const s = minusDays(DATA_AS_OF, days); return { days, count: byWithin.filter((r) => r.latest.date >= s).length }; }),
    };
    return {
      items: out.slice(q.offset, q.offset + q.limit).map((r) => summary(r.p)),
      total: out.length, limit: q.limit, offset: q.offset, facets, similar,
    };
  }

  /**
   * sp_suggest: places whose NAME has every word at a word start (sound-alikes when none do), names starting with q
   * first, then nearest (or A to Z); cuisine labels and neighborhoods with a word starting with q, most places first.
   */
  function suggest(q: z.output<typeof SuggestQuery>): ResponseOf<"suggest"> {
    const point = q.lat != null && q.lng != null ? { lat: q.lat, lng: q.lng } : null;
    const { key, words } = queryWords(q.q);
    const all = roster().all;
    const rows = words.length ? all.map((p) => {
      const name = haystack(p).name;
      return { p, name, prefix: words.filter((w) => startsWord(name, w)).length, sound: 0, starts: name.startsWith(key), d: point ? distanceM(point, p) : null };
    }) : [];
    let hits = rows.filter((r) => r.prefix === words.length);
    if (!hits.length) {
      // close spellings, only when nothing matched as typed
      for (const r of rows) r.sound = words.filter((w) => soundsLike(r.name, w)).length;
      hits = rows.filter((r) => r.sound > 0 && r.prefix + r.sound >= words.length);
    }
    hits.sort((a, b) => Number(b.starts) - Number(a.starts) || b.prefix - a.prefix || (a.d ?? 1e9) - (b.d ?? 1e9) || businessNameOf(a.p).localeCompare(businessNameOf(b.p)));
    const places = hits.slice(0, q.limit).map((r) => {
      const latest = decided(visitsOf(r.p))[0];
      const l = latest ? latestOf(latest) : null;
      return {
        licenseNo: r.p.id, businessName: businessNameOf(r.p), neighborhood: r.p.neighborhood,
        latestResult: l ? { code: l.code, label: l.label, category: l.category, date: l.date } : null,
        distanceM: r.d == null ? null : Math.round(r.d),
      };
    });
    const labels = new Map<string, { label: string; group: string; count: number }>();
    for (const p of all) {
      const label = cuisineOf(p), group = cuisineGroupOf(p);
      if (!label || !group) continue;
      const k = `${label}|${group}`;
      const c = labels.get(k) ?? { label, group, count: 0 };
      c.count++;
      labels.set(k, c);
    }
    const mostFirst = <T extends { count: number }>(name: (x: T) => string) => (a: T, b: T) => b.count - a.count || name(a).localeCompare(name(b));
    const cuisines = key ? [...labels.values()].filter((c) => startsWord(searchKey(c.label), key)).sort(mostFirst((c) => c.label)).slice(0, 3) : [];
    const neighborhoods = key
      ? NEIGHBORHOODS.filter((n) => startsWord(searchKey(n.name), key)).map((n) => ({ id: n.id, name: n.name, count: all.filter((p) => p.neighborhood === n.name).length })).sort(mostFirst((n) => n.name)).slice(0, 3)
      : [];
    return { places, cuisines, neighborhoods };
  }

  /* ---------------------------------------------------------------- handlers, one per route */

  type Handlers = { [R in RouteName]: (...args: ArgsOf<R>) => ResponseOf<R> };
  const ok = { ok: true } as const;

  const handlers: Handlers = {
    health: () => ({ status: "ok", db: "up" }),
    meta: () => ({ lastLoadedAt: CANON.lastLoadedAt, asOf: CANON.asOf, stats: CITY_STATS }),

    nearby: (query) => {
      const q = parseIn(NearbyQuery, query);
      const from = { lat: q.lat, lng: q.lng };
      const items = roster().all
        .map((p) => ({ p, d: distanceM(from, p) }))
        .filter((x) => x.d <= q.radius)
        .sort((a, b) => a.d - b.d || a.p.name.localeCompare(b.p.name))
        .slice(0, q.limit)
        .map(({ p, d }) => ({ ...summary(p), distanceM: Math.round(d) }));
      return { items };
    },
    search: (query) => search(parseIn(SearchQuery, query)),
    suggest: (query) => suggest(parseIn(SuggestQuery, query)),
    establishment: (params) => detail(placeOr404(parseIn(LicenseNoParams, params).licenseNo)),
    inspections: (params) => ({ items: visitsOf(placeOr404(parseIn(LicenseNoParams, params).licenseNo)).map(toInspection) }),
    reviews: (params) => ({ items: reviewsOf(placeOr404(parseIn(LicenseNoParams, params).licenseNo).id).map((r) => toReview(r)) }),
    addReview: (params, body) => {
      const u = requireUser();
      const p = placeOr404(parseIn(LicenseNoParams, params).licenseNo);
      const b = parseIn(ReviewBody, body);
      const createdAt = bostonDateTime(mockNowMs());
      // UNIQUE (user_id, license_no): posting again replaces the person's review (same id, new rating, text and date)
      const mine = db.addedReviews.find((r) => r.licenseNo === p.id && r.userId === u.userId);
      if (mine) {
        Object.assign(mine, { rating: b.rating, body: b.body, createdAt, userName: u.name });
        db.addedReviews = [mine, ...db.addedReviews.filter((r) => r !== mine)];
        commit();
        return toReview(mine, u.userId);
      }
      const r: SeedReview = { reviewId: db.next.reviewId++, licenseNo: p.id, userId: u.userId, userName: u.name, rating: b.rating, body: b.body, createdAt };
      db.addedReviews.unshift(r);
      commit();
      return toReview(r, u.userId);
    },

    chains: () => ({ items: CHAINS.map((c) => ({ chainId: c.chainId, chainName: c.chainName, locationCount: roster().all.filter((p) => p.chainId === c.chainId).length })) }),
    chainCompare: (params) => {
      const { id } = parseIn(IdParams, params);
      const c = CHAINS.find((x) => x.chainId === id);
      if (!c) throw new ApiError(404, "not_found", "No chain with that id.");
      const locations = roster().all.filter((p) => p.chainId === id).sort((a, b) => a.neighborhood.localeCompare(b.neighborhood) || a.id.localeCompare(b.id)).map((p) => summary(p));
      return { chain: { chainId: c.chainId, chainName: c.chainName, locationCount: locations.length }, locations };
    },
    /**
     * v_neighborhood_summary: each neighborhood's licensed places (the canonical count, as Insights), the average
     * position of its roster places (`center`) and its most recent pass / fail / closed inspection (`latest`).
     */
    neighborhoods: () => {
      const places = new Map(NEIGHBORHOOD_INSIGHTS.map((x) => [x.neighborhood.id, x.establishments]));
      return {
        items: NEIGHBORHOODS.map((n) => {
          const here = roster().all.filter((p) => p.neighborhood === n.name);
          let latest: { p: RosterPlace; v: MockVisit } | null = null;
          for (const p of here) {
            const v = decided(visitsOf(p))[0];
            if (v && (!latest || v.date > latest.v.date || (v.date === latest.v.date && p.id < latest.p.id))) latest = { p, v };
          }
          const center = here.length
            ? { lat: Math.round((here.reduce((s, p) => s + p.lat, 0) / here.length) * 1e6) / 1e6, lng: Math.round((here.reduce((s, p) => s + p.lng, 0) / here.length) * 1e6) / 1e6 }
            : null;
          return {
            ...n, places: places.get(n.id) ?? here.length, center,
            latest: latest ? { licenseNo: latest.p.id, businessName: businessNameOf(latest.p), result: latestOf(latest.v) } : null,
          };
        }),
      };
    },
    violationCategories: () => ({ items: VIOLATION_CATEGORIES.map((c) => ({ ...c })) }),
    violationTypes: () => ({ items: VIOLATION_TYPES.map((v) => ({ code: v.code, description: v.description, plain: v.plain, severity: v.severity, category: v.category })) }),

    recovery: (query) => {
      // v_recovery: one row per failed inspection with the next pass after it (and whether the next visit failed again)
      const q = parseIn(RecoveryQuery, query);
      const hood = q.neighborhood != null ? neighborhoodById.get(q.neighborhood)?.name ?? "\u0000" : null;
      const rows: RecoveryInsight[] = [];
      for (const p of roster().all) {
        if (hood && p.neighborhood !== hood) continue;
        const v = decided(visitsOf(p)); // newest first, pass / fail / closed only
        let est: EstablishmentSummary | null = null;
        v.forEach((x, i) => {
          if (x.result !== "fail") return;
          const later = v.slice(0, i).reverse(); // oldest first
          const next = later.find((y) => y.result === "pass") ?? null;
          rows.push({
            licenseNo: p.id, businessName: businessNameOf(p), failDate: x.date, nextPassDate: next?.date ?? null,
            daysToRecover: next ? daysBetween(x.date, next.date) : null,
            isRepeatFailure: later[0]?.result === "fail",
            establishment: (est ??= summary(p)),
          });
        });
      }
      rows.sort((a, b) => b.failDate.localeCompare(a.failDate) || a.businessName.localeCompare(b.businessName));
      const inYear = rows.filter((r) => r.failDate >= yearAgo && r.failDate <= DATA_AS_OF);
      const recovered = inYear.filter((r) => r.daysToRecover != null);
      const summaryRow: RecoverySummary = {
        failedInspections: inYear.length,
        recoveredShare: inYear.length ? Math.round((recovered.length / inYear.length) * 10_000) / 10_000 : null,
        medianDaysToRecover: medianDays(recovered.map((r) => r.daysToRecover!)),
        repeatPlaces: new Set(inYear.filter((r) => r.isRepeatFailure).map((r) => r.licenseNo)).size,
      };
      const onePerPlace = (list: RecoveryInsight[]) => { const seen = new Set<string>(); return list.filter((r) => !seen.has(r.licenseNo) && !!seen.add(r.licenseNo)); };
      const items =
        q.kind === "improved"
          // latest result is a pass after a fail: the place's most recent fail, newest first
          ? onePerPlace(rows).filter((r) => r.nextPassDate && r.establishment?.latestResult?.category === "pass")
          : q.kind === "repeat"
            // the next inspection after a fail (in the 12 months) was another fail: one row per place, its latest such fail
            ? onePerPlace(inYear.filter((r) => r.isRepeatFailure))
            : inYear;
      return { items: items.slice(0, q.limit), summary: summaryRow };
    },
    reviewsVsInspections: (query) => {
      const { minReviews } = parseIn(MinReviewsQuery, query);
      const items = roster().all
        .map((p) => ({ p, reviews: reviewsOf(p.id) }))
        .filter((x) => x.reviews.length >= minReviews)
        .map(({ p, reviews }) => {
          const s = summary(p);
          return { licenseNo: p.id, businessName: s.businessName, reviewCount: reviews.length, averageRating: round1(reviews.reduce((t, r) => t + r.rating, 0) / reviews.length), riskScore: s.riskScore, latestResult: s.latestResult };
        })
        .sort((a, b) => b.reviewCount - a.reviewCount || a.businessName.localeCompare(b.businessName));
      return { items };
    },
    neighborhoodInsights: () => ({ items: clone([...NEIGHBORHOOD_INSIGHTS]), city: clone(CITY_INSIGHT) }),

    logout: () => {
      requireUser();
      db.sessionUserId = null;
      commit();
      return ok;
    },
    me: () => toUser(requireUser()),
    csrf: () => ({ token: randomToken() }),

    follows: () => {
      const u = requireUser();
      const items = Object.entries(db.follows[u.userId] ?? {}).map(([lic, at]) => toFollow(lic, at)).filter((f): f is Follow => !!f);
      // newest City result first (design-lab app.js follows())
      items.sort((a, b) => (b.latestResult?.date ?? "").localeCompare(a.latestResult?.date ?? "") || a.businessName.localeCompare(b.businessName));
      return { items };
    },
    follow: (body) => {
      const u = requireUser();
      const { licenseNo } = parseIn(FollowBody, body);
      placeOr404(licenseNo);
      const mine = (db.follows[u.userId] ??= {});
      mine[licenseNo] ??= bostonDateTime(mockNowMs()); // PK(user_id, license_no): following twice is a no-op
      commit();
      return toFollow(licenseNo, mine[licenseNo]!)!;
    },
    unfollow: (params) => {
      const u = requireUser();
      const { licenseNo } = parseIn(LicenseNoParams, params);
      const mine = db.follows[u.userId];
      if (mine) delete mine[licenseNo]; // unfollowing twice is a no-op
      commit();
      return ok;
    },
    alerts: () => {
      const u = requireUser();
      const mine = db.alerts.filter((a) => a.userId === u.userId).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.alertId - a.alertId);
      const items = mine.map(toAlert).filter((a): a is Alert => !!a);
      return { items, unread: items.filter((a) => !a.isRead).length };
    },
    readAlert: (params) => {
      const u = requireUser();
      const { id } = parseIn(IdParams, params);
      const a = db.alerts.find((x) => x.alertId === id && x.userId === u.userId); // WHERE alert_id = ? AND user_id = ?
      if (!a) throw new ApiError(404, "not_found", "No alert with that id.");
      a.isRead = true;
      commit();
      return ok;
    },
    deleteMe: () => {
      const u = requireUser();
      // ON DELETE CASCADE: follows, alerts, reviews, sessions
      db.users = db.users.filter((x) => x.userId !== u.userId);
      delete db.follows[u.userId];
      db.alerts = db.alerts.filter((a) => a.userId !== u.userId);
      db.addedReviews = db.addedReviews.filter((r) => r.userId !== u.userId);
      db.sessionUserId = null;
      commit();
      return ok;
    },

    adminInspection: (body) => {
      requireAdmin();
      const b = parseIn(AdminInspectionBody, body);
      const p = placeOr404(b.licenseNo);
      const type = RESULT_TYPES.find((t) => t.code === b.resultCode);
      if (!type) throw new ApiError(400, "validation_error", `resultCode: unknown result code (use ${RESULT_TYPES.map((t) => t.code).join(", ")}).`);
      if (b.date > bostonDate(mockNowMs())) throw new ApiError(400, "validation_error", "date: an inspection can't be in the future.");
      if (visitsOf(p).some((v) => v.date === b.date)) throw new ApiError(409, "conflict", "This establishment already has an inspection on that date.");
      const violations = b.violations.map((x, i) => {
        const t = violationTypeByCode.get(x.code);
        if (!t) throw new ApiError(400, "validation_error", `violations.${i}.code: unknown violation code.`);
        return { ...t, n: i + 1, status: (x.status === "Corrected" ? "Corrected" : "Cited") as "Corrected" | "Cited", comments: x.comments?.trim() || null };
      });
      const visit: MockVisit = { inspectionId: db.next.inspectionId++, date: b.date, result: type.category, code: type.code, violations };
      (db.addedInspections[p.id] ??= []).unshift(visit);
      // trg_inspection_after_insert: a fail or closed result → one alert per follower of this license
      let alertsCreated = 0;
      if (ALERT_ON.has(type.category)) {
        const createdAt = bostonDateTime(mockNowMs());
        for (const u of usersFollowing(p.id)) {
          db.alerts.push({ alertId: db.next.alertId++, userId: u.userId, licenseNo: p.id, inspectionId: visit.inspectionId, createdAt, isRead: false });
          alertsCreated++;
        }
      }
      commit();
      return { inspectionId: visit.inspectionId, alertsCreated };
    },
    adminDeleteReview: (params) => {
      requireAdmin();
      const { id } = parseIn(IdParams, params);
      const exists = !db.deletedReviewIds.includes(id) && (db.addedReviews.some((r) => r.reviewId === id) || seedReviews().some((r) => r.reviewId === id));
      if (!exists) throw new ApiError(404, "not_found", "No review with that id.");
      db.addedReviews = db.addedReviews.filter((r) => r.reviewId !== id);
      if (seedReviews().some((r) => r.reviewId === id)) db.deletedReviewIds.push(id);
      commit();
      return ok;
    },
  };

  /* ---------------------------------------------------------------- latency, injected errors, contract check */

  const delay = (): number => {
    if (typeof latency === "number") return latency;
    const [a, b] = latency;
    return a + seq() * (b - a);
  };
  const failRate = (name: RouteName) => (errors === "*" ? 1 : errors[name] ?? 0);
  const sleep = (ms: number) => (ms > 0 ? new Promise<void>((res) => setTimeout(res, ms)) : Promise.resolve());

  async function run<R extends RouteName>(name: R, args: ArgsOf<R>): Promise<ResponseOf<R>> {
    const ms = delay();
    const rate = failRate(name);
    const fail = rate >= 1 || (rate > 0 && seq() < rate);
    await sleep(ms);
    if (fail) throw new ApiError(503, "mock_error", `Simulated error for ${name} (mockError).`);
    // structuredClone keeps callers from mutating mock rows; the args are copied too
    const fn = handlers[name] as (...a: unknown[]) => ResponseOf<R>;
    const raw = fn(...(clone(args) as unknown[]));
    const parsed = routes[name].response.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(500, "bad_response", `Mock ${name} broke its response schema at ${issue?.path.join(".") || "(root)"}: ${issue?.message ?? ""}`);
    }
    return parsed.data as ResponseOf<R>;
  }

  const api = Object.fromEntries(ROUTE_NAMES.map((name) => [name, (...args: unknown[]) => run(name, args as never)])) as unknown as SafePlateApi;
  const control: MockControl = {
    configure(o) {
      if (o.latency !== undefined) latency = o.latency;
      if (o.errors !== undefined) errors = o.errors;
      if (o.seed !== undefined) seq = rng(o.seed);
    },
    reset() {
      clearStoredState();
      db = seedState();
      commit();
    },
    settings: () => ({ latency, errors }),
    signInAs(email) {
      const u = db.users.find((x) => x.email === email.trim().toLowerCase());
      if (!u) throw new ApiError(404, "not_found", "No demo account with that email.");
      db.sessionUserId = u.userId; // a new session (rotated)
      commit();
      return toUser(u);
    },
  };
  return Object.assign(api, { control });
}
