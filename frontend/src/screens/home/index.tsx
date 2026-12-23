/**
 * Home = design-lab/ui/home-a.js (option A Feed) + option D's last-three-inspection slots on every card
 * (home-d.js, the kit's InspectionSlots) + a "Help me choose" card that opens the re-rank finder (/choose).
 * Location chip + search up top (phone: header + sticky search; desktop: the shell's top bar), cuisine tiles,
 * a Filters / Pass only / neighborhood chip row with a polite count, a calm row for a new result on a followed
 * place, then carousels of store cards: Recently inspected, Places you follow, Most improved, All places near
 * you (grid, Show more) and Boston's numbers. Chips filter every row (a server search around the chosen point);
 * "See all" opens /search with the same filters. Data: the location chip's point (nearby/point.ts over useArea()) and the data hooks only.
 */
import type { EstablishmentSummary } from "@safeplate/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { MobileHeader, Screen, useAnnounce, useIsDesktop } from "../../app";
import {
  CUISINE_GROUPS, DEMO_POINT, placeDistanceM, type QueryOf, useAlerts, useFollows, useMe, useMeta, useMostImproved, useNearby, useNeighborhoods, useSearch,
} from "../../data";
import {
  Button, Carousel, Chip, ChipMulti, ChipRow, EmptyState, FilterPill, formatDate, Icon, ResultMark, SearchField, SectionHeader,
  Sheet, SkeletonCarousel, vars,
} from "../../ui";
import { useAreaPoint } from "../nearby/point";
import { ChooseCard, CityCard, Cuisines, FeedCard } from "./parts";
import "./home.css";

/** "Near you" = within 1.6 mi of the chosen point (home-a.js K.data.nearby(400, 1.6)) */
const NEAR_M = 2575;
const RESULTS = [
  { id: "pass", label: "Pass", icon: "pass" },
  { id: "fail", label: "Fail", icon: "fail" },
  { id: "closed", label: "Closed", icon: "store" },
] as const;
type ResultId = (typeof RESULTS)[number]["id"];

interface Filters { group: string | null; hood: string; results: ResultId[]; lowRisk: boolean; recent: boolean }
const NONE: Filters = { group: null, hood: "near", results: [], lowRisk: false, recent: false };
const sheetCount = (f: Filters) => (f.results.length ? 1 : 0) + (f.lowRisk ? 1 : 0) + (f.recent ? 1 : 0);
const passOnly = (f: Filters) => f.results.length === 1 && f.results[0] === "pass";

/** the filters as a search query around the point (nearest first) */
function toQuery(f: Filters, at: { lat: number; lng: number }, hoodId: number | null): QueryOf<"search"> {
  return {
    lat: at.lat, lng: at.lng, sort: "relevance", limit: 50,
    ...(f.group ? { cuisines: [f.group] } : {}),
    ...(f.results.length ? { results: f.results } : {}),
    ...(f.lowRisk ? { riskMax: 39 } : {}),
    ...(f.recent ? { withinDays: 90 } : {}),
    ...(hoodId ? { neighborhoods: [hoodId] } : {}),
  };
}

/** the same filters as /search URL params ("See all") */
function searchHref(f: Filters, hoodId: number | null, extra: Record<string, string>) {
  const sp = new URLSearchParams(extra);
  if (f.group) sp.set("cuisines", f.group);
  if (f.results.length) sp.set("results", f.results.join(","));
  if (f.lowRisk) sp.set("riskMax", "39");
  if (f.recent) sp.set("withinDays", "90");
  if (hoodId) sp.set("neighborhoods", String(hoodId));
  return `/search?${sp.toString()}`;
}

