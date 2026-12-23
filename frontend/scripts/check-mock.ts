/**
 * Mock adapter check: `npx tsx scripts/check-mock.ts` (from frontend/).
 * 1. Calls every SafePlateApi method with representative inputs and parses each response with its shared zod
 *    schema (routes[name].response), plus the error paths (400 / 401 / 403 / 404 / 409, injected 503).
 * 2. Roster consistency: unique license numbers, inspection and violation ids; neighborhood ↔ coordinates; every
 *    date on or before the data's as-of date (Nov 1, 2026); lab facts for named places.
 * 3. Canonical numbers: the City-wide tables sum to 9,412 / 6,683 / 2,589 / 3,184 / 1,260; 22 neighborhoods.
 * 4. Like the real data: City result codes (pass / fail / closed / other, never conditional), "other" rows only in
 *    histories, photoUrl always null, most places without a cuisine group, names as published (ALL CAPS, store numbers).
 * Exits 1 on the first failed section with every failure listed.
 */
import { routes, type RouteName } from "@safeplate/shared";
import { ApiError, type SafePlateApi } from "../src/data/api";
import { createMockApi, searchKey, soundex } from "../src/data/mock/adapter";
import { CANON, CANON_SUMS, NEIGHBORHOODS } from "../src/data/mock/city";
import { historyOf } from "../src/data/mock/history";
import { businessNameOf, CENTERS, roster } from "../src/data/mock/roster";
import { seedReviews } from "../src/data/mock/seed";
import { DATA_AS_OF } from "../src/data/mock/time";
import { DEMO_POINT, distanceM } from "../src/data/places";
import { RESULT_CODES } from "../src/data/results";

const failures: string[] = [];
const covered = new Set<RouteName>();
let checks = 0;
function ok(cond: unknown, msg: string) {
  checks++;
  if (!cond) failures.push(msg);
}
function parse<R extends RouteName>(name: R, data: unknown) {
  covered.add(name);
  const r = routes[name].response.safeParse(data);
  ok(r.success, `${name}: response fails its schema${r.success ? "" : ": " + JSON.stringify(r.error.issues[0])}`);
  return data as Awaited<ReturnType<SafePlateApi[R]>>;
}
async function expectError(label: string, status: number, fn: () => Promise<unknown>, name?: RouteName) {
  if (name) covered.add(name);
  try {
    await fn();
    ok(false, `${label}: expected ${status}, got success`);
  } catch (e) {
    ok(e instanceof ApiError && e.status === status, `${label}: expected ApiError ${status}, got ${e instanceof ApiError ? e.status + " " + e.code : String(e)}`);
  }
}

const api = createMockApi({ latency: 0, persist: false, readUrl: false });

/* ------------------------------------------------------------------ 1. every route */

const meta = parse("meta", await api.meta());
ok(meta.asOf === "2026-11-01" && meta.stats?.inspections === 9412 && meta.stats.passRate === 0.71 && meta.stats.establishments === 3184 && meta.stats.neighborhoods === 22, "meta: canonical numbers");
parse("health", await api.health());

const near = parse("nearby", await api.nearby({ lat: DEMO_POINT.lat, lng: DEMO_POINT.lng }));
ok(near.items.length > 0 && near.items.length <= 25, "nearby: default limit 25");
ok(near.items.every((x, i, a) => x.distanceM <= 800 && (i === 0 || a[i - 1]!.distanceM <= x.distanceM)), "nearby: within 800 m, nearest first");
const wide = parse("nearby", await api.nearby({ lat: DEMO_POINT.lat, lng: DEMO_POINT.lng, radius: 5000, limit: 50 }));
ok(wide.items.length === 50, "nearby: radius 5000 fills limit 50");
await expectError("nearby: outside Boston", 400, () => api.nearby({ lat: 40.7, lng: -74 }));

