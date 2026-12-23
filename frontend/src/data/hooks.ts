/**
 * TanStack Query hooks, one or more per route, over getApi() (mock now, fetch in Phase 4/5).
 * Return shapes screen builders use:
 *   useX()            → UseQueryResult<ResponseOf<"x">>         (data: the route's response; loading/error as usual)
 *   useSearch(q)      → infinite; data: { items, total, facets, pages }; fetchNextPage / hasNextPage
 *   useSearchPage(q)  → one page (keeps the previous page while the next loads)
 *   useSuggest(q)     → { places, cuisines, neighborhoods } while typing (idle under 2 characters; keeps the last list)
 *   useAlerts()       → data: { items, unread }; useUnreadCount() → number (0 signed out)
 *   useFollows()      → data: { items }; useIsFollowing(licenseNo) → boolean; useFollowToggle()
 *   mutations         → UseMutationResult; follow / unfollow / readAlert update the cache at once and roll back on error
 * Signed-out state: useMe().data === null; user-only queries stay idle until someone signs in.
 * Location: nearby / search keys carry the point only while the query is cached (short gcTime); never persisted.
 */
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import type { EstablishmentDetail, EstablishmentSummary, Follow, ResponseOf, User } from "@safeplate/shared";
import { isApiError, type BodyOf, type ParamsOf, type QueryOf } from "./api";
import { getApi, getMockControl } from "./client";

/* ------------------------------------------------------------------ query keys */

const R = "safeplate";
type SearchKey = Omit<QueryOf<"search">, "offset">;
const withoutOffset = (q: QueryOf<"search">): SearchKey => {
  const { offset: _o, ...rest } = q;
  return rest;
};

export const qk = {
  all: [R] as const,
  health: () => [R, "health"] as const,
  meta: () => [R, "meta"] as const,
  establishments: () => [R, "establishments"] as const,
  nearby: (q: QueryOf<"nearby">) => [R, "establishments", "nearby", q] as const,
  search: (q: SearchKey) => [R, "establishments", "search", q] as const,
  searchPage: (q: QueryOf<"search">) => [R, "establishments", "search-page", q] as const,
  suggest: (q: QueryOf<"suggest">) => [R, "establishments", "suggest", q] as const,
  establishment: (licenseNo: string) => [R, "establishments", "detail", licenseNo] as const,
  inspections: (licenseNo: string) => [R, "establishments", "inspections", licenseNo] as const,
  reviews: (licenseNo: string) => [R, "establishments", "reviews", licenseNo] as const,
  allReviews: () => [R, "establishments", "reviews"] as const,
  chains: () => [R, "chains"] as const,
  chainCompare: (id: number) => [R, "chains", "compare", id] as const,
  neighborhoods: () => [R, "neighborhoods"] as const,
  violationCategories: () => [R, "violation-categories"] as const,
  violationTypes: () => [R, "violation-types"] as const,
  insights: () => [R, "insights"] as const,
  recovery: (q: QueryOf<"recovery"> = {}) => [R, "insights", "recovery", q] as const,
  reviewsVsInspections: (minReviews?: number) => [R, "insights", "reviews-vs-inspections", minReviews ?? null] as const,
  neighborhoodInsights: () => [R, "insights", "neighborhoods"] as const,
  me: () => [R, "auth", "me"] as const,
  csrf: () => [R, "auth", "csrf"] as const,
  follows: () => [R, "me", "follows"] as const,
  alerts: () => [R, "me", "alerts"] as const,
};

type FollowsData = ResponseOf<"follows">;
type AlertsData = ResponseOf<"alerts">;
/** Queries holding a user's location are dropped from memory a minute after nothing uses them. */
const LOCATION_GC = 60_000;
/** Reference data that only changes with a data release. */
const RELEASE = { staleTime: 60 * 60_000 };

/* ------------------------------------------------------------------ public data */

export const useHealth = () => useQuery({ queryKey: qk.health(), queryFn: () => getApi().health() });
export const useMeta = () => useQuery({ queryKey: qk.meta(), queryFn: () => getApi().meta(), ...RELEASE });

/** Places within `radius` m of a point the user chose (null = idle until there is a point). */
export function useNearby(query: QueryOf<"nearby"> | null) {
  return useQuery({
    queryKey: qk.nearby(query ?? { lat: 0, lng: 0 }),
    queryFn: () => getApi().nearby(query!),
    enabled: !!query,
    gcTime: LOCATION_GC,
    placeholderData: keepPreviousData,
  });
}

