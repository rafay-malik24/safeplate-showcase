/**
 * Data-wide routes: health, meta, chains, lookups and insights. Public and the same for everyone, so they read
 * snapshots or small tables through the isolate cache. Review writes clear the "rvi:" entries.
 */
import type { Hono } from "hono";
import type { CityInsight, NeighborhoodInsight, NeighborhoodListItem, ViolationType } from "@safeplate/shared";
import { cache } from "../cache";
import { cards, latestOf, type LatestCols } from "../data/cards";
import { isoDate, utc } from "../data/dates";
import type { RecoverySnapshot } from "../data/snapshots";
import { AppError, notFound } from "../errors";
import { addRoute } from "../route";
import { snapshot } from "../snapshot";
import type { AppEnv, Ctx } from "../types";

interface ChainRow {
  chain_id: number;
  chain_name: string;
  location_count: number;
}
const toChain = (r: ChainRow) => ({ chainId: r.chain_id, chainName: r.chain_name, locationCount: Number(r.location_count) });

async function required<T>(c: Ctx, key: string): Promise<T> {
  const v = await snapshot<T>(c, key);
  if (v == null) throw new AppError(503, "no_data", "No City data has been loaded yet.");
  return v;
}

export default function data(app: Hono<AppEnv>) {
  addRoute(app, "health", async ({ c }) => {
    const ok = await c.var.sql.first("SELECT 1 AS ok").then(() => true, () => false);
    return { status: "ok" as const, db: ok ? ("up" as const) : ("down" as const) };
  });

  addRoute(app, "meta", async ({ c }) => {
    const load = await cache.get("meta:load", () => c.var.sql.first<{ loaded_at: string; as_of_date: string }>("SELECT loaded_at, as_of_date FROM DATA_LOAD ORDER BY load_id DESC LIMIT 1"));
    if (!load) throw new AppError(503, "no_data", "No City data has been loaded yet.");
    const city = await required<CityInsight>(c, "city");
    return {
      lastLoadedAt: utc(load.loaded_at),
      asOf: isoDate(load.as_of_date),
      stats: {
        periodStart: city.periodStart,
        periodEnd: city.periodEnd,
        inspections: city.inspections,
        passRate: city.passRate,
        establishments: city.establishments,
        neighborhoods: city.neighborhoods,
      },
    };
  });

  addRoute(app, "chains", async ({ c }) =>
    cache.get("chains", async () => ({
      items: (
        await c.var.sql.all<ChainRow>(
          `SELECT c.chain_id, c.chain_name, COUNT(e.license_no) AS location_count
           FROM CHAIN c LEFT JOIN ESTABLISHMENT e ON e.chain_id = c.chain_id AND e.license_status = 'Active'
           GROUP BY c.chain_id HAVING location_count > 0 ORDER BY c.chain_name COLLATE NOCASE`,
        )
      ).map(toChain),
    })),
  );

  addRoute(app, "chainCompare", async ({ c, params }) => {
    const out = await cache.get(`chain:${params.id}`, async () => {
      const chain = await c.var.sql.first<ChainRow>(
        `SELECT c.chain_id, c.chain_name,
                (SELECT COUNT(*) FROM ESTABLISHMENT e WHERE e.chain_id = c.chain_id AND e.license_status = 'Active') AS location_count
         FROM CHAIN c WHERE c.chain_id = ?`,
        [params.id],
      );
      if (!chain) return null;
      const ids = await c.var.sql.all<{ license_no: string }>(
        `SELECT license_no FROM ESTABLISHMENT WHERE chain_id = ? AND license_status = 'Active'
         ORDER BY business_name COLLATE NOCASE, address COLLATE NOCASE, license_no`,
        [params.id],
      );
      return { chain: toChain(chain), locations: (await cards(c.var.sql, ids.map((r) => r.license_no))).list };
    });
    if (!out) throw notFound("No chain with that id.");
    return out;
  });

  addRoute(app, "neighborhoods", ({ c }) => required<{ items: NeighborhoodListItem[] }>(c, "neighborhoods"));

  addRoute(app, "violationCategories", ({ c }) =>
    cache.get("violation-categories", async () => ({
      items: await c.var.sql.all<{ slug: string; label: string }>(
        "SELECT category_slug AS slug, label FROM VIOLATION_CATEGORY ORDER BY category_slug = 'other', label",
      ),
    })),
  );

  addRoute(app, "violationTypes", ({ c }) => required<{ items: ViolationType[] }>(c, "violation-types"));

  addRoute(app, "recovery", async ({ c, query }) => {
    const snap = await required<RecoverySnapshot>(c, `recovery:${query.kind}:${query.neighborhood ?? "all"}`);
    const rows = snap.rows.slice(0, query.limit);
    const order = [...new Set(rows.map((r) => r.licenseNo))];
    const { byLicense } = await cards(c.var.sql, order);
    return {
      items: rows.map(({ inspectionId: _id, ...r }) => {
        const s = byLicense.get(r.licenseNo);
        return s ? { ...r, establishment: s } : r;
      }),
      summary: snap.summary,
    };
  });

  addRoute(app, "reviewsVsInspections", ({ c, query }) =>
    cache.get(`rvi:${query.minReviews}`, async () => {
      const rows = await c.var.sql.all<LatestCols & { license_no: string; business_name: string; review_count: number; average_rating: number; risk_score: number | null }>(
        `SELECT e.license_no, e.business_name, rv.review_count, rv.average_rating, e.risk_score, e.latest_at, e.latest_code,
                e.latest_label, e.latest_category, e.latest_violation_count, e.latest_critical_count
         FROM (SELECT license_no, COUNT(*) AS review_count, ROUND(AVG(rating), 2) AS average_rating
               FROM REVIEW GROUP BY license_no HAVING COUNT(*) >= ?) AS rv
         JOIN ESTABLISHMENT e ON e.license_no = rv.license_no
         ORDER BY rv.review_count DESC, rv.average_rating DESC, e.business_name COLLATE NOCASE`,
        [Math.min(100, Math.max(1, query.minReviews))],
      );
      return {
        items: rows.map((r) => ({
          licenseNo: r.license_no,
          businessName: r.business_name,
          reviewCount: Number(r.review_count),
          averageRating: Number(r.average_rating),
          riskScore: r.risk_score,
          latestResult: latestOf(r),
        })),
      };
    }, 60_000),
  );

  addRoute(app, "neighborhoodInsights", ({ c }) => required<{ items: NeighborhoodInsight[]; city: CityInsight }>(c, "insights:neighborhoods"));
}
