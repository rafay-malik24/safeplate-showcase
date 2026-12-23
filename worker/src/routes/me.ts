/**
 * The signed-in user's own data: follows, alerts, DELETE /me. Every statement is scoped to the session's user_id;
 * ids from the URL are only ever matched together with it.
 */
import type { Hono } from "hono";
import type { ResultCategory } from "@safeplate/shared";
import { cache } from "../cache";
import { cards } from "../data/cards";
import { isoDate, utc } from "../data/dates";
import { badRequest, notFound } from "../errors";
import { addRoute } from "../route";
import { endSession, userOf } from "../session";
import type { AppEnv } from "../types";
import { establishmentExists } from "./establishments";

/** Follows per account (keeps one account from writing thousands of rows; the UI never gets near it). */
export const MAX_FOLLOWS = 500;

export default function me(app: Hono<AppEnv>) {
  addRoute(app, "follows", async ({ c }) => {
    const rows = await c.var.sql.all<{ license_no: string; followed_at: string }>(
      "SELECT license_no, followed_at FROM FOLLOW WHERE user_id = ? ORDER BY followed_at DESC, license_no",
      [userOf(c).userId],
    );
    const { byLicense } = await cards(c.var.sql, rows.map((r) => r.license_no));
    return {
      items: rows.flatMap((f) => {
        const s = byLicense.get(f.license_no);
        return s
          ? [{ licenseNo: f.license_no, businessName: s.businessName, neighborhood: s.neighborhood, followedAt: utc(f.followed_at), latestResult: s.latestResult, riskScore: s.riskScore, establishment: s }]
          : [];
      }),
    };
  });

  addRoute(app, "follow", async ({ c, body }) => {
    const { userId } = userOf(c);
    const { licenseNo } = body;
    if (!(await establishmentExists(c, licenseNo))) throw notFound("No place with that license number.");
    const count = await c.var.sql.first<{ n: number }>("SELECT COUNT(*) AS n FROM FOLLOW WHERE user_id = ?", [userId]);
    if (Number(count?.n ?? 0) >= MAX_FOLLOWS) throw badRequest(`You can follow up to ${MAX_FOLLOWS} places.`);
    await c.var.sql.run("INSERT INTO FOLLOW (user_id, license_no) VALUES (?, ?) ON CONFLICT DO NOTHING", [userId, licenseNo]);
    const row = await c.var.sql.first<{ followed_at: string }>("SELECT followed_at FROM FOLLOW WHERE user_id = ? AND license_no = ?", [userId, licenseNo]);
    const s = (await cards(c.var.sql, [licenseNo])).list[0];
    if (!row || !s) throw notFound("No place with that license number.");
    return { licenseNo, businessName: s.businessName, neighborhood: s.neighborhood, followedAt: utc(row.followed_at), latestResult: s.latestResult, riskScore: s.riskScore, establishment: s };
  });

  addRoute(app, "unfollow", async ({ c, params }) => {
    await c.var.sql.run("DELETE FROM FOLLOW WHERE user_id = ? AND license_no = ?", [userOf(c).userId, params.licenseNo]);
    return { ok: true as const };
  });

  addRoute(app, "alerts", async ({ c }) => {
    const { userId } = userOf(c);
    const rows = await c.var.sql.all<{
      alert_id: number; inspection_id: number; created_at: string; is_read: number; license_no: string; business_name: string;
      inspected_at: string; result_code: string; result_label: string; category: ResultCategory; violation_count: number;
      critical_count: number; prev: string | null;
    }>(
      `SELECT a.alert_id, a.inspection_id, a.created_at, a.is_read, i.license_no, e.business_name, i.inspected_at,
              i.result_code, rt.description AS result_label, rt.category, i.violation_count, i.critical_count,
              (SELECT json_object('at', p.inspected_at, 'code', p.result_code, 'label', prt.description, 'category', prt.category)
               FROM INSPECTION p JOIN RESULT_TYPE prt ON prt.result_code = p.result_code
               WHERE p.license_no = i.license_no AND p.inspected_at < i.inspected_at AND prt.category <> 'other'
               ORDER BY p.inspected_at DESC LIMIT 1) AS prev
       FROM ALERT a
       JOIN INSPECTION i ON i.inspection_id = a.inspection_id
       JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
       JOIN ESTABLISHMENT e ON e.license_no = i.license_no
       WHERE a.user_id = ?
       ORDER BY a.created_at DESC, a.alert_id DESC LIMIT 100`,
      [userId],
    );
    const unread = await c.var.sql.first<{ n: number }>("SELECT COUNT(*) AS n FROM ALERT WHERE user_id = ? AND is_read = 0", [userId]);
    const { byLicense } = await cards(c.var.sql, [...new Set(rows.map((r) => r.license_no))]);
    return {
      items: rows.map((a) => {
        const prev = a.prev ? (JSON.parse(a.prev) as { at: string; code: string; label: string | null; category: ResultCategory | null }) : null;
        const s = byLicense.get(a.license_no);
        return {
          alertId: a.alert_id,
          inspectionId: a.inspection_id,
          licenseNo: a.license_no,
          businessName: a.business_name,
          inspectionDate: isoDate(a.inspected_at),
          result: { code: a.result_code, label: a.result_label, category: a.category },
          createdAt: utc(a.created_at),
          isRead: a.is_read === 1,
          previousResult: prev ? { code: prev.code, label: prev.label ?? prev.code, category: prev.category ?? "other", date: isoDate(prev.at) } : null,
          violationCount: Number(a.violation_count),
          criticalCount: Number(a.critical_count),
          ...(s ? { establishment: s } : {}),
        };
      }),
      unread: Number(unread?.n ?? 0),
    };
  });

  addRoute(app, "readAlert", async ({ c, params }) => {
    const { changes } = await c.var.sql.run("UPDATE ALERT SET is_read = 1 WHERE alert_id = ? AND user_id = ?", [params.id, userOf(c).userId]);
    if (changes === 0) throw notFound("No alert with that id.");
    return { ok: true as const };
  });

  addRoute(app, "deleteMe", async ({ c }) => {
    await c.var.sql.run("DELETE FROM APP_USER WHERE user_id = ?", [userOf(c).userId]); // cascades: sessions, follows, alerts, reviews
    await endSession(c);
    cache.clear("rvi:");
    return { ok: true as const };
  });
}