/** Infinite search; data = { items (all pages), total, facets (first page), pages, pageParams }. */
export function useSearch(query: QueryOf<"search"> = {}, opts: { enabled?: boolean } = {}) {
  const key = withoutOffset(query);
  return useInfiniteQuery({
    queryKey: qk.search(key),
    queryFn: ({ pageParam }) => getApi().search({ ...key, offset: pageParam }),
    initialPageParam: query.offset ?? 0,
    getNextPageParam: (last) => (last.offset + last.limit < last.total ? last.offset + last.limit : undefined),
    select: (data) => ({ ...data, items: data.pages.flatMap((p) => p.items), total: data.pages[0]?.total ?? 0, facets: data.pages[0]?.facets, similar: data.pages[0]?.similar ?? false }),
    placeholderData: keepPreviousData,
    enabled: opts.enabled ?? true,
    ...(query.lat != null ? { gcTime: LOCATION_GC } : {}),
  });
}

/** Suggestions need this many characters (the API takes 1, but one letter matches half of Boston). */
export const SUGGEST_MIN = 2;

/**
 * Suggestions while typing (GET /establishments/suggest): places, cuisine labels and neighborhoods for `q`. Idle until
 * q has SUGGEST_MIN characters; the previous list stays while the next loads, so the dropdown doesn't flicker. The
 * point, when given, is used for that request only and dropped from memory a minute after nothing uses it.
 */
export function useSuggest(query: QueryOf<"suggest"> | null) {
  const on = !!query && query.q.trim().length >= SUGGEST_MIN;
  return useQuery({
    queryKey: qk.suggest(query ?? { q: "" }),
    queryFn: () => getApi().suggest(query!),
    enabled: on,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    retry: false,
    ...(query?.lat != null ? { gcTime: LOCATION_GC } : {}),
  });
}

/** One page of search results (offset / limit in the query); the previous page stays while the next loads. */
export function useSearchPage(query: QueryOf<"search"> = {}) {
  return useQuery({
    queryKey: qk.searchPage(query),
    queryFn: () => getApi().search(query),
    placeholderData: keepPreviousData,
    ...(query.lat != null ? { gcTime: LOCATION_GC } : {}),
  });
}

export function useEstablishment(licenseNo: string | null | undefined) {
  return useQuery({ queryKey: qk.establishment(licenseNo ?? ""), queryFn: () => getApi().establishment({ licenseNo: licenseNo! }), enabled: !!licenseNo });
}
/** Inspections newest first, each with its violations (plain-language line in `plain`). */
export function useInspections(licenseNo: string | null | undefined) {
  return useQuery({ queryKey: qk.inspections(licenseNo ?? ""), queryFn: () => getApi().inspections({ licenseNo: licenseNo! }), enabled: !!licenseNo });
}
export function useReviews(licenseNo: string | null | undefined) {
  return useQuery({ queryKey: qk.reviews(licenseNo ?? ""), queryFn: () => getApi().reviews({ licenseNo: licenseNo! }), enabled: !!licenseNo });
}

/**
 * A summary of this place already in the cache (from a list, the map or a detail), so the Restaurant screen can
 * show the name and photo during the card-to-page transition before its own request lands. Null if none.
 */
export function useCachedSummary(licenseNo: string | null | undefined): EstablishmentSummary | null {
  const qc = useQueryClient();
  return licenseNo ? findSummary(qc, licenseNo) : null;
}
function findSummary(qc: QueryClient, licenseNo: string): EstablishmentSummary | null {
  const detail = qc.getQueryData<EstablishmentDetail>(qk.establishment(licenseNo));
  if (detail) return detail;
  for (const [, data] of qc.getQueriesData<unknown>({ queryKey: qk.establishments() })) {
    const lists: unknown[] = [];
    if (data && typeof data === "object") {
      const d = data as { items?: unknown; pages?: { items?: unknown }[] };
      if (Array.isArray(d.items)) lists.push(...d.items);
      if (Array.isArray(d.pages)) for (const p of d.pages) if (Array.isArray(p.items)) lists.push(...p.items);
    }
    const hit = lists.find((x): x is EstablishmentSummary => !!x && typeof x === "object" && (x as EstablishmentSummary).licenseNo === licenseNo);
    if (hit) return hit;
  }
  for (const [, data] of qc.getQueriesData<FollowsData>({ queryKey: qk.follows() })) {
    const f = data?.items.find((x) => x.licenseNo === licenseNo);
    if (f?.establishment) return f.establishment;
  }
  return null;
}

