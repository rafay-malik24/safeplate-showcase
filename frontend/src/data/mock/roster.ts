/**
 * The canonical mock roster, ported from design-lab/lab.js (`rng`, `canon()`, `LAB.mock.places`) and
 * design-lab/app.js (cuisine, addresses, chains). A name always has the same license no., neighborhood,
 * coordinates, latest result, date, violation counts and risk estimate as in the lab (verified against the
 * lab's own code by scripts/check-mock.ts fixtures). Every business name is invented.
 *
 * Three sources, labelled on each place:
 * - "lab": the lab's 360 places (every FIRST × SECOND name once), in roster order;
 * - "chain": extra locations of the lab's three chains (the lab names their location counts but lists one);
 * - "supplement": four places in each of the six areas the lab's clusters never reach, so every neighborhood has
 *   kitchens. Not in the lab; same generator, separate seed and names.
 *
 * Like the City's data (db/schema/02_lookups.sql): 22 neighborhoods (the lab's "Seaport" is South Boston
 * Waterfront; the Bay Village supplement sits in Back Bay's ZIP), business names as published (chain locations
 * carry a store number, the supplement's names are ALL CAPS; see businessNameOf), and a cuisine only when the name
 * has a keyword (cuisineOf), so many places have none.
 */
import type { ResultCategory } from "@safeplate/shared";

/** Mulberry32, exactly as LAB.mock.rng. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type RosterResult = Extract<ResultCategory, "pass" | "conditional" | "fail">;
export type PlaceSource = "lab" | "chain" | "supplement";

export interface RosterPlace {
  /** license no. ("L-282342") */
  id: string;
  name: string;
  neighborhood: string;
  lat: number;
  lng: number;
  /** latest inspection */
  result: RosterResult;
  risk: number;
  inspected: string;
  violations: number;
  critical: number;
  source: PlaceSource;
  /** chain id for "chain" places and the lab place that heads each chain */
  chainId: number | null;
}

const FIRST = ["Bramble", "Harbor", "Copper", "Juniper", "Lantern", "Saltbox", "Tidewater", "Fig & Fennel", "Granite", "Cobble", "Marigold", "Wharf", "Sparrow", "Kettle", "Ember", "Clover", "Beacon", "Orchard", "Ferry", "Larkspur"];
export const SECOND = ["Kitchen", "Noodle House", "Bagel Co.", "Taqueria", "Oyster Bar", "Dumpling Room", "Bakery", "Pho", "Slice", "Curry House", "Diner", "Café", "Sushi Counter", "Cannoli Shop", "Chowder Hall", "Grill", "Market", "Tea Room"];

type Center = readonly [lat: number, lng: number, neighborhood: string, radius?: number];
/** The lab's cluster centres with the neighborhood each sits in (radius 0.004°, scaled 1.35 in longitude). */
const LAB_CENTERS: readonly Center[] = [[42.3505, -71.0763, "Back Bay"], [42.3601, -71.0589, "Downtown"], [42.3647, -71.0542, "North End"], [42.3398, -71.0892, "Fenway"], [42.3519, -71.0552, "South Boston Waterfront"], [42.3736, -71.0395, "East Boston"], [42.3076, -71.1144, "Jamaica Plain"], [42.3188, -71.0846, "Roxbury"], [42.3324, -71.0465, "South Boston"], [42.3496, -71.1324, "Allston"], [42.3584, -71.0598, "Downtown"], [42.3601, -71.0705, "Beacon Hill"], [42.3410, -71.0770, "South End"], [42.3506, -71.0621, "Chinatown"], [42.3782, -71.0602, "Charlestown"], [42.3016, -71.0676, "Dorchester"], [42.3464, -71.1627, "Brighton"], [42.3296, -71.1062, "Mission Hill"]];
/** Supplement centres (not in the lab): small neighborhoods get a smaller radius so they stay inside. */
const SUPPLEMENT_CENTERS: readonly Center[] = [[42.3487, -71.0689, "Back Bay", 0.0011], [42.3637, -71.0652, "West End", 0.0014], [42.2557, -71.1246, "Hyde Park", 0.004], [42.2771, -71.0914, "Mattapan", 0.004], [42.2860, -71.1295, "Roslindale", 0.0035], [42.2792, -71.1520, "West Roxbury", 0.004]];
/** Every centre, for the neighborhood ↔ coordinates check. Radius in degrees of latitude. */
export const CENTERS: readonly Required<Center>[] = [...LAB_CENTERS.map((c) => [c[0], c[1], c[2], 0.004] as const), ...SUPPLEMENT_CENTERS.map((c) => [c[0], c[1], c[2], c[3] ?? 0.004] as const)];