const all = parse("search", await api.search());
ok(all.total === roster().all.length && all.items.length === 20 && all.offset === 0, "search: no filters = every place, page of 20");
ok(all.facets?.neighborhood.length === 22 && all.facets.result.reduce((s, x) => s + x.count, 0) === all.total, "search: facets cover 22 neighborhoods, result counts sum to total");
ok(all.facets?.result.map((x) => x.value).join(",") === "pass,fail,closed", "search: result facets are pass / fail / closed (no conditional)");
const pho = parse("search", await api.search({ q: "pho", sort: "name", limit: 50 }));
ok(pho.total > 0 && pho.items.every((x) => /pho/i.test(x.businessName + " " + (x.cuisine ?? ""))), "search: q=pho matches names / cuisine");
const filtered = parse("search", await api.search({ results: ["fail", "closed"], riskMax: 70, cuisines: ["noodles"], withinDays: 365, sort: "risk" }));
ok(filtered.items.every((x, i, a) => x.latestResult?.category !== "pass" && (x.riskScore ?? 0) <= 70 && x.cuisineGroup === "noodles" && (i === 0 || (a[i - 1]!.riskScore ?? 0) <= (x.riskScore ?? 0))), "search: multi filters + risk sort");
const csv = parse("search", await api.search({ results: "pass,fail" as never, neighborhoods: "2,10" as never }));
ok(csv.total > 0 && csv.items.every((x) => (x.neighborhood === "Back Bay" || x.neighborhood === "Fenway") && x.latestResult?.category !== "closed"), "search: comma-separated lists (URL form)");
const nearest = parse("search", await api.search({ lat: DEMO_POINT.lat, lng: DEMO_POINT.lng, limit: 10 }));
const dists = nearest.items.map((x) => distanceM(DEMO_POINT, { lat: x.latitude!, lng: x.longitude! }));
ok(dists.every((d, i) => i === 0 || dists[i - 1]! <= d), "search: relevance with a point = nearest first");
const page2 = parse("search", await api.search({ limit: 20, offset: 20 }));
ok(page2.offset === 20 && page2.items[0]?.licenseNo !== all.items[0]?.licenseNo, "search: offset pages");
const pests = parse("search", await api.search({ violation: "pests", limit: 50 }));
ok(pests.total > 0 && pests.total < all.total, "search: violation category filter");
const noPests = parse("search", await api.search({ excludeViolation: "pests", limit: 50 }));
ok(noPests.total > 0 && noPests.total + pests.total === all.total, "search: excludeViolation = the complement of violation");
const both = parse("search", await api.search({ violation: "pests", excludeViolation: "pests" }));
ok(both.total === 0, "search: cited and not cited for one category = nothing");
const mixed = parse("search", await api.search({ violation: "temperature", excludeViolation: "pests", limit: 50 }));
ok(mixed.items.every((x) => !pests.items.some((y) => y.licenseNo === x.licenseNo)), "search: violation + excludeViolation together");
await expectError("search: bad sort", 400, () => api.search({ sort: "loudest" as never }));

// text matching (sp_search): normal form, filler words, close spellings, "similar"
ok(searchKey("Joe's  Café & Bar") === "joes cafe bar" && soundex("Pizzatalia") === soundex("pizatalia") && soundex("Starbucks") === soundex("starbuks"), "search: normal form (apostrophes dropped, & = space) + SOUNDEX");
ok(pho.similar === false, "search: an exact match is not similar");
const fig = parse("search", await api.search({ q: "Fig and Fennel", limit: 50 }));
ok(fig.total > 0 && fig.similar === false && fig.items.every((x) => x.businessName.startsWith("Fig & Fennel")), "search: filler words dropped, & = space (Fig and Fennel finds Fig & Fennel)");
const typo = parse("search", await api.search({ q: "larkspor", limit: 50 }));
ok(typo.total > 0 && typo.similar === true && typo.items.every((x) => /^larkspur/i.test(x.businessName)), "search: a close spelling (larkspor) comes back as Larkspur with similar = true");
const some = parse("search", await api.search({ q: "harbor and fennel", limit: 50 }));
ok(some.total > 0 && some.similar === true && some.items.every((x) => /harbor|fennel/i.test(x.businessName)), "search: no place has every word, so places with some of them, similar = true");
const across = parse("search", await api.search({ q: "noodle fenway", limit: 50 }));
ok(across.total > 0 && !across.similar && across.items.every((x) => x.neighborhood === "Fenway"), "search: words can match the name, cuisine, neighborhood or street");