/** Warm the Restaurant screen's queries (card hover / press). */
export function usePrefetchEstablishment() {
  const qc = useQueryClient();
  return useCallback((licenseNo: string) => {
    void qc.prefetchQuery({ queryKey: qk.establishment(licenseNo), queryFn: () => getApi().establishment({ licenseNo }) });
    void qc.prefetchQuery({ queryKey: qk.inspections(licenseNo), queryFn: () => getApi().inspections({ licenseNo }) });
  }, [qc]);
}

export const useChains = () => useQuery({ queryKey: qk.chains(), queryFn: () => getApi().chains(), ...RELEASE });
export function useChainCompare(id: number | null | undefined) {
  return useQuery({ queryKey: qk.chainCompare(id ?? 0), queryFn: () => getApi().chainCompare({ id: id! }), enabled: !!id });
}
export const useNeighborhoods = () => useQuery({ queryKey: qk.neighborhoods(), queryFn: () => getApi().neighborhoods(), staleTime: Infinity });
/** The most-cited violation types (admin demo picker). */
export const useViolationTypes = () => useQuery({ queryKey: qk.violationTypes(), queryFn: () => getApi().violationTypes(), staleTime: Infinity });
export const useViolationCategories = () => useQuery({ queryKey: qk.violationCategories(), queryFn: () => getApi().violationCategories(), staleTime: Infinity });

/**
 * /insights/recovery: data = { items, summary }. kind "improved" = places whose latest result is a pass after a
 * fail (one row per place, newest fail first); "repeat" = places whose next inspection after a fail was another
 * fail; "all" (default) = every failed inspection in the 12 months before the as-of date. `neighborhood` = an id.
 */
export function useRecovery(query: QueryOf<"recovery"> = {}, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: qk.recovery(query), queryFn: () => getApi().recovery(query), ...RELEASE, enabled: opts.enabled ?? true });
}
/** "Passed again after a failed inspection" (kind=improved from the API); data = RecoveryInsight[]. */
export function useMostImproved(opts: { limit?: number; neighborhood?: number | null; enabled?: boolean } = {}) {
  const query: QueryOf<"recovery"> = { kind: "improved", ...(opts.limit ? { limit: opts.limit } : {}), ...(opts.neighborhood ? { neighborhood: opts.neighborhood } : {}) };
  return useQuery({ queryKey: qk.recovery(query), queryFn: () => getApi().recovery(query), ...RELEASE, enabled: opts.enabled ?? true, select: (d) => d.items });
}
export function useReviewsVsInspections(minReviews?: number) {
  return useQuery({
    queryKey: qk.reviewsVsInspections(minReviews),
    queryFn: () => getApi().reviewsVsInspections(minReviews ? { minReviews } : {}),
    ...RELEASE,
  });
}
/** data = { items: NeighborhoodInsight[] (23), city: CityInsight (Boston-wide breakdown) }. */
export const useNeighborhoodInsights = () => useQuery({ queryKey: qk.neighborhoodInsights(), queryFn: () => getApi().neighborhoodInsights(), ...RELEASE });

/* ------------------------------------------------------------------ session */

/** The signed-in user, or null when signed out (a 401 is an answer here, not an error). */
export function useMe() {
  return useQuery({
    queryKey: qk.me(),
    queryFn: async (): Promise<User | null> => {
      try {
        return await getApi().me();
      } catch (e) {
        if (isApiError(e) && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}
const useSignedIn = () => !!useMe().data;

export const useCsrf = (enabled = false) => useQuery({ queryKey: qk.csrf(), queryFn: () => getApi().csrf(), enabled, staleTime: Infinity });

function onSignedIn(qc: QueryClient, user: User) {
  qc.setQueryData(qk.me(), user);
  void qc.invalidateQueries({ queryKey: [R, "me"] });
  void qc.invalidateQueries({ queryKey: qk.establishments() }); // follower counts
}
function onSignedOut(qc: QueryClient) {
  qc.setQueryData(qk.me(), null);
  qc.removeQueries({ queryKey: [R, "me"] });
  qc.removeQueries({ queryKey: qk.csrf() });
  void qc.invalidateQueries({ queryKey: qk.allReviews() }); // `mine` flags belong to the person who left
}
/** A signed-in-only request answered 401 (the session ended elsewhere or expired): treat it as signed out. */
export function onUnauthorized(qc: QueryClient) {
  if (qc.getQueryData(qk.me()) == null) return;
  onSignedOut(qc);
}

/**
 * Sample data only: sign in as one of the demo accounts. The real app signs in with Google, a full-page redirect to
 * /api/v1/auth/google/start (session.tsx googleSignInUrl), so it never handles a credential at all.
 */
export function useDemoSignIn() {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: async (email: string) => {
      const control = getMockControl();
      if (!control) throw new Error("Demo sign-in only works on the sample data.");
      return control.signInAs(email);
    },
    onSuccess: (user) => onSignedIn(qc, user),
  });
  return { ...m, signInAs: (email: string) => m.mutateAsync(email) };
}
export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        return await getApi().logout();
      } catch (e) {
        if (isApiError(e) && e.status === 401) return { ok: true as const }; // already signed out
        throw e;
      }
    },
    onSuccess: () => onSignedOut(qc),
  });
}
export function useDeleteMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => getApi().deleteMe(),
    onSuccess: () => {
      onSignedOut(qc);
      void qc.invalidateQueries({ queryKey: qk.establishments() });
    },
  });
}