/** One place from the lab's generator (the rng call order is the lab's, so the facts match). */
function generate(r: () => number, name: string, c: Center, source: PlaceSource): RosterPlace {
  const radius = c[3] ?? 0.004;
  const u = r(), v = r();
  const rad = Math.min(Math.sqrt(-2 * Math.log(u + 1e-9)), 2) * radius; // stays within its neighborhood
  const lat = c[0] + rad * Math.cos(2 * Math.PI * v);
  const lng = c[1] + rad * 1.35 * Math.sin(2 * Math.PI * v);
  const roll = r();
  const result: RosterResult = roll < 0.7 ? "pass" : roll < 0.9 ? "conditional" : "fail";
  const risk = Math.round(result === "pass" ? 5 + r() * 30 : result === "conditional" ? 30 + r() * 35 : 60 + r() * 38);
  const day = 1 + Math.floor(r() * 300);
  const inspected = new Date(Date.UTC(2026, 0, 1) + day * 86400000).toISOString().slice(0, 10);
  const violations = result === "pass" ? Math.floor(r() * 3) : result === "conditional" ? 2 + Math.floor(r() * 4) : 4 + Math.floor(r() * 6);
  const id = "L-" + (100000 + Math.floor(r() * 899999));
  const critical = result === "fail" ? 1 + Math.floor(r() * 3) : result === "conditional" ? Math.floor(r() * 2) : 0;
  return { id, name, neighborhood: c[2], lat: +lat.toFixed(5), lng: +lng.toFixed(5), result, risk, inspected, violations, critical, source, chainId: null };
}

/** The lab's canon(): seed 7, names shuffled, then one generator pass per name in shuffled order. */
function labRoster(): RosterPlace[] {
  const r = rng(7);
  const names: string[] = [];
  for (const a of FIRST) for (const b of SECOND) names.push(a + " " + b);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const t = names[i]!;
    names[i] = names[j]!;
    names[j] = t;
  }
  return names.map((name) => generate(r, name, LAB_CENTERS[Math.floor(r() * LAB_CENTERS.length)]!, "lab"));
}

/** design-lab/app.js CHAINS (name → location count); ids are 1 + key order, as in the lab. */
export const CHAINS = [
  { chainId: 1, chainName: "Juniper Grill", locationCount: 3, more: ["Back Bay", "South Boston Waterfront"] },
  { chainId: 2, chainName: "Bramble Bagel Co.", locationCount: 3, more: ["Fenway", "Jamaica Plain"] },
  { chainId: 3, chainName: "Copper Café", locationCount: 4, more: ["Downtown", "South End", "Allston"] },
] as const;

const SUPPLEMENT_FIRST = ["Alder", "Thistle", "Pebble", "Hearth", "Quarry", "Bluestem"];

let cache: { all: RosterPlace[]; byId: Map<string, RosterPlace>; byName: Map<string, RosterPlace> } | null = null;

/** All places: the lab's 360 (roster order), then chain locations, then the supplement. */
export function roster() {
  if (cache) return cache;
  const lab = labRoster();
  const ids = new Set(lab.map((p) => p.id));
  const uniqueId = (r: () => number, p: RosterPlace) => {
    while (ids.has(p.id)) p.id = "L-" + (100000 + Math.floor(r() * 899999));
    ids.add(p.id);
    return p;
  };
  const centerOf = (hood: string) => LAB_CENTERS.find((c) => c[2] === hood)!;

  for (const c of CHAINS) {
    const head = lab.find((p) => p.name === c.chainName);
    if (head) head.chainId = c.chainId;
  }
  const chain: RosterPlace[] = [];
  for (const c of CHAINS) {
    c.more.forEach((hood, k) => {
      const r = rng(1000 + c.chainId * 10 + k);
      const p = generate(r, c.chainName, centerOf(hood), "chain");
      p.chainId = c.chainId;
      chain.push(uniqueId(r, p));
    });
  }

  const sr = rng(23);
  const combos: [string, string][] = [];
  for (const a of SUPPLEMENT_FIRST) for (const b of SECOND) combos.push([a, b]);
  for (let i = combos.length - 1; i > 0; i--) {
    const j = Math.floor(sr() * (i + 1));
    const t = combos[i]!;
    combos[i] = combos[j]!;
    combos[j] = t;
  }
  const supplement: RosterPlace[] = [];
  let k = 0;
  for (const c of SUPPLEMENT_CENTERS) {
    for (let n = 0; n < 4; n++, k++) {
      const [a, b] = combos[k]!;
      supplement.push(uniqueId(sr, generate(sr, a + " " + b, c, "supplement")));
    }
  }

  const all = [...lab, ...chain, ...supplement];
  const byName = new Map<string, RosterPlace>();
  for (const p of all) if (!byName.has(p.name)) byName.set(p.name, p);
  cache = { all, byId: new Map(all.map((p) => [p.id, p])), byName };
  return cache;
}