// suggestions (sp_suggest)
const sgHarb = parse("suggest", await api.suggest({ q: "harb", lat: DEMO_POINT.lat, lng: DEMO_POINT.lng }));
ok(sgHarb.places.length === 6 && sgHarb.places.every((p, i, a) => /^harbor /i.test(p.businessName) && p.distanceM != null && (i === 0 || a[i - 1]!.distanceM! <= p.distanceM)), "suggest: names starting with q, nearest first, default limit 6");
ok(sgHarb.places.every((p) => p.latestResult == null || /^\d{4}-\d{2}-\d{2}$/.test(p.latestResult.date)), "suggest: places carry their dated latest result");
const sgEnd = parse("suggest", await api.suggest({ q: "end" }));
ok(sgEnd.neighborhoods.map((n) => n.name).join(",") === "North End,South End,West End" && sgEnd.neighborhoods.every((n) => n.count > 0), "suggest: neighborhoods with a word starting with q (end: North, South, West End)");
const sgBak = parse("suggest", await api.suggest({ q: "bak", limit: 3 }));
ok(sgBak.places.length === 3 && sgBak.places.every((p) => p.distanceM === null) && sgBak.cuisines[0]?.label === "Bakery" && sgBak.cuisines[0].group === "bakery" && sgBak.cuisines[0].count > 0, "suggest: cuisine labels with their group + count; limit; no point = no distance");
const sgTypo = parse("suggest", await api.suggest({ q: "larkspor" }));
ok(sgTypo.places.length > 0 && sgTypo.places.every((p) => /^larkspur /i.test(p.businessName)), "suggest: close spellings when no name matches as typed");
const sgFill = parse("suggest", await api.suggest({ q: "fig and fennel" }));
ok(sgFill.places.length > 0 && sgFill.places.every((p) => p.businessName.startsWith("Fig & Fennel")), "suggest: filler words dropped");
await expectError("suggest: empty q", 400, () => api.suggest({ q: " " }), "suggest");
await expectError("suggest: limit over 10", 400, () => api.suggest({ q: "ha", limit: 11 }), "suggest");

const juniper = roster().byName.get("Juniper Grill")!;
const det = parse("establishment", await api.establishment({ licenseNo: juniper.id }));
ok(det.businessName === "Juniper Grill" && det.neighborhood === "Charlestown" && det.riskScore === 61 && det.latestResult?.date === "2026-09-11" && det.latestResult.category === "fail" && det.latestResult.code === "HE_FailExt", "establishment: lab facts for Juniper Grill (the lab's conditional = failed, more time given to fix)");
ok(det.chain?.id === 1 && det.chainLocationCount === 3 && det.riskChange?.from === 52 && det.riskChange.to === 61, "establishment: chain + risk change");
ok(det.riskCompare?.[0]?.count === roster().all.length && det.photoUrl === null && det.cuisineGroup === "grill", "establishment: risk compare, no photo (the City has none), cuisine group from the name");
await expectError("establishment: unknown license", 404, () => api.establishment({ licenseNo: "L-1" }));
const ins = parse("inspections", await api.inspections({ licenseNo: juniper.id }));
ok(ins.items.filter((v) => v.result.category !== "other").map((v) => v.date).join(" ") === "2026-09-11 2025-12-08 2025-03-12 2024-08-05 2024-07-15 2023-10-13", "inspections: Juniper Grill history = lab");
ok(ins.items.every((v) => v.violations.every((x) => typeof x.plain === "string")), "inspections: plain-language lines");
const revs = parse("reviews", await api.reviews({ licenseNo: juniper.id }));
ok(revs.items.length === det.reviewSummary.count && revs.items.every((r) => !r.mine), "reviews: count = summary, none mine signed out");

