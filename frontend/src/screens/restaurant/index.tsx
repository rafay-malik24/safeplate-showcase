/**
 * Restaurant `/r/:licenseNo` (design-lab/ui/restaurant-a.js, option A Store page, built from restaurant-parts.js):
 * a wide photo with the info card over it (name, cuisine · neighborhood · distance, address, license, followers),
 * a sticky Overview · Inspections · Violations · Compare · Reviews section nav (scroll spy, focus never hidden under
 * it), and stacked sections. Desktop keeps the latest City result, SafePlate's risk estimate and Follow in a sticky side
 * panel; the phone shows them in the card and gets a compact header (Back, name, Follow) once the photo scrolls away.
 * Inspections = option D's timeline (restaurant-d.js: visit slots → the selected visit in plain language).
 * Compare = how the estimate sits among Boston / neighborhood kitchens, among the chain's other locations (ChainCompare:
 * a sorted list with this location marked, the full table at /chains/:id) and nearby kitchens. Long inspection and
 * violation histories start with the recent ones, with Show older / Show fewer. Reviews = diners' opinions next to (never mixed with) the City's results.
 * Opened from a card, the tapped photo and name show at once (useZoomSeed)
 * while the data loads. `?visit=YYYY-MM-DD` opens the timeline on that visit. Unknown license → not found.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { EstablishmentDetail, NearbyEstablishment } from "@safeplate/shared";
import { Credit, MobileHeader, NAV, Screen, TAB_ROOT, useIsDesktop, useLayer, useNav, useReduceMotion, useArea, useZoomSeed } from "../../app";
import { isApiError, placeDistanceM, useCachedSummary, useEstablishment, useInspections, useNearby } from "../../data";
import {
  Button, Carousel, EmptyState, ErrorState, Icon, IconButton, PlaceCard, PlacePhoto, ResultMark, RiskMeter, Skeleton, TextLink,
  cx, formatDate, formatDistance, placeName, plural, useAsOf, useShimmerSync,
} from "../../ui";
import { ChainCompare } from "./ChainCompare";
import { allViolations, ago, latestDecided, slug, visitsOf, visitSummary, type Visit } from "./facts";
import { useFollowActions, type FollowActions } from "./follow";
import { About, Groups, ResultKey, RiskBlock, SevTiles } from "./parts";
import { cardPhoto, heroPhoto } from "./photo";
import { Reviews, reviewSummaryLine } from "./Reviews";
import { Swarm } from "./Swarm";
import { Timeline } from "./Timeline";
import { ViolationList } from "./Violations";
import "./restaurant.css";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "inspections", label: "Inspections" },
  { id: "violations", label: "Violations" },
  { id: "compare", label: "Compare" },
  { id: "reviews", label: "Reviews" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

export default function RestaurantScreen() {
  const { licenseNo = "" } = useParams();
  const [params] = useSearchParams();
  const detail = useEstablishment(licenseNo);
  const insp = useInspections(licenseNo);
  const cached = useCachedSummary(licenseNo);
  const seed = useZoomSeed();
  const err = detail.error ?? insp.error;
  const missing = (e: unknown) => isApiError(e) && (e.status === 404 || e.status === 400);
  const notFound = missing(detail.error) || missing(insp.error);
  const loading = !err && (detail.isPending || insp.isPending);
  const known = detail.data ? placeName(detail.data) : seed?.name ?? (cached ? placeName(cached) : null);
  return (
    <Screen
      title={notFound ? "Restaurant" : known ?? "Restaurant"}
      skeleton={<RestaurantSkeleton name={known} src={seed?.src} srcSet={seed?.srcSet} />}
      loading={loading}
      credit={false}
    >
      {notFound ? (
        <NotFound licenseNo={licenseNo} />
      ) : err || !detail.data || !insp.data ? (
        <div className="ra rd-root rx-state">
          <MobileHeader back />
          <h1>{known ?? "Restaurant"}</h1>
          <ErrorState
            title="This page didn't load"
            body="We couldn't load this restaurant's City record. Check your connection and try again."
            retrying={detail.isFetching || insp.isFetching}
            onRetry={() => { void detail.refetch(); void insp.refetch(); }}
          />
          <Credit />
        </div>
      ) : (
        <StorePage place={detail.data} visits={visitsOf(insp.data.items)} visit={params.get("visit")} />
      )}
    </Screen>
  );
}

/* ------------------------------------------------------------------ the page */

