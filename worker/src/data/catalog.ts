/**
 * The search catalog: every ACTIVE place's search fields (about 4,100 rows, ~1 MB), read from D1 once per isolate
 * per 10 minutes and searched in memory. Search, suggestions and nearby then cost one small D1 read for the page's
 * cards instead of a scan per request. The rules are the MySQL version's sp_search / sp_suggest / sp_nearby
 * (git tag course-final, db/schema/05_procedures.sql), step for step:
 *
 * Text matching (q):
 *   1. The query is put in search normal form and split into words; filler words (and, the, of, at, n) are dropped,
 *      so "Burg and Shaw" finds "Burg & Shaw".
 *   2. A word matches a place when it starts a word anywhere in the place's text (names, cuisine, neighborhood,
 *      street), or (only when nothing matches that way) when it SOUNDS like a word in the name (SOUNDEX, 4+
 *      letters, length within 2: "pizatalia" → "Pizzatalia").
 *   3. Places matching every word are the results; if none do: sound-alikes, then names with at least half of the
 *      real words (3+ letters), and `similar` says so. A query of only symbols is matched literally in the name.
 *   4. Relevance: query starts the name (10) or a word in it (6), +3 per word in the name, +1 per word anywhere,
 *      +1 per sound-alike, + a full-text style weight for rare name words (InnoDB's tf × idf²).
 * Facet counts apply every filter except their own.
 */
import type { NeighborhoodListItem, ResultCategory, SearchQuery } from "@safeplate/shared";
import { cache } from "../cache";
import { asOfDate } from "./derive";
import { dayStart, plusDays } from "./dates";
import type { Sql } from "./sql";
import { queryWords, searchKey, soundex, startsWord } from "./text";

export interface Place {
  licenseNo: string;
  businessName: string;
  dbaName: string | null;
  nameKey: string;
  allKey: string;
  /** name words with 3+ letters, with their soundex */
  nameWords: { w: string; sx: string }[];
  hoodId: number | null;
  cuisine: string | null;
  cuisineGroup: string | null;
  latestCode: string | null;
  latestLabel: string | null;
  latestCategory: ResultCategory | null;
  latestAt: string | null;
  risk: number | null;
  lat: number | null;
  lng: number | null;
  cited: string;
}

export interface Catalog {
  places: Place[];
  hoods: { id: number; name: string }[];
  hoodName: Map<number, string>;
  asOf: string;
}

export function loadCatalog(sql: Sql): Promise<Catalog> {
  return cache.get("catalog", async () => {
    const rows = await sql.all<{
      license_no: string; business_name: string; dba_name: string | null; name_key: string; all_key: string;
      neighborhood_id: number | null; cuisine: string | null; cuisine_group: string | null; latest_code: string | null;
      latest_label: string | null; latest_category: ResultCategory | null;
      latest_at: string | null; risk_score: number | null; latitude: number | null; longitude: number | null; cited_cats: string;
    }>(
      `SELECT license_no, business_name, dba_name, name_key, all_key, neighborhood_id, cuisine, cuisine_group,
              latest_code, latest_label, latest_category, latest_at, risk_score, latitude, longitude, cited_cats
       FROM ESTABLISHMENT WHERE license_status = 'Active'`,
    );
    const hoods = await sql.all<{ id: number; name: string }>("SELECT neighborhood_id AS id, name FROM NEIGHBORHOOD ORDER BY name");
    return {
      places: rows.map((r) => ({
        licenseNo: r.license_no,
        businessName: r.business_name,
        dbaName: r.dba_name,
        nameKey: r.name_key,
        allKey: r.all_key,
        nameWords: [...new Set(r.name_key.split(" "))].filter((w) => w.length >= 3).map((w) => ({ w, sx: soundex(w) })),
        hoodId: r.neighborhood_id,
        cuisine: r.cuisine,
        cuisineGroup: r.cuisine_group,
        latestCode: r.latest_code,
        latestLabel: r.latest_label,
        latestCategory: r.latest_category,
        latestAt: r.latest_at,
        risk: r.risk_score,
        lat: r.latitude,
        lng: r.longitude,
        cited: r.cited_cats,
      })),
      hoods,
      hoodName: new Map(hoods.map((h) => [h.id, h.name])),
      asOf: await asOfDate(sql),
    };
  });
}

// ---------- shared pieces