const chains = parse("chains", await api.chains());
ok(chains.items.map((c) => `${c.chainName}:${c.locationCount}`).join(",") === "Juniper Grill:3,Bramble Bagel Co.:3,Copper Café:4", "chains: the lab's three chains");
const cmp = parse("chainCompare", await api.chainCompare({ id: 3 }));
ok(cmp.locations.length === 4 && cmp.locations.every((l) => l.businessName.startsWith("Copper Café") && l.chainId === 3), "chainCompare: Copper Café locations");
ok(cmp.locations.filter((l) => /^Copper Café No\. \d{4}$/.test(l.businessName)).length === 3, "chainCompare: chain locations carry store numbers, as the City publishes them");
await expectError("chainCompare: unknown", 404, () => api.chainCompare({ id: 99 }));
const hoods = parse("neighborhoods", await api.neighborhoods());
ok(hoods.items.length === 22 && ["Fenway", "Mission Hill", "Back Bay", "South End", "Roxbury", "South Boston Waterfront"].every((n) => hoods.items.some((h) => h.name === n)), "neighborhoods: the 22 the ETL assigns");
const cats = parse("violationCategories", await api.violationCategories());
ok(["temperature", "pests", "hygiene", "equipment", "storage", "facility", "documentation", "other"].every((slug) => cats.items.some((c) => c.slug === slug)), "violationCategories: the slugs");
const vtypes = parse("violationTypes", await api.violationTypes());
ok(vtypes.items.length > 0 && vtypes.items.every((v) => cats.items.some((c) => c.slug === v.category)), "violationTypes: non-empty, every category is a known slug");

const yearAgo = "2025-11-01";
const rec = parse("recovery", await api.recovery());
ok(rec.items.length > 0 && rec.items.length <= 50 && rec.items.every((r) => (r.nextPassDate == null || r.nextPassDate > r.failDate) && r.failDate >= yearAgo), "recovery (all): fails in the 12 months, next pass after the fail, default limit 50");
ok(rec.items.every((r, i, a) => i === 0 || a[i - 1]!.failDate >= r.failDate), "recovery (all): newest fail first");
const sumAll = rec.summary;
ok(sumAll.failedInspections >= rec.items.length && sumAll.recoveredShare != null && sumAll.recoveredShare > 0 && sumAll.recoveredShare < 1 && (sumAll.medianDaysToRecover ?? 0) > 0 && sumAll.repeatPlaces > 0, `recovery: summary ${JSON.stringify(sumAll)}`);
const imp = parse("recovery", await api.recovery({ kind: "improved", limit: 100 }));
ok(imp.items.length > 0 && imp.items.every((r) => r.nextPassDate && r.establishment?.latestResult?.category === "pass") && new Set(imp.items.map((r) => r.licenseNo)).size === imp.items.length, "recovery (improved): latest a pass after a fail, one row per place");
ok(imp.items.every((r, i, a) => i === 0 || a[i - 1]!.failDate >= r.failDate), "recovery (improved): newest fail first");
ok(JSON.stringify(imp.summary) === JSON.stringify(sumAll), "recovery: the summary doesn't depend on kind");
const rep = parse("recovery", await api.recovery({ kind: "repeat" }));
ok(rep.items.length > 0 && rep.items.length === sumAll.repeatPlaces && rep.items.every((r) => r.isRepeatFailure) && new Set(rep.items.map((r) => r.licenseNo)).size === rep.items.length, "recovery (repeat): one row per place that failed again, = summary.repeatPlaces");
const recHood = parse("recovery", await api.recovery({ kind: "improved", neighborhood: 10, limit: 5 }));
ok(recHood.items.length <= 5 && recHood.items.every((r) => r.establishment?.neighborhood === "Fenway") && recHood.summary.failedInspections < sumAll.failedInspections, "recovery: neighborhood + limit");
await expectError("recovery: bad kind", 400, () => api.recovery({ kind: "best" as never }));
const rvi = parse("reviewsVsInspections", await api.reviewsVsInspections());
ok(rvi.items.length > 0 && rvi.items.every((x) => x.reviewCount >= 3), "reviewsVsInspections: minReviews default 3");
parse("reviewsVsInspections", await api.reviewsVsInspections({ minReviews: 6 }));
const ni = parse("neighborhoodInsights", await api.neighborhoodInsights());
ok(ni.items.length === 22 && ni.city?.inspections === 9412 && ni.city.passed === 6683 && ni.city.failed === 2589 && ni.city.conditional === 0, "neighborhoodInsights: 22 + canonical city totals, no conditional");
ok(ni.items.every((x) => x.conditional === 0 && (x.months ?? []).every((m) => m.passed + m.failed <= m.inspections)), "neighborhoodInsights: no conditional, months add up");
ok(ni.items.reduce((s, x) => s + x.establishments, 0) === 3184 && ni.items.every((x) => (x.months ?? []).reduce((s, m) => s + m.inspections, 0) === x.inspections), "neighborhoodInsights: places sum 3,184; months sum per neighborhood");