function StorePage({ place: p, visits, visit }: { place: EstablishmentDetail; visits: Visit[]; visit: string | null }) {
  const desktop = useIsDesktop();
  const mobile = !desktop;
  const reduce = useReduceMotion();
  const layer = useLayer();
  const area = useArea();
  const follow = useFollowActions();
  const uid = useId();
  const name = placeName(p);
  const asOf = useAsOf();
  const latest = latestDecided(visits);
  const since = visits.length ? visits[visits.length - 1]!.date : null;
  const dist = placeDistanceM(p, area.origin);
  const hero = heroPhoto(p);
  const tab = layer.tab;
  const tabLabel = NAV.find((n) => n.id === tab)?.label ?? "Home";
  const hood = p.neighborhood;

  const heads = useRef<Partial<Record<SectionId, HTMLHeadingElement | null>>>({});
  const tabsEl = useRef<HTMLElement>(null);
  const heroEl = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<SectionId>("overview");
  const [barOn, setBarOn] = useState(false);

  /* ---- scrolling: offset under the sticky bars, scroll spy, the phone's compact bar ---- */
  const offset = () => (mobile ? 56 : 0) + (tabsEl.current?.offsetHeight ?? 52) + 12;
  const topOf = (el: Element) => {
    const sc = layer.scroller.current!;
    return el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
  };
  const jump = (id: SectionId) => {
    const h = heads.current[id];
    const sc = layer.scroller.current;
    if (!h || !sc) return;
    const y = Math.max(0, topOf(h) - offset());
    sc.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
    h.focus({ preventScroll: true });
  };

  useEffect(() => {
    const sc = layer.scroller.current;
    if (!sc) return;
    // keyboard focus never hides under the sticky section nav (+ the phone's compact bar), WCAG 2.4.11
    const pad = () => sc.style.setProperty("--sp-scroll-pad-top", `${(mobile ? 56 : 0) + (tabsEl.current?.offsetHeight ?? 52) + 16}px`);
    pad();
    let raf = 0;
    const run = () => {
      raf = 0;
      const top = sc.scrollTop, off = offset();
      let id: SectionId = "overview";
      if (top >= sc.scrollHeight - sc.clientHeight - 2) id = "reviews";
      else for (const s of SECTIONS) { const h = heads.current[s.id]; if (h && topOf(h) - off <= top + 8) id = s.id; }
      setCurrent(id);
      if (mobile && heroEl.current) setBarOn(heroEl.current.getBoundingClientRect().bottom - sc.getBoundingClientRect().top <= 100);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(run); };
    sc.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(pad);
    if (tabsEl.current) ro.observe(tabsEl.current);
    run();
    return () => { sc.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); ro.disconnect(); sc.style.removeProperty("--sp-scroll-pad-top"); };
  }, [mobile]); // eslint-disable-line react-hooks/exhaustive-deps

  // the current section's tab stays in view in the (phone) tab row
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const L = list.current;
    const a = L?.querySelector<HTMLElement>(`[data-sec="${current}"]`);
    if (L && a && L.scrollWidth > L.clientWidth) L.scrollTo({ left: Math.max(0, a.offsetLeft - 24), behavior: reduce ? "auto" : "smooth" });
  }, [current, reduce]);

  // ?visit= (a slot tapped on a card): open on the Inspections section once the page is there
  useLayoutEffect(() => {
    if (!visit || !visits.some((v) => v.date === visit)) return;
    const t = window.setTimeout(() => {
      const h = heads.current.inspections, sc = layer.scroller.current;
      if (h && sc) sc.scrollTop = Math.max(0, topOf(h) - offset());
    }, 60);
    return () => window.clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // after a visit is picked lower down, bring the panel's top back under the sticky nav
  const keepInView = (panel: HTMLElement) => {
    const sc = layer.scroller.current;
    if (!sc) return;
    const y = topOf(panel) - offset();
    if (y < sc.scrollTop - 1) sc.scrollTo({ top: Math.max(0, y), behavior: reduce ? "auto" : "smooth" });
  };

  const secId = (id: SectionId) => `${uid}-${id}`;
  const section = (id: SectionId, title: string, sub: ReactNode, ...kids: ReactNode[]) => (
    <section className="ra-sec" data-sec={id} aria-labelledby={secId(id)}>
      <div className="ra-sec__head">
        <h2 className="ra-sec__t" id={secId(id)} tabIndex={-1} ref={(el) => { heads.current[id] = el; }}>{title}</h2>
        {sub ? <p className="ra-sec__sub">{sub}</p> : null}
      </div>
      {kids}
    </section>
  );

  /* ---- hero + identity card ---- */
  const meta = [p.cuisine, hood, dist != null ? `${formatDistance(dist)} from you` : null].filter(Boolean).join(" · ");
  const followBtn = (o: { size?: "md" | "lg"; full?: boolean } = {}) => (
    <FollowButton place={p} follow={follow} size={o.size} full={o.full} />
  );
  const followers = plural(p.followerCount, "follower");

  const heroBox = (
    <div className="ra-hero" ref={heroEl}>
      <PlacePhoto name={name} src={hero?.src} srcSet={hero?.srcSet} sizes={mobile ? "100vw" : "1140px"} eager neighborhood={hood} />
      {hero ? <p className="ra-hero__cap">{mobile ? "Illustrative photo" : "Illustrative photo, not this kitchen"}</p> : null}
      {mobile ? (
        <div className="ra-hero__btns">
          <HeroBack />
          <span className="ra-hero__end">
            <IconButton icon="map" label={`View ${name} on the map`} variant="surface" to="/nearby" />
            <IconButton icon="search" label="Search restaurants" variant="surface" to="/search" />
          </span>
        </div>
      ) : null}
    </div>
  );

  const card = (
    <div className="ra-card">
      <span className="ra-logo" aria-hidden="true"><Icon name="utensils" size={mobile ? 30 : 34} /></span>
      <div className="ra-id">
        <h1 className="ra-name">{name}</h1>
        {meta ? <p className="ra-meta">{meta}</p> : null}
        <p className="ra-addr">
          <span><Icon name="pin" size={16} />{p.address}, Boston, MA {p.zip}</span>
          <span>License {p.licenseNo}</span>
        </p>
        {mobile ? (
          <div className="ra-facts">
            <ResultMark latest={p.latestResult} />
            <RiskMeter score={p.riskScore} size="md" band />
          </div>
        ) : (
          <div className="ra-facts">
            <span className="ra-facts__f"><Icon name="follow" size={18} /><span className="rd-followers">{followers}</span></span>
            <Button variant="secondary" size="sm" icon="map" to="/nearby">View on map</Button>
          </div>
        )}
        {mobile ? (
          <div className="ra-mfollow">
            {followBtn({ size: "lg", full: true })}
            <span className="rd-followers">{plural(p.followerCount, "person", "people")} following</span>
          </div>
        ) : null}
      </div>
    </div>
  );

  /* ---- section nav ---- */
  const tabs = (
    <nav className="ra-tabs" aria-label="Sections" ref={tabsEl}>
      <ul className="ra-tabs__list" ref={list}>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a className="ra-tab" href={`#${secId(s.id)}`} data-sec={s.id} aria-current={current === s.id ? "true" : undefined}
              onClick={(e) => { e.preventDefault(); jump(s.id); }}>{s.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );

  /* ---- sections ---- */
  const latestCard = latest ? (
    <div className="ra-latest">
      <h2 className="ra-panel__t">Latest City result</h2>
      <ResultMark category={latest.category} date={latest.date} />
      <p className="ra-when">
        Inspected <b>{ago(latest.date, asOf.ref).toLowerCase()}</b> · {visitSummary(latest)}{latest.corrected ? ` · ${latest.corrected} corrected on site` : ""}
      </p>
      {latest.total ? <SevTiles counts={latest.counts} label="Violations at the latest visit by severity" /> : null}
      {latest.total ? <TextLink onClick={() => jump("overview")}>What the inspector found</TextLink> : null}
    </div>
  ) : (
    <div className="ra-latest">
      <h2 className="ra-panel__t">Latest City result</h2>
      <ResultMark latest={null} />
      <p className="ra-when">The City hasn't inspected this kitchen yet.</p>
    </div>
  );

  const overview = section("overview", "Overview", mobile ? null : "The latest visit in plain language, and the license on file.",
    <div className="ra-stack" key="o">
      {latest ? (
        <div className="rd-card ra-found">
          <div className="rd-card__head">
            <h3 className="rd-card__t">What the inspector found</h3>
            <p className="rd-card__sub">{formatDate(latest.date)} visit · {visitSummary(latest)}</p>
          </div>
          {mobile && latest.total ? <SevTiles counts={latest.counts} label="Violations at the latest visit by severity" /> : null}
          <Groups visit={latest} level={4} />
        </div>
      ) : (
        <div className="rd-card"><p className="rd-none"><Icon name="info" size={18} />No City inspections on file yet.</p></div>
      )}
      {mobile ? <div className="rd-card"><RiskBlock place={p} level={3} /></div> : null}
      <div className="rd-card ra-about">
        <h3 className="rd-card__t">About this kitchen</h3>
        <About place={p} visits={visits.length} since={since} />
      </div>
    </div>);

  const [keyOpen, setKeyOpen] = useState(false);
  const inspections = section("inspections", "Inspections",
    visits.length ? `${plural(visits.length, "visit")} since ${formatDate(since!)} · newest first` : null,
    <div className="rd-card" key="i">
      {visits.length ? <Timeline name={name} visits={visits} initial={visit} onPick={keepInView} /> : <p className="rd-none"><Icon name="info" size={18} />No City inspections on file yet.</p>}
      <div className="ra-keybox">
        <button type="button" className="uk-link" aria-expanded={keyOpen} aria-controls={`${uid}-key`} onClick={() => setKeyOpen((o) => !o)}>
          <Icon name="info" size={18} /><span>How to read these results</span>
        </button>
        <div id={`${uid}-key`} hidden={!keyOpen}><ResultKey level={3} /></div>
      </div>
    </div>);

  const vCount = useMemo(() => allViolations(visits).reduce((n, g) => n + g.list.length, 0), [visits]);
  const violations = section("violations", "Violations",
    vCount ? `Everything the City recorded at ${visits.length === 1 ? "this visit" : `these ${visits.length} visits`}, most serious first.` : null,
    <div className="rd-card" key="v"><ViolationList visits={visits} /></div>);

  const compare = section("compare", "Compare", `Each dot is one licensed kitchen${asOf.label ? ` · as of ${asOf.label}` : ""}`,
    <div className="ra-stack" key="c">
      <div className="rd-card"><Swarm place={p} scopes={p.riskCompare ?? []} /></div>
      {p.chain ? <div className="rd-card"><ChainCompare place={p} /></div> : null}
      <Nearby place={p} follow={follow} />
    </div>);

  const reviews = section("reviews", "Reviews", reviewSummaryLine(p.reviewSummary),
    <div className="rd-card" key="r"><Reviews place={p} level={3} /></div>);

  const aside = desktop ? (
    <aside className="ra-aside" aria-label="Latest result and Follow">
      <div className="rd-card ra-panel">
        <div className="ra-panel__sec">{latestCard}</div>
        <div className="ra-panel__sec"><RiskBlock place={p} level={2} size="sm" /></div>
        <div className="ra-panel__sec">
          {followBtn({ size: "lg", full: true })}
          <p className="ra-panel__note">{followers} · we send an alert when the City posts a new result</p>
        </div>
      </div>
    </aside>
  ) : null;

  const crumbs = desktop ? (
    <nav className="ra-crumbs" aria-label="Breadcrumb">
      <ol>
        <li><Link to={TAB_ROOT[tab]} state={{ sp: { nav: "tab" } }}>{tabLabel}</Link><Icon name="chevron-right" size={14} /></li>
        {hood ? <li><Link to={`/search?hood=${slug(hood)}`}>{hood}</Link><Icon name="chevron-right" size={14} /></li> : null}
        <li aria-current="page">{name}</li>
      </ol>
    </nav>
  ) : null;

  return (
    <div className="ra rd-root">
      {crumbs}
      {heroBox}
      <div className="ra-layout">
        <div className="ra-col">
          {card}
          {tabs}
          {overview}
          {inspections}
          {violations}
          {compare}
          {reviews}
          <Credit />
        </div>
        {aside}
      </div>
      {mobile ? (
        <div className={cx("ra-bar", barOn && "is-on")} aria-hidden={!barOn} inert={!barOn}>
          <HeroBack plain />
          <p className="ra-bar__name">{name}</p>
          <FollowButton place={p} follow={follow} icon />
        </div>
      ) : null}
      {follow.prompt}
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

/** Follow: off = the accent call to action, on = ink "Following" (aria-pressed); signed out it opens the sign-in prompt */
function FollowButton({ place, follow, size = "md", full, icon }: { place: EstablishmentDetail; follow: FollowActions; size?: "md" | "lg"; full?: boolean; icon?: boolean }) {
  const name = placeName(place);
  const on = follow.isFollowing(place.licenseNo);
  const click = () => follow.set(place, !on);
  if (icon)
    return follow.signedIn ? (
      <IconButton icon={on ? "check" : "follow"} label={`Follow ${name}`} variant="outline" pressed={on} className="rd-follow-ib" onClick={click} />
    ) : (
      <IconButton icon="follow" label={`Follow ${name}`} variant="outline" className="rd-follow-ib" aria-haspopup="dialog" onClick={click} />
    );
  return follow.signedIn ? (
    <Button variant={on ? "secondary" : "primary"} size={size} full={full} icon={on ? "check" : "follow"} pressed={on} srLabel={name} className="rd-follow" onClick={click}>
      {on ? "Following" : "Follow"}
    </Button>
  ) : (
    <Button variant="primary" size={size} full={full} icon="follow" srLabel={name} className="rd-follow" aria-haspopup="dialog" onClick={click}>Follow</Button>
  );
}

/** the phone's Back over the photo (surface) or in the compact bar (plain): pops the stack, else the tab's root */
function HeroBack({ plain }: { plain?: boolean }) {
  const nav = useNav();
  return <IconButton icon="chevron-left" label="Back" variant={plain ? "plain" : "surface"} onClick={() => nav.back()} />;
}

/** other licensed kitchens within a 10-minute walk, nearest first (no ranking) */
function Nearby({ place, follow }: { place: EstablishmentDetail; follow: FollowActions }) {
  const q = useNearby(place.latitude != null && place.longitude != null ? { lat: place.latitude, lng: place.longitude, radius: 800, limit: 11 } : null);
  const name = placeName(place);
  const items = useMemo(() => (q.data?.items ?? []).filter((x) => x.licenseNo !== place.licenseNo).slice(0, 10), [q.data, place.licenseNo]);
  if (place.latitude == null || place.longitude == null) return null;
  if (q.isPending) return <div className="rx-nearby-sk" aria-hidden="true"><Skeleton w={220} h={22} r={6} /><Skeleton h={180} r={16} /></div>;
  if (q.isError) return <ErrorState compact level={3} title="Nearby kitchens didn't load" onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  return (
    <Carousel
      className="rx-nearby"
      level={3}
      title="Nearby kitchens"
      sub={`Within a 10-minute walk of ${name} · nearest first`}
      items={items.map((n: NearbyEstablishment) => (
        <PlaceCard key={n.licenseNo} place={n} level={4} photo={cardPhoto(n)} cuisine={n.cuisine}
          following={follow.isFollowing(n.licenseNo)} onFollowChange={(v) => follow.set(n, v)} />
      ))}
      empty={<EmptyState compact level={4} icon="pin" title="No other kitchens close by" body="No other licensed kitchens are within a 10-minute walk." />}
    />
  );
}

function NotFound({ licenseNo }: { licenseNo: string }) {
  const asOf = useAsOf();
  return (
    <div className="ra rd-root rx-state">
      <MobileHeader back />
      <h1 className="sr-only">Restaurant not found</h1>
      <EmptyState
        icon="search"
        level={2}
        title="We couldn't find that restaurant"
        body={<>There's no licensed food establishment with license number <b className="rx-mono">{licenseNo || "(none)"}</b> in the City's data{asOf.label ? ` as of ${asOf.label}` : ""}. It may have closed, or the link may be mistyped.</>}
        actions={<>
          <Button variant="primary" icon="search" to="/search" state={{ sp: { nav: "tab" } }}>Search restaurants</Button>
          <Button variant="secondary" icon="home" to="/" state={{ sp: { nav: "tab" } }}>Go to Home</Button>
        </>}
      />
      <Credit />
    </div>
  );
}

/* ------------------------------------------------------------------ skeleton (the zoom seed shows at once) */

function RestaurantSkeleton({ name, src, srcSet }: { name: string | null; src?: string; srcSet?: string }) {
  const desktop = useIsDesktop();
  const m = !desktop;
  const ref = useRef<HTMLDivElement>(null);
  useShimmerSync(ref);
  const b = (w: number | string, h: number, r = 8) => <Skeleton w={w} h={h} r={r} />;
  return (
    <div ref={ref} className={cx("uk-sk-page", m ? "is-mobile" : "is-desktop")} aria-hidden="true">
      <div className="uk-main">
        <div className="ra rd-root rx-sk">
          {desktop ? <div className="rx-sk__crumbs">{b(240, 16, 6)}</div> : null}
          <div className={cx("ra-hero", !src && "uk-skel")}>{src ? <img src={src} srcSet={srcSet} alt="" /> : null}</div>
          <div className="ra-layout">
            <div className="ra-col">
              <div className="ra-card">
                <span className="ra-logo"><Icon name="utensils" size={m ? 30 : 34} /></span>
                <div className="ra-id">
                  {name ? <p className="ra-name rx-sk__name">{name}</p> : b(m ? "70%" : 320, m ? 30 : 40, 8)}
                  {b(m ? "64%" : 260, 18, 6)}
                  {b(m ? "86%" : 340, 16, 6)}
                  <div className="ra-facts">{b(m ? 150 : 110, 30, 999)}{b(m ? 120 : 120, 30, 999)}</div>
                  {m ? <div className="ra-mfollow">{b("100%", 48, 999)}{b(140, 16, 6)}</div> : null}
                </div>
              </div>
              <div className="rx-sk__tabs">{b(84, 18, 6)}{b(96, 18, 6)}{b(84, 18, 6)}{b(80, 18, 6)}</div>
              <div className="ra-sec">
                {b(140, 26, 6)}
                <div className="rx-sk__gap" />
                {b("100%", 220, 16)}
              </div>
            </div>
            {desktop ? (
              <div className="ra-aside">
                <div className="rd-card ra-panel rx-sk__panel">{b(170, 22, 6)}{b(190, 28, 999)}{b("90%", 14, 6)}{b("100%", 64, 12)}{b("100%", 1, 0)}{b(130, 22, 6)}{b(160, 46, 8)}{b("100%", 10, 5)}</div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
