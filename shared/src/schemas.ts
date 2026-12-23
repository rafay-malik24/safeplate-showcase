/**
 * zod schemas for every SafePlate API request and response (ADR-003).
 * The backend validates with these; the frontend and its mocks are typed by them.
 * Field names are camelCase in JSON; the SQL columns they come from are noted where useful.
 */
import { z } from "zod";

// ---------- Shared primitives ----------

/**
 * RESULT_TYPE.category. Boston's result codes map to pass / fail / closed / other (db/schema/02_lookups.sql);
 * "conditional" is kept for compatibility but the City data has no conditional result.
 */
export const ResultCategory = z.enum(["pass", "conditional", "fail", "closed", "other"]);
/** VIOLATION_TYPE.severity: `*` = 1 (minor), `**` = 2, `***` = 3 (critical) */
export const Severity = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export const Role = z.enum(["diner", "owner", "admin"]);

/** Boston-ish bounds; also enforced by CHECK constraints in the schema. */
export const Latitude = z.number().min(42.0).max(42.6);
export const Longitude = z.number().min(-71.4).max(-70.8);
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
export const IsoDateTime = z.string().datetime({ offset: true });
export const LicenseNo = z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9-]+$/);
export const RiskScore = z.number().int().min(0).max(100);

export const Result = z.object({
  code: z.string().max(32), // RESULT_TYPE.result_code
  label: z.string().max(80),
  category: ResultCategory,
});

/** Latest inspection result shown on every card; always carries its date (4.10). */
export const LatestResult = Result.extend({
  date: IsoDate,
  /** UI: violations cited at that visit ("3 violations · 1 critical"); optional until the API sends it. */
  violationCount: z.number().int().nonnegative().optional(),
  /** UI: critical (severity 3) violations at that visit. */
  criticalCount: z.number().int().nonnegative().optional(),
});

export const Neighborhood = z.object({ id: z.number().int().positive(), name: z.string().max(80) });
/**
 * GET /neighborhoods rows (the area picker): optional extras on top of id + name. `center` is the average position of
 * its active places (so choosing a neighborhood measures distances from there); `latest` is its most recent
 * pass / fail / closed inspection.
 */
export const NeighborhoodListItem = Neighborhood.extend({
  places: z.number().int().nonnegative().optional(),
  center: z.object({ lat: Latitude, lng: Longitude }).nullable().optional(),
  latest: z.object({ licenseNo: LicenseNo, businessName: z.string().max(200), result: LatestResult }).nullable().optional(),
});
export const ViolationCategory = z.object({
  slug: z.string().max(40), // pests, temperature, hygiene, equipment, ...
  label: z.string().max(60),
});

/** A violation type for pickers (most-cited first): the City's wording, SafePlate's plain line, severity, category. */
export const ViolationType = z.object({
  code: z.string().max(32),
  description: z.string().max(500),
  plain: z.string().max(300).nullable(),
  severity: Severity,
  category: z.string().max(40),
});

// ---------- Establishments ----------

export const EstablishmentSummary = z.object({
  licenseNo: LicenseNo,
  businessName: z.string().max(200),
  dbaName: z.string().max(200).nullable(),
  address: z.string().max(200),
  zip: z.string().max(10),
  neighborhood: z.string().max(80).nullable(),
  latitude: Latitude.nullable(),
  longitude: Longitude.nullable(),
  chainId: z.number().int().positive().nullable(),
  latestResult: LatestResult.nullable(),
  /** SafePlate's own estimate (v_risk_score); null = not enough recent data. */
  riskScore: RiskScore.nullable(),
  /** UI: null until a photo source exists; UI shows a tile. */
  photoUrl: z.string().max(500).nullable().optional(),
  /** UI: cuisine label ("Noodles"); source TBD, e.g. OpenStreetMap. */
  cuisine: z.string().max(60).nullable().optional(),
  /** UI: cuisine group id for the Cuisine filter ("noodles"), derived from cuisine; same source TBD. */
  cuisineGroup: z.string().max(40).nullable().optional(),
  /** UI: latest results, newest first (up to 5), for the last-three inspection slots and result strips. */
  recentResults: z.array(LatestResult).max(5).optional(),
  /** UI: inspections on record, for "+N more" next to the slots. */
  inspectionCount: z.number().int().nonnegative().optional(),
});