parse("csrf", await api.csrf());
await expectError("me: signed out", 401, () => api.me(), "me");
await expectError("follows: signed out", 401, () => api.follows(), "follows");
await expectError("login: wrong password shape", 401, () => api.login({ email: "sam@example.com", password: "short" }));
await expectError("login: unknown email", 401, () => api.login({ email: "nobody@example.com", password: "a long enough pass" }));
await expectError("login: not an email", 400, () => api.login({ email: "nope", password: "x" }));

const sam = parse("login", await api.login({ email: "SAM@example.com ", password: "correct horse battery" }));
ok(sam.name === "Sam Rivera" && sam.role === "diner", "login: demo diner");
parse("me", await api.me());
const fol = parse("follows", await api.follows());
ok(fol.items.length === 11 && fol.items.every((f) => f.establishment?.licenseNo === f.licenseNo), "follows: the lab's six + five");
ok(fol.items[0]?.businessName.startsWith("Copper Café") === true && fol.items[0].latestResult?.category === "closed" && fol.items[0].latestResult.code === "HE_Closure", "follows: newest result first (the Downtown closure)");
const al = parse("alerts", await api.alerts());
ok(al.items.length === 7 && al.unread === 3 && al.items[0]?.businessName.startsWith("Copper Café") === true && al.items[0].result.category === "closed" && al.items[0].previousResult?.category === "fail", "alerts: seven seeded, three unread, newest = the closure after a fail");
ok(al.items.every((a) => a.result.category === "fail" || a.result.category === "closed"), "alerts: only fail / closed results (trigger rule)");
ok(al.items.every((a) => !("kind" in a) && !("scoreFrom" in a)), "alerts: no score-change kind");
const followedAt = new Map(fol.items.map((f) => [f.licenseNo, f.followedAt]));
ok(al.items.every((a) => Date.parse(a.createdAt) >= Date.parse(a.inspectionDate) && a.inspectionDate >= (followedAt.get(a.licenseNo) ?? "9").slice(0, 10)), "alerts: for followed places, inspected after the follow, created after the inspection");
const target = roster().byName.get("Harbor Kitchen")!;
const before = (await api.establishment({ licenseNo: target.id })).followerCount;
parse("follow", await api.follow({ licenseNo: target.id }));
parse("follow", await api.follow({ licenseNo: target.id })); // idempotent
ok((await api.establishment({ licenseNo: target.id })).followerCount === before + 1, "follow: follower count +1 (once)");
parse("unfollow", await api.unfollow({ licenseNo: target.id }));
ok((await api.follows()).items.length === 11, "unfollow: back to eleven");
parse("readAlert", await api.readAlert({ id: 6 }));
ok((await api.alerts()).unread === 2, "readAlert: unread 3 → 2");
await expectError("readAlert: not mine / missing", 404, () => api.readAlert({ id: 9999 }));
await expectError("admin as diner", 403, () => api.adminInspection({ licenseNo: target.id, date: "2026-11-01", resultCode: "HE_Pass" }));
const reviewsBefore = (await api.reviews({ licenseNo: target.id })).items.length;
const myReview = parse("addReview", await api.addReview({ licenseNo: target.id }, { rating: 4, body: "Tidy counter, quick service." }));
const afterFirst = await api.reviews({ licenseNo: target.id });
ok(afterFirst.items[0]?.reviewId === myReview.reviewId && afterFirst.items[0].mine === true && myReview.mine === true && afterFirst.items.filter((r) => r.mine).length === 1, "addReview: newest first, marked mine");
const again = parse("addReview", await api.addReview({ licenseNo: target.id }, { rating: 2, body: "Second visit was slower." }));
const afterSecond = await api.reviews({ licenseNo: target.id });
ok(again.reviewId === myReview.reviewId && afterSecond.items.length === reviewsBefore + 1 && afterSecond.items[0]?.rating === 2 && afterSecond.items[0].body === "Second visit was slower.", "addReview: posting again replaces the person's review");
ok((await api.establishment({ licenseNo: target.id })).reviewSummary.count === reviewsBefore + 1, "addReview: summary counts one review per person");
await expectError("addReview: empty body", 400, () => api.addReview({ licenseNo: target.id }, { rating: 3, body: "   " }));
await expectError("addReview: rating 6", 400, () => api.addReview({ licenseNo: target.id }, { rating: 6, body: "x" }));
parse("logout", await api.logout());
ok((await api.reviews({ licenseNo: target.id })).items.every((r) => !r.mine), "reviews: nothing is mine once signed out");
await expectError("addReview: signed out", 401, () => api.addReview({ licenseNo: target.id }, { rating: 4, body: "x" }));
await expectError("logout: twice", 401, () => api.logout());