/* ------------------------------------------------------------------ follows */

export function useFollows() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: qk.follows(), queryFn: () => getApi().follows(), enabled: signedIn });
}
export function useIsFollowing(licenseNo: string | null | undefined): boolean {
  const { data } = useFollows();
  return !!licenseNo && !!data?.items.some((f) => f.licenseNo === licenseNo);
}

const optimisticFollow = (s: EstablishmentSummary): Follow => ({
  licenseNo: s.licenseNo, businessName: s.businessName, neighborhood: s.neighborhood, followedAt: new Date().toISOString(),
  latestResult: s.latestResult, riskScore: s.riskScore, establishment: s,
});
function bumpFollowers(qc: QueryClient, licenseNo: string, by: 1 | -1) {
  const d = qc.getQueryData<EstablishmentDetail>(qk.establishment(licenseNo));
  if (d) qc.setQueryData<EstablishmentDetail>(qk.establishment(licenseNo), { ...d, followerCount: Math.max(0, d.followerCount + by) });
  return d;
}

/** follow.mutate({ licenseNo, place? }): `place` (any summary) lets the Following list show it at once. */
export function useFollow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: BodyOf<"follow"> & { place?: EstablishmentSummary }) => getApi().follow({ licenseNo: v.licenseNo }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: qk.follows() });
      const prev = qc.getQueryData<FollowsData>(qk.follows());
      const already = !!prev?.items.some((f) => f.licenseNo === v.licenseNo);
      const s = v.place ?? findSummary(qc, v.licenseNo);
      if (prev && !already && s) qc.setQueryData<FollowsData>(qk.follows(), { items: [optimisticFollow(s), ...prev.items] });
      const prevDetail = already ? undefined : bumpFollowers(qc, v.licenseNo, 1);
      return { prev, prevDetail };
    },
    onError: (_e, v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.follows(), ctx.prev);
      if (ctx?.prevDetail) qc.setQueryData(qk.establishment(v.licenseNo), ctx.prevDetail);
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: qk.follows() });
      void qc.invalidateQueries({ queryKey: qk.establishment(v.licenseNo) });
    },
  });
}

export function useUnfollow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: ParamsOf<"unfollow">) => getApi().unfollow(v),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: qk.follows() });
      const prev = qc.getQueryData<FollowsData>(qk.follows());
      const was = !prev || prev.items.some((f) => f.licenseNo === v.licenseNo);
      if (prev) qc.setQueryData<FollowsData>(qk.follows(), { items: prev.items.filter((f) => f.licenseNo !== v.licenseNo) });
      const prevDetail = was ? bumpFollowers(qc, v.licenseNo, -1) : undefined;
      return { prev, prevDetail };
    },
    onError: (_e, v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.follows(), ctx.prev);
      if (ctx?.prevDetail) qc.setQueryData(qk.establishment(v.licenseNo), ctx.prevDetail);
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: qk.follows() });
      void qc.invalidateQueries({ queryKey: qk.establishment(v.licenseNo) });
    },
  });
}

/**
 * One Follow button's state: { signedIn, isFollowing, isPending, toggle(place) }. Signed out, toggle does
 * nothing and returns false, so the caller can send the person to /login.
 */