/** sp_nearby rows add an exact distance in meters. */
export const NearbyEstablishment = EstablishmentSummary.extend({
  distanceM: z.number().nonnegative(),
});

/** UI: one comparison scope for "How it compares" (Boston or the place's neighborhood). */
export const RiskScope = z.object({
  scope: z.enum(["city", "neighborhood"]),
  label: z.string().max(80),
  median: RiskScore.nullable(),
  count: z.number().int().nonnegative(),
  /** every kitchen in scope (beeswarm dots + table); may be omitted when the scope is large */
  points: z.array(z.object({ licenseNo: LicenseNo, name: z.string().max(200), risk: RiskScore })).optional(),
});

export const EstablishmentDetail = EstablishmentSummary.extend({
  licenseCategory: z.string().max(80).nullable(),
  licenseStatus: z.string().max(40).nullable(),
  chain: z.object({ id: z.number().int().positive(), name: z.string().max(200) }).nullable(),
  followerCount: z.number().int().nonnegative(),
  reviewSummary: z.object({ count: z.number().int().nonnegative(), average: z.number().min(1).max(5).nullable() }),
  /** UI: the chain's location count ("has 3 locations in Boston"); null when not part of a chain. */
  chainLocationCount: z.number().int().positive().nullable().optional(),
  /** UI: SafePlate's estimate moved without a new visit (an older visit left the 24-month window). */
  riskChange: z.object({ from: RiskScore, to: RiskScore, at: IsoDateTime }).nullable().optional(),
  /** UI: this kitchen's estimate against Boston and its neighborhood ("How it compares"). */
  riskCompare: z.array(RiskScope).optional(),
});

export const Violation = z.object({
  id: z.number().int().positive(), // INSPECTION_VIOLATION.inspection_violation_id
  code: z.string().max(32),
  description: z.string().max(500),
  severity: Severity,
  category: z.string().max(40),
  status: z.string().max(20).nullable(), // e.g. Pass / Fail as recorded
  comments: z.string().max(5000).nullable(),
  /** UI: plain-language line shown before the City's wording (SafePlate copy keyed by code). */
  plain: z.string().max(300).nullable().optional(),
});

export const Inspection = z.object({
  inspectionId: z.number().int().positive(),
  date: IsoDate,
  result: Result,
  violations: z.array(Violation),
});

export const Review = z.object({
  reviewId: z.number().int().positive(),
  userName: z.string().max(80),
  rating: z.number().int().min(1).max(5),
  body: z.string().max(2000),
  createdAt: IsoDateTime,
  /** true on the signed-in user's own review (one review per person per place; posting again replaces it) */
  mine: z.boolean().optional(),
});

export const Chain = z.object({
  chainId: z.number().int().positive(),
  chainName: z.string().max(200),
  locationCount: z.number().int().nonnegative(),
});

export const ChainComparison = z.object({
  chain: Chain,
  locations: z.array(EstablishmentSummary),
});

// ---------- Insights ----------

export const RecoveryInsight = z.object({
  licenseNo: LicenseNo,
  businessName: z.string().max(200),
  failDate: IsoDate,
  nextPassDate: IsoDate.nullable(),
  daysToRecover: z.number().int().nonnegative().nullable(),
  isRepeatFailure: z.boolean(),
  /** UI: the place now (latest result, neighborhood, photo) for "passed again after a fail" cards. */
  establishment: EstablishmentSummary.optional(),
});

export const ReviewsVsInspections = z.object({
  licenseNo: LicenseNo,
  businessName: z.string().max(200),
  reviewCount: z.number().int().nonnegative(),
  averageRating: z.number().min(1).max(5),
  riskScore: RiskScore.nullable(),
  latestResult: LatestResult.nullable(),
});

/** UI: one month of City results (Insights charts). month = YYYY-MM. */
export const MonthlyResults = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  inspections: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});

/** UI: a violation type and how often it was cited in the period (Insights "most common"). */
export const ViolationCount = z.object({
  code: z.string().max(32),
  description: z.string().max(500),
  plain: z.string().max(300).nullable(),
  severity: Severity,
  category: z.string().max(40),
  citations: z.number().int().nonnegative(),
});