/** ST_Distance_Sphere's great-circle distance in meters (its Earth radius, 6,370,986 m). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_370_986;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

const inBoston = (lat: number | null | undefined, lng: number | null | undefined): lat is number =>
  lat != null && lng != null && lat >= 42.0 && lat <= 42.6 && lng >= -71.4 && lng <= -70.8;

const collator = new Intl.Collator("en", { sensitivity: "base" });
const byName = (a: { businessName: string; licenseNo: string }, b: { businessName: string; licenseNo: string }) =>
  collator.compare(a.businessName, b.businessName) || (a.licenseNo < b.licenseNo ? -1 : a.licenseNo > b.licenseNo ? 1 : 0);

/** Does a query word sound like a word in this name (SOUNDEX, name word 3+ letters, lengths within 2)? */
const soundsLike = (p: Place, w: string, sx: string) => p.nameWords.some((n) => n.sx === sx && Math.abs(n.w.length - w.length) <= 2);

/** InnoDB's default full-text stopwords with 3+ letters (they never scored in MATCH ... AGAINST). */
const FT_STOP = new Set(["about", "are", "com", "for", "from", "how", "that", "the", "this", "was", "what", "when", "where", "who", "will", "with", "und", "www"]);

// ---------- nearby

/** Active places within radius meters of a point, nearest first (the point is used for this call only). */
export function nearby(cat: Catalog, lat: number, lng: number, radius: number, limit: number): { licenseNo: string; d: number }[] {
  const dLat = radius / 111_320;
  const dLng = radius / (111_320 * Math.cos((lat * Math.PI) / 180));
  const out: { licenseNo: string; d: number }[] = [];
  for (const p of cat.places) {
    if (p.lat == null || p.lng == null || Math.abs(p.lat - lat) > dLat || Math.abs(p.lng - lng) > dLng) continue;
    const d = distanceM(lat, lng, p.lat, p.lng);
    if (d <= radius) out.push({ licenseNo: p.licenseNo, d });
  }
  out.sort((a, b) => a.d - b.d || (a.licenseNo < b.licenseNo ? -1 : 1));
  return out.slice(0, limit);
}

// ---------- search

export interface SearchInput {
  q?: string | undefined;
  results: string[];
  hoods: number[];
  cuisines: string[];
  riskMin?: number | undefined;
  riskMax?: number | undefined;
  withinDays?: number | undefined;
  violation?: string | undefined;
  excludeViolation?: string | undefined;
  lat?: number | undefined;
  lng?: number | undefined;
  sort: SearchQuery["sort"];
  limit: number;
  offset: number;
}

interface Cand {
  p: Place;
  d: number | null;
  rel: number;
  okQ: boolean;
  okResult: boolean;
  okHood: boolean;
  okCuisine: boolean;
  okRisk: boolean;
  okWithin: boolean;
  okViolation: boolean;
  hits: number;
  nameHits: number;
  longHits: number;
  soundHits: number;
}

export interface SearchOutput {
  total: number;
  similar: boolean;
  page: { licenseNo: string; d: number | null }[];
  facets: {
    result: { value: ResultCategory; count: number }[];
    neighborhood: { id: number; name: string; count: number }[];
    cuisine: { value: string; count: number }[];
    withinDays: { days: 30 | 90 | 180 | 365; count: number }[];
  };
}

const RESULT_ORDER: ResultCategory[] = ["pass", "conditional", "fail", "closed"];