export function useFollowToggle(licenseNo: string) {
  const signedIn = useSignedIn();
  const isFollowing = useIsFollowing(licenseNo);
  const follow = useFollow();
  const unfollow = useUnfollow();
  const toggle = useCallback(
    (place?: EstablishmentSummary) => {
      if (!signedIn) return false;
      if (isFollowing) unfollow.mutate({ licenseNo });
      else follow.mutate({ licenseNo, ...(place ? { place } : {}) });
      return true;
    },
    [signedIn, isFollowing, licenseNo, follow, unfollow],
  );
  return { signedIn, isFollowing, isPending: follow.isPending || unfollow.isPending, toggle };
}

/* ------------------------------------------------------------------ alerts */

export function useAlerts() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: qk.alerts(), queryFn: () => getApi().alerts(), enabled: signedIn });
}
/** Unread alerts (badge on Following and the bell); 0 when signed out. */
export function useUnreadCount(): number {
  return useAlerts().data?.unread ?? 0;
}

function markRead(qc: QueryClient, ids: ReadonlySet<number> | null) {
  const prev = qc.getQueryData<AlertsData>(qk.alerts());
  if (prev) {
    const items = prev.items.map((a) => (ids == null || ids.has(a.alertId) ? { ...a, isRead: true } : a));
    qc.setQueryData<AlertsData>(qk.alerts(), { items, unread: items.filter((a) => !a.isRead).length });
  }
  return prev;
}

export function useReadAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: ParamsOf<"readAlert">) => getApi().readAlert(v),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: qk.alerts() });
      return { prev: markRead(qc, new Set([v.id])) };
    },
    onError: (_e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(qk.alerts(), ctx.prev); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: qk.alerts() }); },
  });
}
/** "Mark all read": readAlert for every unread alert (there is no bulk route), applied at once, rolled back on error. */
export function useReadAllAlerts() {
  const qc = useQueryClient();
  // onMutate runs before mutationFn and marks everything read in the cache, so it hands over the unread ids it saw
  const unreadIds = useRef<number[]>([]);
  return useMutation({
    mutationFn: async () => {
      const ids = unreadIds.current;
      await Promise.all(ids.map((id) => getApi().readAlert({ id })));
      return { ok: true as const };
    },
    onMutate: async () => {
      const before = qc.getQueryData<AlertsData>(qk.alerts());
      unreadIds.current = (before?.items ?? []).filter((a) => !a.isRead).map((a) => a.alertId);
      await qc.cancelQueries({ queryKey: qk.alerts() });
      markRead(qc, null);
      return { prev: before };
    },
    onError: (_e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(qk.alerts(), ctx.prev); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: qk.alerts() }); },
  });
}

/* ------------------------------------------------------------------ reviews + admin */

/**
 * addReview.mutate({ licenseNo, rating, body }): one review per person per place, so posting again replaces theirs.
 * The returned review (mine: true) goes to the top of the cached list at once; the list and the summary refetch.
 */
export function useAddReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: ParamsOf<"addReview"> & BodyOf<"addReview">) => getApi().addReview({ licenseNo: v.licenseNo }, { rating: v.rating, body: v.body }),
    onSuccess: (review, v) => {
      const prev = qc.getQueryData<ResponseOf<"reviews">>(qk.reviews(v.licenseNo));
      if (prev) qc.setQueryData<ResponseOf<"reviews">>(qk.reviews(v.licenseNo), { items: [{ ...review, mine: true }, ...prev.items.filter((r) => !r.mine && r.reviewId !== review.reviewId)] });
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: qk.reviews(v.licenseNo) });
      void qc.invalidateQueries({ queryKey: qk.establishment(v.licenseNo) });
      void qc.invalidateQueries({ queryKey: [R, "insights", "reviews-vs-inspections"] });
    },
  });
}

/** POST /admin/inspections → { inspectionId, alertsCreated }; refreshes everything that shows latest results. */
export function useAdminInspection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: BodyOf<"adminInspection">) => getApi().adminInspection(v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.establishments() });
      void qc.invalidateQueries({ queryKey: qk.chains() });
      void qc.invalidateQueries({ queryKey: qk.insights() });
      void qc.invalidateQueries({ queryKey: [R, "me"] });
    },
  });
}
export function useAdminDeleteReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: ParamsOf<"adminDeleteReview">) => getApi().adminDeleteReview(v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.allReviews() });
      void qc.invalidateQueries({ queryKey: qk.establishments() });
      void qc.invalidateQueries({ queryKey: [R, "insights", "reviews-vs-inspections"] });
    },
  });
}
