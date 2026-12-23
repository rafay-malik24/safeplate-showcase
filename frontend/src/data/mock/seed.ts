/**
 * Seed rows the mock "database" starts from: demo accounts (no passwords anywhere), the demo diner's follows
 * (design-lab/app.js FOLLOWS0 + five more) and alerts (fail / closed results only, like the trigger), SafePlate's
 * recorded estimate changes, and generated reviews.
 * Review authors are fictional first names + initial; review text is invented and neutral.
 */
import type { Role } from "@safeplate/shared";
import { place, rng, roster, seedOf, type RosterPlace } from "./roster";
import { bostonAt, bostonDateTime, bostonMidnight, DATA_AS_OF, DAY_MS } from "./time";

export interface MockUser {
  userId: number;
  name: string;
  email: string;
  role: Role;
}

/** Demo sign-in (design-lab/ui/account.js): sam@example.com with any password of 12+ characters. */
export const DEMO_USER: MockUser = { userId: 1, name: "Sam Rivera", email: "sam@example.com", role: "diner" };
/** Demo admin for /admin (the alert-trigger demo): admin@example.com with any password of 12+ characters. */
export const DEMO_ADMIN: MockUser = { userId: 2, name: "Demo admin", email: "admin@example.com", role: "admin" };
export const SEED_USERS: readonly MockUser[] = [DEMO_USER, DEMO_ADMIN];

/** "Name" or "Name|Neighborhood" (a chain location) → the roster place. */
export const seedPlace = (key: string) => {
  const [name, hood] = key.split("|");
  return hood ? (roster().all.find((p) => p.name === name && p.neighborhood === hood) ?? null) : place(name!);
};

/**
 * Sam's follows → followed on (noon, Boston): the lab's six (design-lab/app.js FOLLOWS0) plus five places that
 * failed (or were closed) after he followed them, so his inbox has real trigger alerts.
 */
export const SEED_FOLLOWS: readonly [key: string, date: string][] = [
  ["Ferry Grill", "2026-06-12"], ["Wharf Oyster Bar", "2026-04-03"], ["Juniper Grill", "2026-09-30"],
  ["Sparrow Grill", "2026-02-18"], ["Ferry Café", "2025-12-07"], ["Cobble Market", "2026-05-21"],
  ["Copper Café|Downtown", "2026-04-20"], ["Saltbox Pho", "2026-03-14"], ["Kettle Oyster Bar", "2025-11-02"],
  ["Granite Oyster Bar", "2026-01-09"], ["Sparrow Dumpling Room", "2025-10-18"],
];

export interface SeedAlert {
  alertId: number;
  /** a followed place ("Name" or "Name|Neighborhood") */
  key: string;
  /** the fail / closed inspection that raised it (ALERT.inspection_id) */
  inspectionDate: string;
  createdAt: string;
  isRead: boolean;
}
/**
 * Sam's inbox: what trg_inspection_after_insert would have written (a fail or closed result at a place he
 * already followed), each created two days after the inspection when the City's data arrived. Newest first;
 * the three newest unread. Sparrow Dumpling Room passed again later (its history shows the recovery).
 */
export const SEED_ALERTS: readonly SeedAlert[] = [
  { alertId: 7, key: "Copper Café|Downtown", inspectionDate: "2026-10-30", createdAt: "2026-11-01T07:02:00-05:00", isRead: false },
  { alertId: 6, key: "Copper Café|Downtown", inspectionDate: "2026-10-21", createdAt: "2026-10-23T07:01:00-04:00", isRead: false },
  { alertId: 5, key: "Saltbox Pho", inspectionDate: "2026-10-20", createdAt: "2026-10-22T07:00:00-04:00", isRead: false },
  { alertId: 4, key: "Kettle Oyster Bar", inspectionDate: "2026-10-09", createdAt: "2026-10-11T07:00:00-04:00", isRead: true },
  { alertId: 3, key: "Granite Oyster Bar", inspectionDate: "2026-08-03", createdAt: "2026-08-05T07:00:00-04:00", isRead: true },
  { alertId: 2, key: "Cobble Market", inspectionDate: "2026-07-19", createdAt: "2026-07-21T07:00:00-04:00", isRead: true },
  { alertId: 1, key: "Sparrow Dumpling Room", inspectionDate: "2026-02-07", createdAt: "2026-02-09T07:00:00-05:00", isRead: true },
];
export const FIRST_NEW_ALERT_ID = 8;