export function search(cat: Catalog, inp: SearchInput): SearchOutput {
  const q = inp.q?.trim() || null;
  const results = inp.results.length ? new Set(inp.results) : null;
  const hoods = inp.hoods.length ? new Set(inp.hoods) : null;
  const cuisines = inp.cuisines.length ? new Set(inp.cuisines) : null;
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
  const riskMin = inp.riskMin == null ? null : clamp(inp.riskMin, 0, 100);
  const riskMax = inp.riskMax == null ? null : clamp(inp.riskMax, 0, 100);
  const withinDays = inp.withinDays == null ? null : clamp(inp.withinDays, 1, 3650);
  const point = inBoston(inp.lat, inp.lng) ? { lat: inp.lat!, lng: inp.lng! } : null;
  const limit = clamp(inp.limit, 1, 50);
  const offset = clamp(inp.offset, 0, 10_000);
  const withinFrom = withinDays == null ? null : dayStart(plusDays(cat.asOf, -withinDays));

  let key = "";
  let words: { w: string; sx: string }[] = [];
  let literal: string | null = null;
  if (q) {
    const qw = queryWords(q);
    key = qw.key;
    words = qw.words.map((w) => ({ w, sx: soundex(w) }));
    if (words.length === 0) literal = q.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
  }
  const nWords = words.length;
  const longWords = words.filter((x) => x.w.length >= 3);
  const nLong = longWords.length;

  // full-text style weight: InnoDB ranks a term by tf × idf², idf = log10(rows / rows with the term)
  const idf = new Map<string, number>();
  for (const { w } of longWords) {
    if (FT_STOP.has(w)) continue;
    const df = cat.places.reduce((n, p) => n + (startsWord(p.nameKey, w) ? 1 : 0), 0);
    if (df > 0) idf.set(w, Math.log10(cat.places.length / df));
  }

  const lower = (s: string | null) => (s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
  const cands: Cand[] = cat.places.map((p) => {
    let ft = 0;
    for (const [w, v] of idf) {
      const tf = (" " + p.nameKey).split(" " + w).length - 1;
      ft += tf * v * v;
    }
    return {
      p,
      d: point && p.lat != null && p.lng != null ? distanceM(point.lat, point.lng, p.lat, p.lng) : null,
      rel: ft,
      okQ: !q || (literal != null && (lower(p.businessName).includes(literal) || lower(p.dbaName).includes(literal))),
      okResult: !results || (p.latestCategory != null && results.has(p.latestCategory)),
      okHood: !hoods || (p.hoodId != null && hoods.has(p.hoodId)),
      okCuisine: !cuisines || (p.cuisineGroup != null && cuisines.has(p.cuisineGroup)),
      okRisk: true,
      okWithin: withinFrom == null || (p.latestAt != null && p.latestAt >= withinFrom),
      okViolation:
        (!inp.violation || p.cited.includes(`,${inp.violation},`)) && (!inp.excludeViolation || !p.cited.includes(`,${inp.excludeViolation},`)),
      hits: 0,
      nameHits: 0,
      longHits: 0,
      soundHits: 0,
    };
  });

  const allOk = (c: Cand) => c.okQ && c.okResult && c.okHood && c.okCuisine && c.okRisk && c.okWithin && c.okViolation;
  let similar = false;

  if (nWords > 0) {
    // tier 1: every word starts a word somewhere in the place's text
    for (const c of cands) {
      for (const { w } of words) {
        if (startsWord(c.p.allKey, w)) c.hits++;
        if (startsWord(c.p.nameKey, w)) {
          c.nameHits++;
          if (w.length >= 3) c.longHits++;
        }
      }
      c.okQ = c.hits === nWords;
    }
    if (!cands.some(allOk)) {
      // tier 2: a word that didn't match may instead sound like a word in the name
      similar = true;
      for (const c of cands) {
        for (const { w, sx } of words) if (w.length >= 4 && !startsWord(c.p.allKey, w) && soundsLike(c.p, w, sx)) c.soundHits++;
        c.okQ = c.hits + c.soundHits === nWords;
      }
      // tier 3: names with at least half of the real words (3+ letters) or sound-alikes
      if (!cands.some(allOk)) for (const c of cands) c.okQ = nLong > 0 && 2 * (c.longHits + c.soundHits) >= nLong;
    }
    for (const c of cands) {
      c.rel +=
        10 * (c.p.nameKey.startsWith(key) ? 1 : 0) + 6 * (startsWord(c.p.nameKey, key) ? 1 : 0) + 3 * c.nameHits + c.hits + c.soundHits;
    }
  }

  if (riskMin != null || riskMax != null) {
    for (const c of cands) c.okRisk = c.p.risk != null && c.p.risk >= (riskMin ?? 0) && c.p.risk <= (riskMax ?? 100);
  }

  const matched = cands.filter(allOk);
  const sort = inp.sort;
  matched.sort((a, b) => {
    if (sort === "risk") {
      const x = (a.p.risk ?? 101) - (b.p.risk ?? 101);
      if (x) return x;
    } else if (sort === "recent") {
      const x = a.p.latestAt ?? "";
      const y = b.p.latestAt ?? "";
      if (x !== y) return x < y ? 1 : -1;
    } else if (sort === "relevance") {
      if (a.rel !== b.rel) return b.rel - a.rel;
    }
    if (sort !== "name") {
      const x = (a.d ?? 1e9) - (b.d ?? 1e9);
      if (x) return x;
    }
    return byName(a.p, b.p);
  });

  const except = (skip: keyof Cand) => (c: Cand) =>
    (skip === "okQ" || c.okQ) && (skip === "okResult" || c.okResult) && (skip === "okHood" || c.okHood) && (skip === "okCuisine" || c.okCuisine) &&
    c.okRisk && (skip === "okWithin" || c.okWithin) && c.okViolation;

  const resultCounts = new Map<ResultCategory, number>();
  for (const c of cands.filter(except("okResult"))) if (c.p.latestCategory) resultCounts.set(c.p.latestCategory, (resultCounts.get(c.p.latestCategory) ?? 0) + 1);
  const hoodCounts = new Map<number, number>();
  for (const c of cands.filter(except("okHood"))) if (c.p.hoodId != null) hoodCounts.set(c.p.hoodId, (hoodCounts.get(c.p.hoodId) ?? 0) + 1);
  const cuisineCounts = new Map<string, number>();
  for (const c of cands.filter(except("okCuisine"))) if (c.p.cuisineGroup) cuisineCounts.set(c.p.cuisineGroup, (cuisineCounts.get(c.p.cuisineGroup) ?? 0) + 1);
  const forWithin = cands.filter(except("okWithin"));

  return {
    total: matched.length,
    similar,
    page: matched.slice(offset, offset + limit).map((c) => ({ licenseNo: c.p.licenseNo, d: c.d })),
    facets: {
      result: [...resultCounts].sort((a, b) => RESULT_ORDER.indexOf(a[0]) - RESULT_ORDER.indexOf(b[0])).map(([value, count]) => ({ value, count })),
      neighborhood: cat.hoods.map((h) => ({ id: h.id, name: h.name, count: hoodCounts.get(h.id) ?? 0 })),
      cuisine: [...cuisineCounts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([value, count]) => ({ value, count })),
      withinDays: ([30, 90, 180, 365] as const).map((days) => {
        const from = dayStart(plusDays(cat.asOf, -days));
        return { days, count: forWithin.filter((c) => c.p.latestAt != null && c.p.latestAt >= from).length };
      }),
    },
  };
}

// ---------- suggestions while typing

export interface SuggestOutput {
  places: { p: Place; d: number | null }[];
  cuisines: { label: string; group: string; count: number }[];
  neighborhoods: { id: number; name: string; count: number }[];
}

export function suggest(cat: Catalog, q: string, lat: number | undefined, lng: number | undefined, limitIn: number): SuggestOutput {
  const limit = Math.min(10, Math.max(1, limitIn));
  const point = inBoston(lat, lng) ? { lat: lat!, lng: lng! } : null;
  const { key, words: ws } = queryWords(q);
  const words = ws.map((w) => ({ w, sx: soundex(w) }));
  const n = words.length;

  type Hit = { p: Place; prefix: number; sound: number; starts: boolean };
  const hits = new Map<string, Hit>();
  if (n > 0) {
    for (const p of cat.places) {
      const prefix = words.reduce((k, { w }) => k + (startsWord(p.nameKey, w) ? 1 : 0), 0);
      if (prefix > 0) hits.set(p.licenseNo, { p, prefix, sound: 0, starts: p.nameKey.startsWith(key) });
    }
  }
  const found = [...hits.values()].filter((h) => h.prefix === n).length;
  if (n > 0 && found === 0) {
    for (const p of cat.places) {
      const s = words.reduce((k, { w, sx }) => k + (w.length >= 4 && soundsLike(p, w, sx) ? 1 : 0), 0);
      if (s === 0) continue;
      const h = hits.get(p.licenseNo);
      if (h) h.sound = s;
      else hits.set(p.licenseNo, { p, prefix: 0, sound: s, starts: false });
    }
  }
  const places = [...hits.values()]
    .filter((h) => (found > 0 ? h.prefix === n : h.prefix + h.sound >= n))
    .map((h) => ({ ...h, d: point && h.p.lat != null && h.p.lng != null ? distanceM(point.lat, point.lng, h.p.lat, h.p.lng) : null }))
    .sort((a, b) => Number(b.starts) - Number(a.starts) || b.prefix - a.prefix || (a.d ?? 1e9) - (b.d ?? 1e9) || collator.compare(a.p.businessName, b.p.businessName))
    .slice(0, limit)
    .map(({ p, d }) => ({ p, d }));

  const cuisineCounts = new Map<string, { label: string; group: string; count: number }>();
  if (key) {
    for (const p of cat.places) {
      if (!p.cuisine || !p.cuisineGroup) continue;
      const k = `${p.cuisine}\u0000${p.cuisineGroup}`;
      const e = cuisineCounts.get(k) ?? { label: p.cuisine, group: p.cuisineGroup, count: 0 };
      e.count++;
      cuisineCounts.set(k, e);
    }
  }
  const cuisines = [...cuisineCounts.values()]
    .filter((c) => startsWord(searchKey(c.label), key))
    .sort((a, b) => b.count - a.count || collator.compare(a.label, b.label))
    .slice(0, 3);

  const hoodCounts = new Map<number, number>();
  for (const p of cat.places) if (p.hoodId != null) hoodCounts.set(p.hoodId, (hoodCounts.get(p.hoodId) ?? 0) + 1);
  const neighborhoods = key
    ? cat.hoods
        .filter((h) => (hoodCounts.get(h.id) ?? 0) > 0 && startsWord(searchKey(h.name), key))
        .map((h) => ({ id: h.id, name: h.name, count: hoodCounts.get(h.id)! }))
        .sort((a, b) => b.count - a.count || collator.compare(a.name, b.name))
        .slice(0, 3)
    : [];

  return { places, cuisines, neighborhoods };
}

export type { NeighborhoodListItem };