/** UI: Boston-wide headline numbers for one data release. */
export const CityStats = z.object({
  periodStart: IsoDate,
  periodEnd: IsoDate,
  inspections: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1),
  establishments: z.number().int().nonnegative(),
  neighborhoods: z.number().int().nonnegative(),
});

/** UI: Boston-wide breakdown for the Insights screen (headline + results + months + common violations). */
export const CityInsight = CityStats.extend({
  passed: z.number().int().nonnegative(),
  conditional: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  passRatePrevYear: z.number().min(0).max(1).nullable(),
  criticalCitations: z.number().int().nonnegative(),
  months: z.array(MonthlyResults),
  topViolations: z.array(ViolationCount),
});

export const NeighborhoodInsight = z.object({
  neighborhood: Neighborhood,
  establishments: z.number().int().nonnegative(),
  failRate: z.number().min(0).max(1),
  averageRiskScore: z.number().min(0).max(100).nullable(),
  /** UI: inspections in the period (Insights scoped to a neighborhood). */
  inspections: z.number().int().nonnegative().optional(),
  /** UI: how those inspections ended (passed / conditional / failed). */
  passed: z.number().int().nonnegative().optional(),
  conditional: z.number().int().nonnegative().optional(),
  failed: z.number().int().nonnegative().optional(),
  /** UI: share passed in the 12 months before the period ("change vs the year before"). */
  passRatePrevYear: z.number().min(0).max(1).nullable().optional(),
  /** UI: monthly results for the neighborhood's chart. */
  months: z.array(MonthlyResults).optional(),
  /** UI: most common violations in the neighborhood. */
  topViolations: z.array(ViolationCount).optional(),
});

// ---------- Users, follows, alerts ----------

export const User = z.object({
  userId: z.number().int().positive(),
  name: z.string().max(80),
  email: z.string().email().max(254),
  role: Role,
});

export const Follow = z.object({
  licenseNo: LicenseNo,
  businessName: z.string().max(200),
  neighborhood: z.string().max(80).nullable(),
  followedAt: IsoDateTime,
  latestResult: LatestResult.nullable(),
  riskScore: RiskScore.nullable(),
  /** UI: the place itself (photo, cuisine, coordinates, last results) for the follow card. */
  establishment: EstablishmentSummary.optional(),
});

export const Alert = z.object({
  alertId: z.number().int().positive(),
  inspectionId: z.number().int().positive(),
  licenseNo: LicenseNo,
  businessName: z.string().max(200),
  inspectionDate: IsoDate,
  result: Result,
  createdAt: IsoDateTime,
  isRead: z.boolean(),
  /** UI: the visit before this one ("Before: Pass, Mar 4, 2026"). */
  previousResult: LatestResult.nullable().optional(),
  /** UI: violations cited at this visit. */
  violationCount: z.number().int().nonnegative().optional(),
  /** UI: critical violations at this visit. */
  criticalCount: z.number().int().nonnegative().optional(),
  /** UI: the place itself (photo, neighborhood) for the alert row. */
  establishment: EstablishmentSummary.optional(),
});

export const DataFreshness = z.object({
  lastLoadedAt: IsoDateTime,
  /** UI: the date the published City data runs to ("Data as of Nov 1, 2026"). */
  asOf: IsoDate.optional(),
  /** UI: Boston-wide headline numbers for that release. */
  stats: CityStats.optional(),
});

// ---------- Requests ----------

const Limit = (max: number, dflt: number) => z.coerce.number().int().min(1).max(max).default(dflt);
const Offset = z.coerce.number().int().min(0).max(10_000).default(0);

/** Location is used for this request only; never stored or logged (4.8). */
export const NearbyQuery = z.object({
  lat: z.coerce.number().pipe(Latitude),
  lng: z.coerce.number().pipe(Longitude),
  radius: z.coerce.number().int().min(50).max(5000).default(800),
  limit: Limit(50, 25),
});

/** A comma-separated query value ("pass,fail") or an array, parsed into a list. */
const csv = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.split(",").filter((x) => x !== "") : v), z.array(item).min(1).max(max));