parse("login", await api.login({ email: "admin@example.com", password: "admin demo password" }));
const ferry = roster().byName.get("Ferry Grill")!;
const riskBefore = (await api.establishment({ licenseNo: ferry.id })).riskScore!;
const made = parse("adminInspection", await api.adminInspection({ licenseNo: ferry.id, date: "2026-11-01", resultCode: "HE_Fail", violations: [{ code: "V-301", comments: "Soup at 48°F." }, { code: "V-110" }] }));
ok(made.alertsCreated === 1, "adminInspection: fail → one alert for Sam (follows Ferry Grill)");
const wharf = roster().byName.get("Wharf Oyster Bar")!, ferryCafe = roster().byName.get("Ferry Café")!;
ok((await api.adminInspection({ licenseNo: wharf.id, date: "2026-11-01", resultCode: "HE_Pass" })).alertsCreated === 0, "adminInspection: pass → no alert");
ok((await api.adminInspection({ licenseNo: ferryCafe.id, date: "2026-10-31", resultCode: "HE_TSOP", violations: [{ code: "V-110" }] })).alertsCreated === 1, "adminInspection: closed (permit suspended) → one alert");
ok((await api.adminInspection({ licenseNo: target.id, date: "2026-10-31", resultCode: "HE_Hearing" })).alertsCreated === 0, "adminInspection: fail at a place nobody follows → no alert");
ok((await api.adminInspection({ licenseNo: wharf.id, date: "2026-10-30", resultCode: "HE_Filed" })).alertsCreated === 0, "adminInspection: a filed record → no alert");
ok((await api.establishment({ licenseNo: wharf.id })).latestResult?.date === "2026-11-01", "adminInspection: a filed record never becomes the latest result");
await expectError("adminInspection: same date", 409, () => api.adminInspection({ licenseNo: ferry.id, date: "2026-11-01", resultCode: "HE_Pass" }));
await expectError("adminInspection: unknown result", 400, () => api.adminInspection({ licenseNo: ferry.id, date: "2026-10-30", resultCode: "MAYBE" }));
await expectError("adminInspection: future", 400, () => api.adminInspection({ licenseNo: ferry.id, date: "2026-12-25", resultCode: "HE_Pass" }));
const after = await api.establishment({ licenseNo: ferry.id });
ok(after.latestResult?.category === "fail" && after.latestResult.date === "2026-11-01" && after.riskScore! > riskBefore && after.inspectionCount === historyOf(ferry).visits.length + 1, "adminInspection: latest result + risk move");
const seedRev = seedReviews()[0]!;
parse("adminDeleteReview", await api.adminDeleteReview({ id: seedRev.reviewId }));
await expectError("adminDeleteReview: again", 404, () => api.adminDeleteReview({ id: seedRev.reviewId }));
parse("adminDeleteReview", await api.adminDeleteReview({ id: myReview.reviewId }));
await api.logout();

