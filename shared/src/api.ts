/**
 * Route table for /api/v1: method, path, auth, and the schemas for each side.
 * The backend registers routes from this; the frontend builds typed fetchers from it.
 */
import { z } from "zod";
import * as S from "./schemas.js";

type Auth = "public" | "user" | "admin";

interface RouteDef {
  method: "GET" | "POST" | "DELETE";
  path: string;
  auth: Auth;
  params?: z.ZodTypeAny;
  query?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
  response: z.ZodTypeAny;
}

const Ok = z.object({ ok: z.literal(true) });

export const API_PREFIX = "/api/v1";

export const routes = {
  health: { method: "GET", path: "/health", auth: "public", response: S.HealthResponse },
  meta: { method: "GET", path: "/meta", auth: "public", response: S.DataFreshness },

  nearby: { method: "GET", path: "/establishments/nearby", auth: "public", query: S.NearbyQuery, response: z.object({ items: z.array(S.NearbyEstablishment) }) },
  search: { method: "GET", path: "/establishments/search", auth: "public", query: S.SearchQuery, response: S.SearchResponse },
  suggest: { method: "GET", path: "/establishments/suggest", auth: "public", query: S.SuggestQuery, response: S.SuggestResponse },
  establishment: { method: "GET", path: "/establishments/:licenseNo", auth: "public", params: S.LicenseNoParams, response: S.EstablishmentDetail },
  inspections: { method: "GET", path: "/establishments/:licenseNo/inspections", auth: "public", params: S.LicenseNoParams, response: z.object({ items: z.array(S.Inspection) }) },
  reviews: { method: "GET", path: "/establishments/:licenseNo/reviews", auth: "public", params: S.LicenseNoParams, response: z.object({ items: z.array(S.Review) }) },
  addReview: { method: "POST", path: "/establishments/:licenseNo/reviews", auth: "user", params: S.LicenseNoParams, body: S.ReviewBody, response: S.Review },

  chains: { method: "GET", path: "/chains", auth: "public", response: z.object({ items: z.array(S.Chain) }) },
  chainCompare: { method: "GET", path: "/chains/:id/compare", auth: "public", params: S.IdParams, response: S.ChainComparison },
  neighborhoods: { method: "GET", path: "/neighborhoods", auth: "public", response: z.object({ items: z.array(S.NeighborhoodListItem) }) },
  violationCategories: { method: "GET", path: "/violation-categories", auth: "public", response: z.object({ items: z.array(S.ViolationCategory) }) },
  /** The 40 most-cited violation types in the last 12 months (the admin demo's picker). */
  violationTypes: { method: "GET", path: "/violation-types", auth: "public", response: z.object({ items: z.array(S.ViolationType) }) },

  recovery: { method: "GET", path: "/insights/recovery", auth: "public", query: S.RecoveryQuery, response: z.object({ items: z.array(S.RecoveryInsight), summary: S.RecoverySummary }) },
  reviewsVsInspections: { method: "GET", path: "/insights/reviews-vs-inspections", auth: "public", query: S.MinReviewsQuery, response: z.object({ items: z.array(S.ReviewsVsInspections) }) },
  neighborhoodInsights: { method: "GET", path: "/insights/neighborhoods", auth: "public", response: z.object({ items: z.array(S.NeighborhoodInsight), city: S.CityInsight.optional() }) },

  logout: { method: "POST", path: "/auth/logout", auth: "user", response: Ok },
  me: { method: "GET", path: "/auth/me", auth: "user", response: S.User },
  csrf: { method: "GET", path: "/auth/csrf", auth: "public", response: S.CsrfResponse },

  follows: { method: "GET", path: "/me/follows", auth: "user", response: z.object({ items: z.array(S.Follow) }) },
  follow: { method: "POST", path: "/me/follows", auth: "user", body: S.FollowBody, response: S.Follow },
  unfollow: { method: "DELETE", path: "/me/follows/:licenseNo", auth: "user", params: S.LicenseNoParams, response: Ok },
  alerts: { method: "GET", path: "/me/alerts", auth: "user", response: z.object({ items: z.array(S.Alert), unread: z.number().int().nonnegative() }) },
  readAlert: { method: "POST", path: "/me/alerts/:id/read", auth: "user", params: S.IdParams, response: Ok },
  deleteMe: { method: "DELETE", path: "/me", auth: "user", response: Ok },

  adminInspection: { method: "POST", path: "/admin/inspections", auth: "admin", body: S.AdminInspectionBody, response: z.object({ inspectionId: z.number().int().positive(), alertsCreated: z.number().int().nonnegative() }) },
  adminDeleteReview: { method: "DELETE", path: "/admin/reviews/:id", auth: "admin", params: S.IdParams, response: Ok },
} as const satisfies Record<string, RouteDef>;

export type RouteName = keyof typeof routes;
export type ResponseOf<R extends RouteName> = z.infer<(typeof routes)[R]["response"]>;