export default function HomeScreen() {
  const ap = useAreaPoint();
  const from = ap.point ?? DEMO_POINT;
  const desktop = useIsDesktop();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const [f, setF] = useState<Filters>(NONE);
  const [shown, setShown] = useState(desktop ? 8 : 6);
  const said = useRef(false);

  // the neighborhoods around the point, nearest first (first appearance in the nearest kitchens)
  const around = useNearby(ap.point ? { lat: from.lat, lng: from.lng, radius: 5000, limit: 50 } : null);
  const hoodList = useNeighborhoods();
  const hoods = useMemo(() => {
    const seen: string[] = [];
    for (const p of around.data?.items ?? []) if (p.neighborhood && !seen.includes(p.neighborhood)) seen.push(p.neighborhood);
    return seen.slice(0, 7);
  }, [around.data]);
  const idOf = (name: string) => hoodList.data?.items.find((n) => n.name === name)?.id ?? null;
  const hoodId = f.hood === "near" ? null : idOf(f.hood);

  const feed = useSearch(toQuery(f, from, hoodId), { enabled: !!ap.point && (f.hood === "near" || hoodId != null) });
  const near = f.hood === "near";
  const list = useMemo(() => {
    const items = feed.data?.items ?? [];
    return near ? items.filter((p) => (placeDistanceM(p, from) ?? Infinity) <= NEAR_M) : items;
  }, [feed.data, near, from]);
  const total = near ? list.length : (feed.data?.total ?? 0);
  const inList = useMemo(() => new Set(list.map((p) => p.licenseNo)), [list]);

  const me = useMe();
  const follows = useFollows();
  const alerts = useAlerts();
  // "Most improved" = /insights/recovery?kind=improved (latest result a pass after a fail), in the chosen neighborhood
  const improved = useMostImproved({ limit: 100, neighborhood: hoodId });
  const meta = useMeta();

  const anyFilter = !!(f.group || sheetCount(f) || !near);
  const where = near ? "near you" : `in ${f.hood}`;
  const refetching = feed.isPlaceholderData || (feed.isFetching && !feed.data);

  // the count is announced once the new rows are in
  useEffect(() => {
    if (!said.current || refetching || !feed.data) return;
    said.current = false;
    announce(total === 1 ? "1 place matches" : `${total} places match`);
  }, [refetching, feed.data, total, announce]);

  const change = (next: Filters) => { said.current = true; setF(next); setShown(desktop ? 8 : 6); };
  const clear = () => change(NONE);

  /* ---------- Filters sheet (bottom on the phone, right on desktop) */
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<Filters>(NONE);
  const draftQ = useSearch(toQuery(draft, from, draft.hood === "near" ? null : idOf(draft.hood)), { enabled: sheetOpen && !!ap.point });
  const draftN = draft.hood === "near"
    ? (draftQ.data?.items ?? []).filter((p) => (placeDistanceM(p, from) ?? Infinity) <= NEAR_M).length
    : (draftQ.data?.total ?? 0);
  const openFilters = () => { setDraft(f); setSheetOpen(true); };
  const nOn = sheetCount(f);

  /* ---------- rows */
  const recent = useMemo(() => list.slice().sort((a, b) => (b.latestResult?.date ?? "").localeCompare(a.latestResult?.date ?? "")).slice(0, 10), [list]);
  const followed = (follows.data?.items ?? []).map((x) => x.establishment).filter((x): x is EstablishmentSummary => !!x);
  const better = (improved.data ?? []).filter((x) => x.establishment && inList.has(x.licenseNo)).slice(0, 10);
  const alert = alerts.data?.items.find((a) => !a.isRead) ?? null;
  const unread = alerts.data?.unread ?? 0;

  const noMatch = (what: string) => (
    <EmptyState icon="search" title={`No ${what} match these filters`} body="Try another cuisine or neighborhood." compact level={3}
      actions={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
  );

  const all = list.slice(0, shown);
  const more = list.length > shown || (!near && feed.hasNextPage);
  const gridRef = useRef<HTMLUListElement>(null);
  const showMore = () => {
    const first = shown;
    setShown((n) => n + (desktop ? 8 : 6));
    if (list.length < first + (desktop ? 8 : 6) && feed.hasNextPage) void feed.fetchNextPage();
    requestAnimationFrame(() => requestAnimationFrame(() => gridRef.current?.querySelectorAll<HTMLElement>(".uk-card__link")[first]?.focus()));
  };

  return (
    <Screen title="Home" skeleton="feed" loading={!ap.point || (feed.isPending && feed.fetchStatus !== "idle")}>
      <h1 className="sr-only">Home</h1>
      {!desktop ? (
        <>
          <MobileHeader />
          <div className="uk-sticky">
            <SearchField placeholder="Restaurants or cuisines" onSubmit={(q) => navigate(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : "/search")} />
          </div>
        </>
      ) : null}

      <Cuisines items={CUISINE_GROUPS} value={f.group} onChange={(group) => change({ ...f, group })} />

      <ChipRow label="Filters and neighborhood" className="ha-chips">
        <FilterPill icon="sliders" aria-haspopup="dialog" aria-expanded={sheetOpen} set={nOn > 0} count={nOn}
          aria-label={nOn ? `Filters, ${nOn} on` : "Filters"} onClick={openFilters}>Filters</FilterPill>
        <FilterPill icon="pass" pressed={passOnly(f)} onClick={() => change({ ...f, results: passOnly(f) ? [] : ["pass"] })}>Pass only</FilterPill>
        <span className="uk-chiprow__sep" aria-hidden="true" />
        {[{ id: "near", label: "Near you" }, ...hoods.map((h) => ({ id: h, label: h }))].map((o) => (
          <Chip key={o.id} pressed={f.hood === o.id} onClick={() => change({ ...f, hood: o.id })}>{o.label}</Chip>
        ))}
      </ChipRow>

      <p className="ha-count">
        <span><b>{total}</b>{anyFilter ? (total === 1 ? " place matches" : " places match") : ` places ${where}`}</span>
        {anyFilter ? <><span aria-hidden="true">·</span><button type="button" className="uk-link" onClick={clear}><span>Clear filters</span></button></> : null}
      </p>

      {alert ? (
        <Link className="ha-alert" to="/following">
          <span className="ha-alert__icon" aria-hidden="true"><Icon name="bell" size={20} /><i /></span>
          <span className="ha-alert__text">
            <span>New result for <b>{alert.businessName}</b></span>
            <ResultMark category={alert.result.category} date={alert.inspectionDate} size="sm" />
          </span>
          {unread > 1 ? <span className="ha-alert__more">{unread} new</span> : null}
          <Icon name="chevron-right" size={18} />
        </Link>
      ) : null}

      <ChooseCard places={list.length ? list : (around.data?.items ?? [])} where={near ? "near you" : `in ${f.hood}`} />

      <div className="ha-rows">
        {refetching ? (
          <><SkeletonCarousel n={desktop ? 5 : 2} slots /><SkeletonCarousel n={desktop ? 5 : 2} slots /></>
        ) : (
          <>
            <Carousel
              title="Recently inspected"
              sub={`${near ? "Near you" : `In ${f.hood}`} · newest City results first`}
              seeAll={{ to: searchHref(f, hoodId, { preset: "recent", sort: "recent" }) }}
              items={recent.map((p, i) => <FeedCard key={p.licenseNo} p={p} from={from} eager={i < 2} />)}
              empty={noMatch("recent inspections")}
            />
            <Carousel
              title="Places you follow"
              sub={followed.length ? "We tell you when a new result comes in" : undefined}
              seeAll={followed.length ? { to: "/following" } : undefined}
              items={followed.map((p) => <FeedCard key={p.licenseNo} p={p} from={from} />)}
              empty={
                <EmptyState icon="follow" title="Follow places you love" compact level={3}
                  body="Tap the bookmark on any place to get an alert when a new result comes in."
                  actions={me.data ? null : <Button to="/login" variant="secondary">Sign in</Button>} />
              }
            />
            <Carousel
              title="Most improved"
              sub="Passed again after a failed inspection"
              seeAll={{ to: searchHref(f, hoodId, { preset: "improved", sort: "recent" }) }}
              items={better.map((x) => (
                <FeedCard key={x.licenseNo} p={x.establishment!} from={from} extra={
                  <>
                    <Icon name="check" size={16} />
                    <span className="ha-imp">
                      <span>Failed {formatDate(x.failDate)}</span>
                      {x.nextPassDate ? <span>Passed again {formatDate(x.nextPassDate)}{x.daysToRecover != null ? ` · ${x.daysToRecover} days later` : ""}</span> : null}
                    </span>
                  </>
                } />
              ))}
              empty={noMatch("improved places")}
            />
            <section className="uk-row ha-all">
              <SectionHeader title={`All places ${where}`} sub={`${total} kitchens, nearest first`} id="ha-all-h" action={{ label: "Map", to: "/nearby" }} />
              {list.length ? (
                <ul ref={gridRef} className={desktop ? "uk-grid" : "uk-grid uk-grid--rows"} style={vars({ "--uk-min": "250px" })} aria-labelledby="ha-all-h">
                  {all.map((p) => <li key={p.licenseNo}><FeedCard p={p} from={from} layout={desktop ? "tile" : "row"} /></li>)}
                </ul>
              ) : noMatch("places")}
              {more ? (
                <div className="ha-more"><Button variant="secondary" loading={feed.isFetchingNextPage} onClick={showMore}>Show more places</Button></div>
              ) : null}
            </section>
            {meta.data?.stats ? <CityCard stats={meta.data.stats} /> : null}
          </>
        )}
      </div>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Filters"
        footer={
          <>
            <Button variant="tertiary" onClick={() => setDraft({ ...draft, results: [], lowRisk: false, recent: false })}>Clear</Button>
            <Button variant="primary" size="lg" full disabled={!draftQ.isPlaceholderData && !draftQ.isFetching && draftN === 0}
              onClick={() => { setSheetOpen(false); change({ ...f, results: draft.results, lowRisk: draft.lowRisk, recent: draft.recent }); }}>
              {draftQ.data ? (draftN ? `Show ${draftN} ${draftN === 1 ? "place" : "places"}` : "No places match") : "Show places"}
            </Button>
          </>
        }>
        <fieldset className="ha-fs">
          <legend>Latest result</legend>
          <ChipMulti label="Latest result" wrap options={RESULTS.map((r) => ({ id: r.id, label: r.label, icon: r.icon }))} value={draft.results} onChange={(results) => setDraft({ ...draft, results })} />
        </fieldset>
        <fieldset className="ha-fs">
          <legend>Risk estimate</legend>
          <ChipRow label="Risk estimate" wrap><Chip pressed={draft.lowRisk} onClick={() => setDraft({ ...draft, lowRisk: !draft.lowRisk })}>Under 40 (very low or low)</Chip></ChipRow>
        </fieldset>
        <fieldset className="ha-fs">
          <legend>Last inspected</legend>
          <ChipRow label="Last inspected" wrap><Chip pressed={draft.recent} onClick={() => setDraft({ ...draft, recent: !draft.recent })}>Inspected in the last 90 days</Chip></ChipRow>
        </fieldset>
      </Sheet>
    </Screen>
  );
}