await api.login({ email: "sam@example.com", password: "correct horse battery" });
const al2 = await api.alerts();
ok(al2.items.length === 9 && al2.unread === 4 && al2.items[0]?.licenseNo === ferryCafe.id && al2.items[0].result.category === "closed" && al2.items[1]?.licenseNo === ferry.id && al2.items[1].result.category === "fail" && al2.items[1].violationCount === 2, "trigger: Sam got the closure and the fail, newest first");
parse("deleteMe", await api.deleteMe());
await expectError("login after delete", 401, () => api.login({ email: "sam@example.com", password: "correct horse battery" }));
const nu = parse("register", await api.register({ name: "Test Person", email: "test@example.com", password: "twelve chars ok" }));
ok(nu.role === "diner" && (await api.follows()).items.length === 0 && (await api.alerts()).unread === 0, "register: signed in, empty follows + alerts");
await expectError("register: same email", 409, () => api.register({ name: "Again", email: "test@example.com", password: "twelve chars ok" }));
await expectError("register: short password", 400, () => api.register({ name: "X", email: "x@example.com", password: "short" }));
await expectError("register: over 72 bytes", 400, () => api.register({ name: "X", email: "y@example.com", password: "é".repeat(40) }));

// latency + injected errors
api.control.configure({ latency: [350, 700] });
const t0 = performance.now();
await api.meta();
const took = performance.now() - t0;
ok(took >= 340 && took < 900, `latency: one call took ${Math.round(took)} ms (want 350–700)`);
api.control.configure({ latency: 0, errors: { search: 1 } });
await expectError("mockError=search", 503, () => api.search());
api.control.configure({ errors: {} });
parse("search", await api.search({ limit: 1 }));

const missing = (Object.keys(routes) as RouteName[]).filter((r) => !covered.has(r));
ok(missing.length === 0, "every route exercised (missing: " + missing.join(", ") + ")");

/* ------------------------------------------------------------------ 2. roster consistency */

const places = roster().all;
ok(places.length === 391 && places.filter((p) => p.source === "lab").length === 360, `roster: 360 lab + 7 chain + 24 supplement (got ${places.length})`);
ok(new Set(places.map((p) => p.id)).size === places.length, "roster: unique license numbers");
const hoodNames = new Set(NEIGHBORHOODS.map((n) => n.name));
ok(hoodNames.size === 22 && new Set(places.map((p) => p.neighborhood)).size === 22, "roster: all 22 neighborhoods have places");
for (const p of places) {
  ok(hoodNames.has(p.neighborhood), `${p.name}: unknown neighborhood ${p.neighborhood}`);
  // the generator places a point at most 2 radii from one of its own neighborhood's centres (1.35× in longitude)
  const own = CENTERS.filter((c) => c[2] === p.neighborhood);
  const d = Math.min(...own.map((c) => distanceM({ lat: c[0], lng: c[1] }, p) / (c[3] * 111_320)));
  ok(d <= 2 * 1.35 + 0.01, `${p.name} (${p.id}): coordinates ${p.lat}, ${p.lng} are not in ${p.neighborhood}`);
  ok(p.inspected <= DATA_AS_OF, `${p.name}: latest inspection after the as-of date`);
}
const inspIds = new Set<number>(), violIds = new Set<number>();
let dupInsp = 0, dupViol = 0, lateVisit = 0;
for (const p of places) {
  for (const v of historyOf(p).visits) {
    if (inspIds.has(v.inspectionId)) dupInsp++;
    inspIds.add(v.inspectionId);
    if (v.date > DATA_AS_OF) lateVisit++;
    for (const x of v.violations) { const id = v.inspectionId * 100 + x.n; if (violIds.has(id)) dupViol++; violIds.add(id); }
  }
}
ok(dupInsp === 0 && dupViol === 0, `roster: unique inspection (${dupInsp}) and violation (${dupViol}) ids`);
ok(lateVisit === 0, `roster: ${lateVisit} visits after Nov 1, 2026`);
ok(seedReviews().every((r) => Date.parse(r.createdAt) <= Date.parse("2026-11-01T23:59:59-05:00")), "reviews: none after the as-of date");
ok(new Set(seedReviews().map((r) => r.reviewId)).size === seedReviews().length, "reviews: unique ids");
const lab = places.filter((p) => p.source === "lab");
const counts = { pass: 0, conditional: 0, fail: 0 };
lab.forEach((p) => counts[p.result]++);
ok(counts.pass === 246 && counts.conditional === 80 && counts.fail === 34, "roster: lab result split 246 / 80 / 34");
const share = places.filter((p) => p.result === "pass").length / places.length;
ok(Math.abs(share - CANON.passRate) <= 0.05, `roster-derived pass share ${(share * 100).toFixed(1)} % within 5 points of the City's 71 %`);
const fixtures: [string, string, string, string, number, string][] = [
  ["Ferry Grill", "L-248388", "East Boston", "conditional", 32, "2026-10-10"],
  ["Wharf Oyster Bar", "L-615903", "South Boston", "pass", 20, "2026-10-27"],
  ["Cobble Market", "L-295574", "Charlestown", "fail", 87, "2026-07-19"],
  ["Copper Café", "L-390545", "North End", "pass", 28, "2026-10-15"],
];
for (const [name, id, hood, result, risk, date] of fixtures) {
  const p = roster().byName.get(name);
  ok(p && p.id === id && p.neighborhood === hood && p.result === result && p.risk === risk && p.inspected === date, `lab fixture: ${name}`);
}