/** A place by license no. or (first location with that) name. */
export const place = (key: string) => roster().byId.get(key) ?? roster().byName.get(key) ?? null;

/** The lab's seed for per-place detail: the license no. digits. */
export const seedOf = (p: { id: string }) => parseInt(p.id.replace(/\D/g, ""), 10) || 1;

/* ------------------------------------------------------------------ business names as the City publishes them */

/**
 * The name on the license: chain locations beyond the first carry a store number ("Copper Café No. 4417"), the
 * supplement's are ALL CAPS, the rest mixed case. The roster's `name` stays the key the seeds and fixtures use.
 */
export function businessNameOf(p: RosterPlace): string {
  if (p.source === "chain") return `${p.name} No. ${1000 + (seedOf(p) % 9000)}`;
  if (p.source === "supplement") return p.name.toUpperCase();
  return p.name;
}

/* ------------------------------------------------------------------ cuisine (not a City field) */

/** Like the ETL (etl/cuisine_keywords.csv): a cuisine and group only when the name has a keyword; else none. */
const CUISINE_KEYWORDS: readonly [re: RegExp, cuisine: string, group: string][] = [
  [/\bbakery\b/i, "Bakery", "bakery"], [/\bbagel/i, "Bagels", "bakery"],
  [/\bnoodle/i, "Noodles", "noodles"], [/\bpho\b/i, "Vietnamese", "noodles"],
  [/\boyster|\bseafood/i, "Seafood", "seafood"],
  [/\bgrill\b/i, "Grill", "grill"],
  [/\bpizz|\bslice\b/i, "Pizza", "pizza"],
  [/\btaqueria|\btaco/i, "Mexican", "mexican"],
  [/\bcurry|\btandoor/i, "Indian", "indian"],
  [/\bmarket\b/i, "Market", "market"],
];
/** design-lab/app.js CUISINE_GROUPS: the Cuisine filter's options (`has`: words that suggest the group as you type). */
export const CUISINE_GROUPS = [
  { id: "bakery", label: "Bakery & café", has: ["Bakery", "Bagels", "Café"] },
  { id: "noodles", label: "Noodles & dumplings", has: ["Noodles", "Dumplings", "Vietnamese", "Pho"] },
  { id: "seafood", label: "Seafood & sushi", has: ["Seafood", "Sushi", "Oysters"] },
  { id: "grill", label: "Grill & diner", has: ["Grill", "Diner"] },
  { id: "pizza", label: "Pizza", has: ["Pizza"] },
  { id: "mexican", label: "Mexican", has: ["Mexican", "Tacos"] },
  { id: "indian", label: "Indian", has: ["Indian", "Curry"] },
  { id: "market", label: "Market", has: ["Market"] },
  // From the real data's name keywords (etl/cuisine_keywords.csv, 2026-12-03); the mock roster has none of these.
  { id: "asian", label: "Chinese, Thai, Japanese & Korean", has: [] },
  { id: "italian", label: "Italian", has: [] },
  { id: "mediterranean", label: "Mediterranean & halal", has: [] },
  { id: "latin", label: "Latin & Caribbean", has: [] },
  { id: "sandwiches", label: "Sandwiches & deli", has: [] },
  { id: "salads", label: "Salads & bowls", has: [] },
  { id: "dessert", label: "Ice cream & dessert", has: [] },
  { id: "bar", label: "Bars & pubs", has: [] },
] as const;
export type CuisineGroupId = (typeof CUISINE_GROUPS)[number]["id"];

