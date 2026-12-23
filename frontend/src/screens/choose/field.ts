/**
 * The finder's field (design-lab/fx/21-re-rank.js PICKED / ORDERED / rankNow), built from API rows: the nearest
 * kitchens to the location chip's point across its nearest neighborhoods (seven per neighborhood, four
 * neighborhoods, in order of their nearest kitchen). Walk time comes from the distance (fx 21: straight line × 1.25
 * at 80 m a minute), the craving group from the cuisine group. Every fact is the row's own.
 */
import type { NearbyEstablishment, ResultCategory } from "@safeplate/shared";
import { foodGroupOf, placeMediaId, walkMinutes, type FoodGroup } from "../../data";
import { placeName } from "../../ui";

export const AREAS = 4;
export const PER_AREA = 7;
export const WALK = { min: 5, max: 25, step: 5, start: 15 } as const;

export interface Plate {
  i: number;
  id: string;
  name: string;
  food: FoodGroup;
  hood: string;
  walk: number;
  pass: boolean;
  kind: ResultCategory | null;
  date: string | null;
  photoUrl: string | null;
  /** the dish photo's manifest id (null → the designed tile) */
  photo: string | null;
  /** per-plate crop so the field doesn't read as a contact sheet (fx 21: random rotation + focal point) */
  rot: number;
  zoom: number;
  ox: number;
  oy: number;
}

/** seeded PRNG (mulberry32) so the field looks the same on every visit */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** the cannoli shot is cropped to the pastry so it never reads as a flat orange disc (fx 21 ZOOM) */
const ZOOM: Record<string, number> = { "cannoli-orange": 2.3 };

export function buildField(rows: readonly NearbyEstablishment[]): { plates: Plate[]; hoods: string[] } {
  // neighborhoods in order of their nearest kitchen (rows are nearest first)
  const hoods: string[] = [];
  for (const r of rows) if (r.neighborhood && !hoods.includes(r.neighborhood)) hoods.push(r.neighborhood);
  const areas = hoods.slice(0, AREAS);
  const picked = areas.flatMap((h) =>
    rows.filter((r) => r.neighborhood === h)
      .map((r) => ({ r, walk: walkMinutes(r.distanceM) }))
      .sort((a, b) => a.walk - b.walk || placeName(a.r).localeCompare(placeName(b.r)))
      .slice(0, PER_AREA));

  // reading order with as few repeated dishes as possible within 9 places (a row of 4 / 8 and the row above):
  // seeded restarts of a greedy pass, keeping the order with the fewest repeats
  let best: typeof picked = picked, worst = Infinity;
  for (let attempt = 0; attempt < 200 && worst > 0; attempt++) {
    const rand = rng(500 + attempt);
    const pool = picked.slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
    const out: typeof picked = [];
    let bad = 0;
    while (pool.length) {
      const recent = out.slice(-9).map((o) => placeMediaId(o.r));
      let k = pool.findIndex((c) => { const id = placeMediaId(c.r); return !id || !recent.includes(id); });
      if (k < 0) { k = 0; bad++; }
      out.push(pool[k]!);
      pool.splice(k, 1);
    }
    if (bad < worst) { worst = bad; best = out; }
  }

  const rand = rng(821);
  const plates = best.map(({ r, walk }, i): Plate => {
    const photo = placeMediaId(r);
    const zoom = (photo && ZOOM[photo]) || 1.02;
    const rot = Math.round(rand() * 360), ox = Math.round(30 + rand() * 40), oy = Math.round(30 + rand() * 40);
    return {
      i, id: r.licenseNo, name: placeName(r), food: foodGroupOf(r), hood: r.neighborhood ?? "Boston", walk,
      pass: r.latestResult?.category === "pass", kind: r.latestResult?.category ?? null, date: r.latestResult?.date ?? null,
      photoUrl: r.photoUrl ?? null, photo, rot, zoom, ox: photo && ZOOM[photo] ? 50 : ox, oy: photo && ZOOM[photo] ? 50 : oy,
    };
  });
  return { plates, hoods: areas };
}

export interface Answers { walk: number | null; hood: string | null; pass: boolean | null; food: string | null }
export const NO_ANSWERS: Answers = { walk: null, hood: null, pass: null, food: null };
export const ANYWHERE = "Anywhere";

export interface Ranked { plate: Plate; m: number; level: "grid" | "match" | "near" | "far" }

/** fx 21 rankNow: matches per answer, best first (then the shorter walk, then reading order) */
export function rank(plates: Plate[], a: Answers): { order: Ranked[]; k: number; matches: number } {
  const keys = (Object.keys(a) as (keyof Answers)[]).filter((key) => a[key] != null);
  const k = keys.length;
  const ok = (p: Plate, key: keyof Answers) => {
    if (key === "walk") return p.walk <= (a.walk as number);
    if (key === "hood") return a.hood === ANYWHERE || p.hood === a.hood;
    if (key === "pass") return a.pass === false || p.pass;
    if (key === "food") return a.food === "any" || p.food === a.food;
    return true;
  };
  const scored = plates.map((plate) => ({ plate, m: keys.reduce((n, key) => n + (ok(plate, key) ? 1 : 0), 0) }));
  const sorted = k === 0 ? scored : scored.slice().sort((x, y) => y.m - x.m || x.plate.walk - y.plate.walk || x.plate.i - y.plate.i);
  const order = sorted.map((s): Ranked => ({ ...s, level: k === 0 ? "grid" : s.m === k ? "match" : s.m === k - 1 ? "near" : "far" }));
  return { order, k, matches: k ? order.filter((t) => t.level === "match").length : 0 };
}