/* ------------------------------------------------------------------ 3. canonical numbers */

ok(CANON_SUMS.monthInspections === 9412 && CANON_SUMS.monthPassed === 6683 && CANON_SUMS.monthFailed === CANON.failed && CANON.failed === 2589, "canonical: months sum to 9,412 / 6,683 / 2,589");
ok(CANON_SUMS.hoodPlaces === 3184 && CANON_SUMS.hoodInspections === 9412 && CANON_SUMS.hoodPassed === 6683 && CANON_SUMS.hoodFailed === 2589, "canonical: neighborhoods sum to 3,184 / 9,412 / 6,683 / 2,589");
ok(CANON_SUMS.criticalCitations === 1260, "canonical: critical citations 1,260");
ok(Math.round((CANON.passed / CANON.inspections) * 100) === 71, "canonical: 71 % passed");

/* ------------------------------------------------------------------ 4. like the real data */

const codes = new Set<string>(RESULT_CODES.map((c) => c.code));
let otherRows = 0, badCodes = 0, otherLatest = 0;
const sums = (await api.search({ limit: 50 })).items;
for (const p of places) {
  const h = historyOf(p).visits;
  otherRows += h.filter((v) => v.result === "other").length;
  badCodes += h.filter((v) => !codes.has(v.code) || (v.result as string) === "conditional").length;
}
for (let off = 0; off < places.length; off += 50) {
  for (const x of (await api.search({ limit: 50, offset: off })).items) if (!x.latestResult || x.latestResult.category === "other" || (x.recentResults ?? []).some((r) => r.category === "other")) otherLatest++;
}
ok(badCodes === 0, `results: every visit has a City code (pass / fail / closed / other), ${badCodes} don't`);
ok(otherRows > 20, `results: some histories have "other" rows (filed, not required): ${otherRows}`);
ok(otherLatest === 0, `results: "other" is never a latest or recent result (${otherLatest})`);
const juniperIns = (await api.inspections({ licenseNo: juniper.id })).items;
ok(juniperIns.every((v) => codes.has(v.result.code)), "inspections: City result codes");
const noGroup = places.filter((p) => !(sums.find((x) => x.licenseNo === p.id)?.cuisineGroup ?? null)).length;
const grouped = places.filter((p) => /Bakery|Bagel|Noodle|Pho|Oyster|Grill|Slice|Taqueria|Curry|Market/.test(p.name)).length;
ok(noGroup > 0 && grouped < places.length * 0.6, `cuisine: groups come from name keywords only (${grouped} of ${places.length} have one)`);
ok(sums.every((x) => x.photoUrl === null), "photos: photoUrl is always null (the City has none)");
ok(places.some((p) => p.source === "supplement" && businessNameOf(p) === p.name.toUpperCase()), "names: some ALL CAPS, as published");

/* ------------------------------------------------------------------ report */

if (failures.length) {
  console.error(`check-mock: ${failures.length} of ${checks} checks failed`);
  for (const f of failures) console.error("  ✗ " + f);
  process.exit(1);
}
console.log(`check-mock: all ${checks} checks passed · ${covered.size} routes · ${places.length} places (${counts.pass}/${counts.conditional}/${counts.fail} lab split)`);
