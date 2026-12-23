/**
 * Places: nearby, search, suggest (in memory over the catalog), detail, inspection history, reviews.
 * Nearby, search and suggest take a point for that request only: never cached, stored or logged.
 */
import type { Hono } from "hono";
import type { ResultCategory, RiskScope, Severity } from "@safeplate/shared";
import { cache } from "../cache";
import { cards } from "../data/cards";
import { loadCatalog, nearby, search, suggest } from "../data/catalog";
import { isoDate, utc } from "../data/dates";
import { badRequest, notFound } from "../errors";
import { addRoute } from "../route";
import { userOf } from "../session";
import { snapshot } from "../snapshot";
import type { AppEnv, Ctx } from "../types";

const NO_PLACE = "No place with that license number.";
const uniq = <T>(xs: T[]) => [...new Set(xs)];

interface ReviewRow {
  review_id: number;
  user_id: number;
  user_name: string;
  rating: number;
  body: string;
  created_at: string;
}
const toReview = (r: ReviewRow, viewer: number | null) => ({
  reviewId: r.review_id,
  userName: r.user_name,
  rating: r.rating,
  body: r.body,
  createdAt: utc(r.created_at),
  ...(viewer == null ? {} : { mine: r.user_id === viewer }),
});
const REVIEW_COLS = "r.review_id, r.user_id, u.name AS user_name, r.rating, r.body, r.created_at";

export const establishmentExists = async (c: Ctx, licenseNo: string) =>
  (await c.var.sql.first("SELECT 1 AS found FROM ESTABLISHMENT WHERE license_no = ?", [licenseNo])) !== null;

