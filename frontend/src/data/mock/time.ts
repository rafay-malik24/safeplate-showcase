/**
 * Mock clock + Boston calendar math. The lab (design-lab/app.js) did its date arithmetic in the browser's
 * local time, which in Boston crosses daylight-saving changes; to give every viewer the same dates the lab
 * shows in Boston, this emulates America/New_York (US rules since 2007: second Sunday in March 02:00 to first
 * Sunday in November 02:00) instead of using the runtime's time zone.
 */

export const DAY_MS = 86_400_000;

/** The data's as-of date: no inspection, alert or review in the mock is later than this day. */
export const DATA_AS_OF = "2026-11-01";
/** The mock "now" (Nov 1, 2026, 9:30 AM in Boston; the lab's app-ui clock). */
export const MOCK_NOW_ISO = "2026-11-01T09:30:00-05:00";
export const MOCK_NOW_MS = Date.parse(MOCK_NOW_ISO);

const bootMs = Date.now();
/** Mock "now" that still ticks, so something created in this session reads "Just now", then "2 min ago". */
export const mockNowMs = () => MOCK_NOW_MS + Math.max(0, Date.now() - bootMs);

const sundays = (year: number, month: number, n: number) => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + (n - 1) * 7;
};
const dstCache = new Map<number, [number, number]>();
function dstBounds(year: number): [number, number] {
  let b = dstCache.get(year);
  if (!b) {
    b = [Date.UTC(year, 2, sundays(year, 2, 2), 7), Date.UTC(year, 10, sundays(year, 10, 1), 6)];
    dstCache.set(year, b);
  }
  return b;
}

/** Boston's UTC offset in minutes at an instant (-240 EDT, -300 EST). */
export function bostonOffsetMin(ms: number): number {
  const [start, end] = dstBounds(new Date(ms).getUTCFullYear());
  return ms >= start && ms < end ? -240 : -300;
}

/** Epoch ms of Boston local midnight on a YYYY-MM-DD date (the lab's `parse`). */
export function bostonMidnight(isoDate: string): number {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number) as [number, number, number];
  const utc = Date.UTC(y, m - 1, d);
  const guess = utc + 5 * 3_600_000;
  return bostonOffsetMin(guess) === -240 ? utc + 4 * 3_600_000 : guess;
}

/** Boston-local parts of an instant. */
function parts(ms: number) {
  const off = bostonOffsetMin(ms);
  const x = new Date(ms + off * 60_000);
  return { x, off };
}
const p2 = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD of an instant in Boston (the lab's `iso`). */
export function bostonDate(ms: number): string {
  const { x } = parts(ms);
  return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}`;
}

/** ISO 8601 date-time with Boston's offset: "2026-11-01T07:02:00-05:00". */
export function bostonDateTime(ms: number): string {
  const { x, off } = parts(ms);
  const sign = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  return `${bostonDate(ms)}T${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}:${p2(x.getUTCSeconds())}${sign}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;
}

/** A Boston wall-clock time on a date: at("2026-06-12", 12, 0) → "2026-06-12T12:00:00-04:00". */
export const bostonAt = (isoDate: string, hour: number, minute = 0) => bostonDateTime(bostonMidnight(isoDate) + (hour * 60 + minute) * 60_000);

/** Whole days from a to b (calendar dates). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / DAY_MS);

/** YYYY-MM-DD `days` before a calendar date. */
export const minusDays = (isoDate: string, days: number) => new Date(Date.parse(isoDate.slice(0, 10)) - days * DAY_MS).toISOString().slice(0, 10);
