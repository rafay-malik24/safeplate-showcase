/**
 * The mock "database": the mutable rows on top of the read-only roster (users, the session flag, follows,
 * alerts, inspections added through /admin, added and deleted reviews). Persisted to sessionStorage only (one
 * tab, gone when the tab closes); never localStorage, never a password: accounts keep name, email and role.
 * Location never reaches this module.
 */
import type { ResultCategory } from "@safeplate/shared";
import type { MockVisit } from "./history";
import { historyOf } from "./history";
import { FIRST_NEW_ALERT_ID, noonOn, SEED_ALERTS, SEED_FOLLOWS, SEED_USERS, seedPlace, type MockUser, type SeedReview } from "./seed";

/** An ALERT row (alert_id, user_id, inspection_id, created_at, is_read) + the inspection's license for lookups. */
export interface StoredAlert {
  alertId: number;
  userId: number;
  licenseNo: string;
  inspectionId: number;
  createdAt: string;
  isRead: boolean;
}

export interface DbState {
  v: 1;
  users: MockUser[];
  /** the "session cookie": who is signed in (sessionStorage only) */
  sessionUserId: number | null;
  /** userId → licenseNo → followedAt */
  follows: Record<string, Record<string, string>>;
  alerts: StoredAlert[];
  /** licenseNo → inspections added through /admin (newest first) */
  addedInspections: Record<string, MockVisit[]>;
  addedReviews: SeedReview[];
  deletedReviewIds: number[];
  next: { userId: number; alertId: number; inspectionId: number; reviewId: number };
}

const KEY = "safeplate.mock.v1";

/** The seed state: the two demo accounts, signed out, Sam's follows and alerts. */
export function seedState(): DbState {
  const sam = SEED_USERS[0]!;
  const follows: Record<string, string> = {};
  for (const [key, date] of SEED_FOLLOWS) {
    const p = seedPlace(key);
    if (p) follows[p.id] = noonOn(date);
  }
  const alerts: StoredAlert[] = [];
  for (const a of SEED_ALERTS) {
    const p = seedPlace(a.key);
    const visit = p ? historyOf(p).visits.find((v) => v.date === a.inspectionDate) : undefined;
    if (!p || !visit || !ALERT_ON.has(visit.result)) continue; // only rows the trigger would have written
    alerts.push({ alertId: a.alertId, userId: sam.userId, licenseNo: p.id, inspectionId: visit.inspectionId, createdAt: a.createdAt, isRead: a.isRead });
  }
  return {
    v: 1,
    users: SEED_USERS.map((u) => ({ ...u })),
    sessionUserId: null,
    follows: { [sam.userId]: follows },
    alerts,
    addedInspections: {},
    addedReviews: [],
    deletedReviewIds: [],
    next: { userId: 100, alertId: FIRST_NEW_ALERT_ID, inspectionId: 10_000_001, reviewId: 1_000_001 },
  };
}

const storage = (): Storage | null => {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null; // storage blocked
  }
};

export function loadState(persist: boolean): DbState {
  if (persist) {
    try {
      const raw = storage()?.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as DbState;
        if (s && s.v === 1 && Array.isArray(s.users)) return s;
      }
    } catch {
      /* corrupt or blocked: start from the seed */
    }
  }
  return seedState();
}

export function saveState(s: DbState, persist: boolean) {
  if (!persist) return;
  try {
    storage()?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* quota or blocked: the session still works in memory */
  }
}

export function clearStoredState() {
  try {
    storage()?.removeItem(KEY);
  } catch {
    /* blocked */
  }
}

/** Seed follows of the demo diner, so follower counts can subtract them and add whoever follows now. */
export const seedFollowerIds = (() => {
  let ids: Set<string> | null = null;
  return () => (ids ??= new Set(SEED_FOLLOWS.map(([k]) => seedPlace(k)?.id).filter((x): x is string => !!x)));
})();

/**
 * Which new results raise an alert for every follower (mirror of trg_inspection_after_insert, docs/ARCHITECTURE.md
 * 4.4): a fail, or a closure (worse than a fail). Alerts only ever come from a new inspection.
 */
export const ALERT_ON: ReadonlySet<ResultCategory> = new Set<ResultCategory>(["fail", "closed"]);