/** With lat/lng (UI addition), "relevance" is nearest first (after name matches when q is set); ties break by distance. */
export const SearchSort = z.enum(["relevance", "name", "risk", "recent"]);
export const SearchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  neighborhood: z.coerce.number().int().positive().optional(),
  /** Only places cited for this violation category (VIOLATION_CATEGORY slug) in the 12 months before the as-of date. */
  violation: z.string().max(40).regex(/^[a-z-]+$/).optional(),
  /** Leave out places cited for this violation category in the 12 months before the as-of date. */
  excludeViolation: z.string().max(40).regex(/^[a-z-]+$/).optional(),
  result: ResultCategory.optional(),
  sort: SearchSort.default("relevance"),
  limit: Limit(50, 20),
  offset: Offset,
  /** UI: several latest-result categories at once ("pass,conditional"). */
  results: csv(ResultCategory, 5).optional(),
  /** UI: several neighborhood ids at once ("2,11"). */
  neighborhoods: csv(z.coerce.number().int().positive(), 23).optional(),
  /** UI: cuisine group ids ("noodles,bakery"); source TBD like cuisine. */
  cuisines: csv(z.string().max(40).regex(/^[a-z-]+$/), 20).optional(),
  /** UI: lowest risk estimate to include (inclusive). */
  riskMin: z.coerce.number().int().min(0).max(100).optional(),
  /** UI: highest risk estimate to include (inclusive). */
  riskMax: z.coerce.number().int().min(0).max(100).optional(),
  /** UI: latest inspection within this many days of the data's as-of date. */
  withinDays: z.coerce.number().int().min(1).max(3650).optional(),
  /** UI: a point for distances and nearest-first relevance; used for this request only, never stored or logged. */
  lat: z.coerce.number().pipe(Latitude).optional(),
  /** UI: the point's longitude (goes with lat). */
  lng: z.coerce.number().pipe(Longitude).optional(),
});

/** UI: counts per filter option, each with the other filters applied (Search shows them on every option). */
export const SearchFacets = z.object({
  result: z.array(z.object({ value: ResultCategory, count: z.number().int().nonnegative() })),
  neighborhood: z.array(z.object({ id: z.number().int().positive(), name: z.string().max(80), count: z.number().int().nonnegative() })),
  cuisine: z.array(z.object({ value: z.string().max(40), count: z.number().int().nonnegative() })),
  withinDays: z.array(z.object({ days: z.number().int().positive(), count: z.number().int().nonnegative() })),
});

export const LicenseNoParams = z.object({ licenseNo: LicenseNo });
export const IdParams = z.object({ id: z.coerce.number().int().positive() });
/**
 * /insights/recovery. kind: "improved" = places whose latest result is a pass after a fail (one row per place, newest
 * fail first); "repeat" = places that failed again at the next inspection (is_repeat_failure), one row per place;
 * "all" = every failed inspection in the 12 months before the as-of date, newest first.
 */
export const RecoveryQuery = z.object({
  kind: z.enum(["improved", "repeat", "all"]).default("all"),
  neighborhood: z.coerce.number().int().positive().optional(),
  limit: Limit(100, 50),
});

/** Boston-wide (or one neighborhood's) recovery numbers for failed inspections in the 12 months before the as-of date. */
export const RecoverySummary = z.object({
  failedInspections: z.number().int().nonnegative(),
  /** share of those fails followed by a pass so far */
  recoveredShare: z.number().min(0).max(1).nullable(),
  medianDaysToRecover: z.number().int().nonnegative().nullable(),
  /** places whose next inspection after a fail was another fail */
  repeatPlaces: z.number().int().nonnegative(),
});

export const MinReviewsQuery = z.object({ minReviews: z.coerce.number().int().min(1).max(100).default(3) });

export const ReviewBody = z.object({
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(1).max(2000),
});

export const FollowBody = z.object({ licenseNo: LicenseNo });

export const AdminInspectionBody = z.object({
  licenseNo: LicenseNo,
  date: IsoDate,
  resultCode: z.string().max(32),
  violations: z
    .array(z.object({ code: z.string().max(32), status: z.string().max(20).optional(), comments: z.string().max(4000).optional() }))
    .max(50)
    .default([]),
});

// ---------- Envelopes ----------

export const ErrorResponse = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export const paginated = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
  });