const keywordOf = (p: { name: string }) => CUISINE_KEYWORDS.find(([re]) => re.test(p.name)) ?? null;
export const cuisineOf = (p: { name: string }): string | null => keywordOf(p)?.[1] ?? null;
export const cuisineGroupOf = (p: { name: string }): CuisineGroupId | null => (keywordOf(p)?.[2] as CuisineGroupId | undefined) ?? null;

/* ------------------------------------------------------------------ addresses */

/** design-lab/app.js STREETS (+ the six supplement neighborhoods, which no lab place uses). */
const STREETS: Record<string, [zip: string, streets: string[]]> = {
  "Back Bay": ["02116", ["Newbury St", "Boylston St", "Dartmouth St", "Exeter St"]],
  Downtown: ["02108", ["Washington St", "Summer St", "Franklin St", "School St"]],
  "North End": ["02113", ["Hanover St", "Salem St", "Richmond St", "Prince St"]],
  Fenway: ["02215", ["Peterborough St", "Boylston St", "Brookline Ave", "Jersey St"]],
  "South Boston Waterfront": ["02210", ["Seaport Blvd", "Northern Ave", "Congress St", "Fan Pier Blvd"]],
  "East Boston": ["02128", ["Meridian St", "Bennington St", "Border St", "Chelsea St"]],
  "Jamaica Plain": ["02130", ["Centre St", "South St", "Washington St", "Green St"]],
  Roxbury: ["02119", ["Warren St", "Dudley St", "Blue Hill Ave", "Malcolm X Blvd"]],
  "South Boston": ["02127", ["Broadway", "E Broadway", "L St", "Dorchester St"]],
  Allston: ["02134", ["Harvard Ave", "Brighton Ave", "Cambridge St", "Commonwealth Ave"]],
  "Beacon Hill": ["02114", ["Charles St", "Cambridge St", "River St", "Myrtle St"]],
  "South End": ["02118", ["Tremont St", "Washington St", "Columbus Ave", "Shawmut Ave"]],
  Chinatown: ["02111", ["Beach St", "Tyler St", "Kneeland St", "Harrison Ave"]],
  Charlestown: ["02129", ["Main St", "Bunker Hill St", "Medford St", "City Sq"]],
  Dorchester: ["02125", ["Dorchester Ave", "Adams St", "Savin Hill Ave", "Bowdoin St"]],
  Brighton: ["02135", ["Washington St", "Market St", "Chestnut Hill Ave", "Cambridge St"]],
  "Mission Hill": ["02120", ["Tremont St", "Huntington Ave", "Parker Hill Ave", "Mission St"]],
  "West End": ["02114", ["Cambridge St", "Staniford St", "Blossom St", "Lomasney Way"]],
  "Hyde Park": ["02136", ["Hyde Park Ave", "River St", "Fairmount Ave", "Truman Pkwy"]],
  Mattapan: ["02126", ["Blue Hill Ave", "River St", "Cummins Hwy", "Morton St"]],
  Roslindale: ["02131", ["Washington St", "Belgrade Ave", "South St", "Poplar St"]],
  "West Roxbury": ["02132", ["Centre St", "Spring St", "Corey St", "Washington St"]],
};
/** Bay Village's streets (its supplement places are in Back Bay's ZIP, like the City's data). */
const BAY_VILLAGE: [zip: string, streets: string[]] = ["02116", ["Melrose St", "Church St", "Fayette St", "Piedmont St"]];
const inBayVillage = (p: RosterPlace) => p.source === "supplement" && p.neighborhood === "Back Bay";
/** design-lab/app.js addressOf: own seed (license digits × 7 + 3), independent of the history seed. */
export function addressOf(p: RosterPlace): { street: string; zip: string } {
  const r = rng(seedOf(p) * 7 + 3);
  const s = inBayVillage(p) ? BAY_VILLAGE : STREETS[p.neighborhood] ?? ["02101", ["Main St"]];
  return { street: 8 + Math.floor(r() * 1180) + " " + s[1][Math.floor(r() * s[1].length)]!, zip: s[0] };
}

/** design-lab/app.js licenseCategory rule. */
export const licenseCategoryOf = (p: { name: string }) => (/(Market|Bakery|Bagel Co\.|Cannoli Shop)$/.test(p.name) ? "Retail Food" : "Eating & Drinking");