export default function establishments(app: Hono<AppEnv>) {
  addRoute(app, "nearby", async ({ c, query }) => {
    const cat = await loadCatalog(c.var.sql);
    const near = nearby(cat, query.lat, query.lng, query.radius, query.limit);
    const { byLicense } = await cards(c.var.sql, near.map((n) => n.licenseNo));
    return { items: near.flatMap((n) => { const s = byLicense.get(n.licenseNo); return s ? [{ ...s, distanceM: Math.round(n.d) }] : []; }) };
  });

  addRoute(app, "search", async ({ c, query: q }) => {
    const results = uniq([...(q.results ?? []), ...(q.result ? [q.result] : [])]);
    const hoods = uniq([...(q.neighborhoods ?? []), ...(q.neighborhood ? [q.neighborhood] : [])]);
    if (results.length > 10 || hoods.length > 40 || (q.cuisines?.length ?? 0) > 40) throw badRequest("Too many filter values.");
    const cat = await loadCatalog(c.var.sql);
    const out = search(cat, {
      q: q.q,
      results,
      hoods,
      cuisines: uniq(q.cuisines ?? []),
      riskMin: q.riskMin,
      riskMax: q.riskMax,
      withinDays: q.withinDays,
      violation: q.violation,
      excludeViolation: q.excludeViolation,
      lat: q.lat,
      lng: q.lng,
      sort: q.sort,
      limit: q.limit,
      offset: q.offset,
    });
    const { list } = await cards(c.var.sql, out.page.map((p) => p.licenseNo));
    return { items: list, total: out.total, limit: q.limit, offset: q.offset, facets: out.facets, similar: out.similar };
  });

  addRoute(app, "suggest", async ({ c, query: q }) => {
    const cat = await loadCatalog(c.var.sql);
    const out = suggest(cat, q.q, q.lat, q.lng, q.limit);
    return {
      places: out.places.map(({ p, d }) => ({
        licenseNo: p.licenseNo,
        businessName: p.businessName,
        neighborhood: p.hoodId == null ? null : (cat.hoodName.get(p.hoodId) ?? null),
        latestResult:
          p.latestCode && p.latestAt
            ? { code: p.latestCode, label: p.latestLabel ?? p.latestCode, category: p.latestCategory ?? ("other" as const), date: isoDate(p.latestAt) }
            : null,
        distanceM: d == null ? null : Math.round(d),
      })),
      cuisines: out.cuisines,
      neighborhoods: out.neighborhoods,
    };
  });

  addRoute(app, "establishment", async ({ c, params }) => {
    const { list, rows } = await cards(c.var.sql, [params.licenseNo]);
    const summary = list[0];
    const card = rows[0];
    if (!summary || !card) throw notFound(NO_PLACE);
    const d = await c.var.sql.first<{
      license_category: string; category_description: string | null; license_status: string; chain_id: number | null;
      chain_name: string | null; chain_location_count: number; follower_count: number; review_count: number; review_average: number | null;
    }>(
      `SELECT e.license_category, e.category_description, e.license_status, ch.chain_id, ch.chain_name,
              (SELECT COUNT(*) FROM ESTABLISHMENT x WHERE x.chain_id = e.chain_id AND x.license_status = 'Active') AS chain_location_count,
              (SELECT COUNT(*) FROM FOLLOW f WHERE f.license_no = e.license_no) AS follower_count,
              (SELECT COUNT(*) FROM REVIEW r WHERE r.license_no = e.license_no) AS review_count,
              (SELECT ROUND(AVG(r.rating), 2) FROM REVIEW r WHERE r.license_no = e.license_no) AS review_average
       FROM ESTABLISHMENT e LEFT JOIN CHAIN ch ON ch.chain_id = e.chain_id WHERE e.license_no = ?`,
      [params.licenseNo],
    );
    const reviewCount = Number(d?.review_count ?? 0);
    const chainCount = Number(d?.chain_location_count ?? 0);
    const scopes = [snapshot<RiskScope>(c, "risk:city")];
    if (card.neighborhood_id != null) scopes.push(snapshot<RiskScope>(c, `risk:hood:${card.neighborhood_id}`));
    return {
      ...summary,
      licenseCategory: d?.category_description ?? d?.license_category ?? null,
      licenseStatus: d?.license_status ?? null,
      chain: d?.chain_id != null && d.chain_name != null ? { id: d.chain_id, name: d.chain_name } : null,
      followerCount: Number(d?.follower_count ?? 0),
      reviewSummary: { count: reviewCount, average: reviewCount > 0 && d?.review_average != null ? Number(d.review_average) : null },
      chainLocationCount: d?.chain_id != null && chainCount > 0 ? chainCount : null,
      riskChange: null,
      riskCompare: (await Promise.all(scopes)).filter((s): s is RiskScope => s != null),
    };
  });

  addRoute(app, "inspections", async ({ c, params }) => {
    const { licenseNo } = params;
    const inspections = await c.var.sql.all<{ inspection_id: number; inspected_at: string; result_code: string; result_label: string; category: ResultCategory }>(
      `SELECT i.inspection_id, i.inspected_at, i.result_code, rt.description AS result_label, rt.category
       FROM INSPECTION i JOIN RESULT_TYPE rt ON rt.result_code = i.result_code
       WHERE i.license_no = ? ORDER BY i.inspected_at DESC, i.inspection_id DESC`,
      [licenseNo],
    );
    if (inspections.length === 0 && !(await establishmentExists(c, licenseNo))) throw notFound(NO_PLACE);
    const violations = await c.var.sql.all<{
      inspection_violation_id: number; inspection_id: number; violation_code: string; description: string; severity: number;
      category: string; plain_description: string | null; status: string | null; comments: string | null;
    }>(
      `SELECT iv.inspection_violation_id, iv.inspection_id, iv.violation_code, vt.description, vt.severity, vt.category,
              vt.plain_description, iv.status, iv.comments
       FROM INSPECTION i
       JOIN INSPECTION_VIOLATION iv ON iv.inspection_id = i.inspection_id
       JOIN VIOLATION_TYPE vt ON vt.violation_code = iv.violation_code
       WHERE i.license_no = ?
       ORDER BY i.inspected_at DESC, vt.severity DESC, iv.inspection_violation_id`,
      [licenseNo],
    );
    const byInspection = new Map<number, ReturnType<typeof toViolation>[]>();
    function toViolation(v: (typeof violations)[number]) {
      return {
        id: v.inspection_violation_id,
        code: v.violation_code,
        description: v.description,
        severity: v.severity as Severity,
        category: v.category,
        status: v.status,
        comments: v.comments == null ? null : v.comments.slice(0, 5000),
        plain: v.plain_description,
      };
    }
    for (const v of violations) byInspection.set(v.inspection_id, [...(byInspection.get(v.inspection_id) ?? []), toViolation(v)]);
    return {
      items: inspections.map((i) => ({
        inspectionId: i.inspection_id,
        date: isoDate(i.inspected_at),
        result: { code: i.result_code, label: i.result_label, category: i.category },
        violations: byInspection.get(i.inspection_id) ?? [],
      })),
    };
  });

  addRoute(
    app,
    "reviews",
    async ({ c, params }) => {
      const rows = await c.var.sql.all<ReviewRow>(
        `SELECT ${REVIEW_COLS} FROM REVIEW r JOIN APP_USER u ON u.user_id = r.user_id
         WHERE r.license_no = ? ORDER BY r.created_at DESC, r.review_id DESC LIMIT 200`,
        [params.licenseNo],
      );
      if (rows.length === 0 && !(await establishmentExists(c, params.licenseNo))) throw notFound(NO_PLACE);
      const viewer = c.var.user?.userId ?? null;
      return { items: rows.map((r) => toReview(r, viewer)) };
    },
    { session: true },
  );

  addRoute(app, "addReview", async ({ c, params, body }) => {
    const user = userOf(c);
    if (!(await establishmentExists(c, params.licenseNo))) throw notFound(NO_PLACE);
    await c.var.sql.run(
      `INSERT INTO REVIEW (user_id, license_no, rating, body) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, license_no) DO UPDATE SET rating = excluded.rating, body = excluded.body,
         created_at = strftime('%Y-%m-%d %H:%M:%S', 'now')`,
      [user.userId, params.licenseNo, body.rating, body.body],
    );
    const row = await c.var.sql.first<ReviewRow>(
      `SELECT ${REVIEW_COLS} FROM REVIEW r JOIN APP_USER u ON u.user_id = r.user_id WHERE r.user_id = ? AND r.license_no = ?`,
      [user.userId, params.licenseNo],
    );
    if (!row) throw notFound(NO_PLACE);
    cache.clear("rvi:");
    return toReview(row, user.userId);
  });
}