/** SafePlate estimate changes without a new visit (shown on the Restaurant page, never as an alert), by place name. */
export const RISK_CHANGES: Readonly<Record<string, { from: number; to: number; at: string }>> = {
  "Juniper Grill": { from: 52, to: 61, at: "2026-10-31T07:01:00-04:00" },
};

/* ------------------------------------------------------------------ reviews */

export interface SeedReview {
  reviewId: number;
  licenseNo: string;
  userId: number | null;
  userName: string;
  rating: number;
  body: string;
  createdAt: string;
}

const AUTHORS = ["Priya S.", "Marcus T.", "Hana K.", "Dev P.", "Lena R.", "Sam O.", "Ana G.", "Jordan W.", "Chris B.", "Mei L.", "Tom H.", "Nina D.", "Omar F.", "Ines F.", "Rob C.", "Grace N.", "Eli V.", "Yuki A.", "Tariq M.", "Sofia P.", "Ben K.", "Aisha R.", "Leo M.", "Carmen D."];
const BODIES: Record<number, string[]> = {
  5: ["Spotless dining room and friendly staff.", "Fresh, quick and clean. Our regular spot.", "Staff wiped every table between guests.", "Clear allergen info on the menu and a tidy counter.", "Open kitchen, everything looked well kept."],
  4: ["Good food, a little cramped at peak hours.", "Reliable and quick. The counter could be tidier.", "Friendly, busy, worth the wait.", "Consistent every time we've been.", "Nice room, a slow line at lunch."],
  3: ["Food was fine; the tables were sticky.", "Inconsistent lately. Hoping it picks up.", "Long wait and the room felt rushed.", "Decent, but the counter area looked busy and a bit messy."],
  2: ["Our food arrived lukewarm.", "Floors and tables needed attention.", "Not as tidy as it used to be."],
  1: ["Wouldn't go back after this visit.", "Dirty tables and a long wait."],
};
const MEAN: Record<RosterPlace["result"], number> = { pass: 4.3, conditional: 3.7, fail: 3.2 };

let reviewCache: SeedReview[] | null = null;
/** Generated reviews (about 60 % of places have 1–7), newest first per place; ids in roster order. */
export function seedReviews(): SeedReview[] {
  if (reviewCache) return reviewCache;
  const out: SeedReview[] = [];
  const asOf = bostonMidnight(DATA_AS_OF);
  let id = 1;
  for (const p of roster().all) {
    const r = rng(seedOf(p) * 13 + 5);
    const n = r() < 0.4 ? 0 : 1 + Math.floor(r() * 7);
    const mine: SeedReview[] = [];
    for (let i = 0; i < n; i++) {
      const rating = Math.max(1, Math.min(5, Math.round(MEAN[p.result] + (r() - 0.5) * 2.4)));
      const pool = BODIES[rating]!;
      const daysAgo = 1 + Math.floor(r() * 540);
      const minutes = 11 * 60 + Math.floor(r() * 600);
      mine.push({
        reviewId: 0, licenseNo: p.id, userId: null,
        userName: AUTHORS[Math.floor(r() * AUTHORS.length)]!,
        rating, body: pool[Math.floor(r() * pool.length)]!,
        createdAt: bostonDateTime(asOf - daysAgo * DAY_MS + minutes * 60_000),
      });
    }
    mine.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    for (const rv of mine) out.push({ ...rv, reviewId: id++ });
  }
  reviewCache = out;
  return out;
}

/** Noon in Boston on a date, as an ISO date-time (follow timestamps). */
export const noonOn = (date: string) => bostonAt(date, 12);
