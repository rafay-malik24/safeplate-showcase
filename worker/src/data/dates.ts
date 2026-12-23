/**
 * Date windows with MySQL's semantics, so the D1 numbers match the course version: `DATE - INTERVAL n MONTH`
 * clamps to the month's last day (Mar 31 - 1 month = Feb 28/29). Times are 'YYYY-MM-DD HH:MM:SS' text and
 * compare as strings; inspection times are Boston local, app timestamps UTC.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** "2026-11-02" minus n months (MySQL INTERVAL semantics). */
export function minusMonths(date: string, n: number): string {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return ymd(ny, nm, Math.min(d, last));
}

export function plusDays(date: string, n: number): string {
  const t = Date.parse(date.slice(0, 10) + "T00:00:00Z") + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** First day of the month n months before `date` ("2026-11-02", 11 → "2025-12-01"). */
export const monthStart = (date: string, monthsBack: number) => minusMonths(date.slice(0, 8) + "01", monthsBack);

/** A date as the start of that day, for comparing with DATETIME text. */
export const dayStart = (date: string) => date.slice(0, 10) + " 00:00:00";

const ms = (t: string) => Date.parse(t.slice(0, 19).replace(" ", "T") + "Z");

/** TIMESTAMPDIFF(DAY, from, to): whole days, truncated toward zero. */
export const daysBetween = (from: string, to: string) => Math.trunc((ms(to.length <= 10 ? dayStart(to) : to) - ms(from.length <= 10 ? dayStart(from) : from)) / 86_400_000);

/** DATEDIFF(a, b): calendar days between the dates, times ignored. */
export const dateDiff = (a: string, b: string) => Math.round((ms(dayStart(a)) - ms(dayStart(b))) / 86_400_000);

/** "2026-11-02 06:00:00" (UTC) → "2026-11-02T06:00:00Z" */
export const utc = (s: string) => s.slice(0, 19).replace(" ", "T") + "Z";
/** "2026-03-10 10:00:00" → "2026-03-10" */
export const isoDate = (s: string) => s.slice(0, 10);
/** Now as UTC 'YYYY-MM-DD HH:MM:SS'. */
export const nowUtc = () => new Date().toISOString().slice(0, 19).replace("T", " ");