/**
 * Search results: a page plus (UI addition) facet counts. `similar` = no place matched every word of q, so these
 * are close spellings or places matching some of the words (the UI says "showing similar names").
 */
export const SearchResponse = paginated(EstablishmentSummary).extend({ facets: SearchFacets.optional(), similar: z.boolean().optional() });

/** Suggestions while typing in a search field. The point (optional) is used for this request only, never stored or logged. */
export const SuggestQuery = z.object({
  q: z.string().trim().min(1).max(100),
  lat: z.coerce.number().pipe(Latitude).optional(),
  lng: z.coerce.number().pipe(Longitude).optional(),
  limit: Limit(10, 6),
});

export const SuggestResponse = z.object({
  /** places whose name matches every word (close spellings when none do), names starting with q first */
  places: z.array(z.object({
    licenseNo: LicenseNo,
    businessName: z.string().max(200),
    neighborhood: z.string().max(80).nullable(),
    latestResult: LatestResult.nullable(),
    distanceM: z.number().nonnegative().nullable(),
  })),
  /** cuisine labels starting with q ("th" -> Thai), with their filter group and active place count */
  cuisines: z.array(z.object({ label: z.string().max(60), group: z.string().max(40), count: z.number().int().nonnegative() })),
  /** neighborhoods with a word starting with q ("end" -> South End) */
  neighborhoods: z.array(z.object({ id: z.number().int().positive(), name: z.string().max(80), count: z.number().int().nonnegative() })),
});

export const CsrfResponse = z.object({ token: z.string() });
export const HealthResponse = z.object({ status: z.literal("ok"), db: z.enum(["up", "down"]) });

// ---------- Inferred types (same name as each schema; value and type namespaces are separate) ----------

export type ResultCategory = z.infer<typeof ResultCategory>;
export type Severity = z.infer<typeof Severity>;
export type Role = z.infer<typeof Role>;
export type Result = z.infer<typeof Result>;
export type LatestResult = z.infer<typeof LatestResult>;
export type Neighborhood = z.infer<typeof Neighborhood>;
export type NeighborhoodListItem = z.infer<typeof NeighborhoodListItem>;
export type ViolationCategory = z.infer<typeof ViolationCategory>;
export type ViolationType = z.infer<typeof ViolationType>;
export type EstablishmentSummary = z.infer<typeof EstablishmentSummary>;
export type NearbyEstablishment = z.infer<typeof NearbyEstablishment>;
export type EstablishmentDetail = z.infer<typeof EstablishmentDetail>;
export type Violation = z.infer<typeof Violation>;
export type Inspection = z.infer<typeof Inspection>;
export type Review = z.infer<typeof Review>;
export type Chain = z.infer<typeof Chain>;
export type ChainComparison = z.infer<typeof ChainComparison>;
export type RecoveryInsight = z.infer<typeof RecoveryInsight>;
export type ReviewsVsInspections = z.infer<typeof ReviewsVsInspections>;
export type RecoveryQuery = z.infer<typeof RecoveryQuery>;
export type RecoverySummary = z.infer<typeof RecoverySummary>;
export type NeighborhoodInsight = z.infer<typeof NeighborhoodInsight>;
export type User = z.infer<typeof User>;
export type Follow = z.infer<typeof Follow>;
export type Alert = z.infer<typeof Alert>;
export type DataFreshness = z.infer<typeof DataFreshness>;
export type NearbyQuery = z.infer<typeof NearbyQuery>;
export type SearchQuery = z.infer<typeof SearchQuery>;
export type ReviewBody = z.infer<typeof ReviewBody>;
export type AdminInspectionBody = z.infer<typeof AdminInspectionBody>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
export type SearchSort = z.infer<typeof SearchSort>;
export type SearchFacets = z.infer<typeof SearchFacets>;
export type SearchResponse = z.infer<typeof SearchResponse>;
export type SuggestQuery = z.infer<typeof SuggestQuery>;
export type SuggestResponse = z.infer<typeof SuggestResponse>;
export type RiskScope = z.infer<typeof RiskScope>;
export type MonthlyResults = z.infer<typeof MonthlyResults>;
export type ViolationCount = z.infer<typeof ViolationCount>;
export type CityStats = z.infer<typeof CityStats>;
export type CityInsight = z.infer<typeof CityInsight>;
