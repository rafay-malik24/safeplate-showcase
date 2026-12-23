/**
 * Search `/search` (design-lab/ui/search.js): a search field with suggestions (components/SearchCombobox: recent
 * searches kept on this device only; as you type, places with their dated result, cuisines and neighborhoods from
 * GET /establishments/suggest), filter pills (Result, Risk,
 * Neighborhood, Cuisine, Inspected, Violations) + Sort — desktop pills open popovers and "All filters" a side panel; on the phone
 * every pill opens a bottom sheet — a live result count (announced politely), results as cards (desktop grid) or
 * rows (phone) loaded a page at a time (useSearch, "Show more kitchens"), and empty / error states.
 *
 * The query and filters live in the URL (see ./params.ts for every parameter: q, result, hood, cuisine, inspected,
 * risk, viol, noviol, sort, preset, focus; the API-style names Home writes are accepted and rewritten), written with
 * setSearchParams(…, { replace: true }) so the page updates in place, Back leaves Search, and Home's "See all" links
 * (/search?…) open pre-filtered. `preset` shows a Home row's list ("Recently inspected", "Most improved") as a
 * removable pill and the heading; a Violations filter ("Cited: Pests", "Not cited: Temperature") shows as removable chips. When no place matched every word of q, one calm line says the results are similar names
 * (the API's `similar`). The field takes focus on arrival only from a search entry (?focus=1 or router
 * state { focusSearch: true }).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { EstablishmentSummary } from "@safeplate/shared";
import { Credit, PushedBack, Screen, useAnnounce, useArea, useIsDesktop, useLayer, useReduceMotion, useUnreadAlerts } from "../../app";
import { placeDistanceM, useMostImproved, useNeighborhoods, useSearch, useViolationCategories } from "../../data";
import {
  Button, Chip, ErrorState, FilterPill, Icon, IconButton, PlaceCard, PlaceRow, Sheet, SkeletonCard, cx, formatDate, formatDistance, plural, useAsOf,
} from "../../ui";
import { slug } from "../restaurant/facts";
import { useFollowActions } from "../restaurant/follow";
import { cardPhoto } from "../restaurant/photo";
import { FacetUI, SortFacet, groupLabel, orderHoods, pillText, violChips, type FacetCtx } from "./Facets";
import { improvedSearch } from "./improved";
import { activeFacets, ALIASES, clearAll, clearFacet, FACETS, parseFilters, PRESET_META, SORTS, toQuery, writeFilters, type FacetId, type Filters } from "./params";
import { Popover } from "./Popover";
import { useRecents } from "../../components/recents";
import { recentOf, SearchCombobox, type Choice, type SearchComboboxHandle } from "../../components/SearchCombobox";
import "./search.css";

type Panel = FacetId | "sort" | "all";

export default function SearchScreen() {
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const mobile = !desktop;
  const area = useArea();
  const announce = useAnnounce();
  const layer = useLayer();
  const reduce = useReduceMotion();
  const follow = useFollowActions();
  const recents = useRecents();
  const unread = useUnreadAlerts();

  const f = useMemo(() => parseFilters(sp), [sp]);
  const asOf = useAsOf();
  const catsQ = useViolationCategories();
  const cats = useMemo(() => catsQ.data?.items ?? [], [catsQ.data]);
  const hoodsQ = useNeighborhoods();
  const hoods = useMemo(() => hoodsQ.data?.items ?? [], [hoodsQ.data]);
  const hoodIds = useMemo(() => f.hoods.map((tk) => hoods.find((n) => String(n.id) === tk || slug(n.name) === tk)?.id).filter((x): x is number => x != null), [f.hoods, hoods]);
  const PAGE = desktop ? 12 : 10;
  const query = useMemo(() => toQuery(f, hoodIds, area.origin, PAGE), [f, hoodIds, area.origin, PAGE]);
  const waitHoods = f.hoods.length > 0 && !hoodsQ.data && !hoodsQ.isError;
  const improved = f.preset === "improved";
  const sq = useSearch(query, { enabled: !waitHoods && !improved });
  // preset=improved: /insights/recovery?kind=improved (the search route can't filter by it), filtered here
  const rq = useMostImproved({ limit: 100, enabled: improved });
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { setShown(PAGE); }, [sp, PAGE]);
  const local = useMemo(() => (improved && rq.data ? improvedSearch(rq.data, f, hoods, area.origin, asOf.ref) : null), [improved, rq.data, f, hoods, area.origin, asOf.ref]);
  const q = improved ? {
    data: local ? { items: local.items.slice(0, shown), total: local.total, facets: local.facets } : undefined,
    isPending: rq.isPending, isError: rq.isError, isPlaceholderData: false, isFetching: rq.isFetching, isFetchingNextPage: false,
    isFetchNextPageError: false, hasNextPage: !!local && shown < local.total,
    fetchNextPage: async () => { setShown((n) => n + PAGE); }, refetch: () => rq.refetch(),
  } : sq;
  const data = q.data;
  const busy = q.isPlaceholderData || (q.isFetching && !q.isFetchingNextPage && !data);
  const total = data && !q.isPlaceholderData ? data.total : null;
  // no place matched every word of q: the results are close spellings or places matching some of the words
  const similar = !improved && !!f.q && !!sq.data?.similar && total != null && total > 0;

  /* ---- URL updates (in place) ---- */
  const set = useCallback((next: Filters) => {
    setSp(writeFilters(next), { replace: true });
  }, [setSp]);
  const setKeepFocus = useCallback((next: Filters) => { toResults(); set(next); }, [set]); // eslint-disable-line react-hooks/exhaustive-deps

  // a search entry: ?focus=1 (removed once used) or router state { focusSearch: true }
  const field = useRef<SearchComboboxHandle>(null);
  const [autoFocus] = useState(() => sp.get("focus") === "1" || !!(location.state as { focusSearch?: boolean } | null)?.focusSearch);
  // one URL for one search: drop ?focus, rewrite the API-style names (results, cuisines, neighborhoods, withinDays,
  // riskMin / riskMax) to ours, and neighborhood ids to their slugs once the list is here
  useEffect(() => {
    const ids = f.hoods.some((tk) => /^\d+$/.test(tk));
    if (ids && !hoodsQ.data) return;
    if (sp.get("focus") == null && !ALIASES.some((k) => sp.has(k)) && !ids) return;
    const hoodSlugs = f.hoods.map((tk) => { const n = hoods.find((x) => String(x.id) === tk); return n ? slug(n.name) : tk; });
    setSp(writeFilters({ ...f, hoods: [...new Set(hoodSlugs)] }), { replace: true });
  }, [sp, hoodsQ.data]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- the count, announced politely once results settle ---- */
  const firstAnnounce = useRef(true);
  const sortOf = SORTS.find((s) => s.id === f.sort)!;
  // under preset=improved the Violations filter doesn't apply (that list comes from /insights/recovery)
  const on = activeFacets(f).filter((id) => !(f.preset === "improved" && id === "viol"));
  useEffect(() => {
    if (total == null) return;
    if (firstAnnounce.current) { firstAnnounce.current = false; return; }
    const t = window.setTimeout(() => {
      announce(similar
        ? `No exact match for “${f.q}”. Showing ${plural(total, "similar kitchen")}${on.length ? ` with ${plural(on.length, "filter")}` : ""}, ${sortOf.short}.`
        : total
        ? `${plural(total, "kitchen")} ${total === 1 ? "matches" : "match"}${f.q ? ` “${f.q}”` : ""}${on.length ? ` with ${plural(on.length, "filter")}` : ""}, ${sortOf.short}.`
        : `No kitchens match${f.q ? ` “${f.q}”` : " these filters"}. Clear filters to see more.`);
    }, 500);
    return () => window.clearTimeout(t);
  }, [total, sp.toString()]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- keep the results in view when a change happens far down the list ---- */
  const countEl = useRef<HTMLHeadingElement>(null);
  function toResults() {
    const sc = layer.scroller.current, c = countEl.current;
    if (!sc || !c) return;
    const top = c.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - (mobile ? 132 : 90);
    if (sc.scrollTop > top + 4) sc.scrollTop = Math.max(0, top);
  }

  // focus never hides under the sticky bars (WCAG 2.4.11)
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sc = layer.scroller.current, b = bar.current;
    if (!sc || !b) return;
    const pad = () => sc.style.setProperty("--sp-scroll-pad-top", `${b.offsetHeight + 16}px`);
    pad();
    const ro = new ResizeObserver(pad);
    ro.observe(b);
    return () => { ro.disconnect(); sc.style.removeProperty("--sp-scroll-pad-top"); };
  }, [layer.scroller, desktop]);

  /* ---- field choices ---- */
  const [sugOpen, setSugOpen] = useState(false);
  // the list is showing (the phone hides the filters and results meanwhile)
  const [sugShown, setSugShown] = useState(false);
  const [sugHost, setSugHost] = useState<HTMLDivElement | null>(null);
  const choose = (c: Choice) => {
    const r = recentOf(c);
    if (!r) { set({ ...f, q: "" }); return; } // an empty search: every kitchen (filters kept)
    recents.add(r.kind === "cuisine" ? { ...r, label: groupLabel(r.value) } : r);
    if (r.kind === "q") set({ ...f, q: c.kind === "query" ? c.value : r.label });
    else if (r.kind === "place") navigate(`/r/${encodeURIComponent(r.value)}`);
    else if (r.kind === "hood") set({ ...clearAll(f), q: "", hoods: [r.value] });
    else set({ ...clearAll(f), q: "", cuisines: [r.value] });
  };

  /* ---- panels: desktop popovers + "All filters" sheet; phone sheets ---- */
  const [panel, setPanel] = useState<Panel | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const pillEl = (id: Panel) => root.current?.querySelector<HTMLButtonElement>(`[data-panel="${id}"]`) ?? null;
  const ctx: FacetCtx = { f, facets: data?.facets, hoods, cats, catsRetry: catsQ.isError ? () => void catsQ.refetch() : null, set: setKeepFocus };
  // the Violations filter needs the search route; the "Most improved" list comes from /insights/recovery
  const facetIds = FACETS.map((x) => x.id).filter((id) => !(improved && id === "viol"));
  const showLabel = total == null ? "Show results" : total ? `Show ${plural(total, "kitchen")}` : "No matches";
  // sheets give focus back to their pill themselves; a popover does it here
  const closePanel = () => { const p = panel; setPanel(null); if (p && desktop && p !== "all") pillEl(p)?.focus({ preventScroll: true }); };
  const togglePop = (id: Panel) => setPanel((cur) => (cur === id ? null : id));

  const pill = (id: Panel, label: ReactNode, extra: { icon?: "sliders"; set?: boolean; ariaLabel?: string }) => {
    const popup = mobile || id === "all";
    return (
      <FilterPill
        key={id}
        data-panel={id}
        menu={id !== "all"}
        expanded={panel === id}
        set={extra.set}
        icon={extra.icon}
        aria-label={extra.ariaLabel}
        aria-haspopup={popup ? "dialog" : "true"}
        aria-expanded={panel === id}
        aria-controls={!popup ? `sr-pop-${id}` : undefined}
        className="sr-pill"
        onClick={() => (popup ? setPanel(id) : togglePop(id))}
        onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => { if (e.key === "Escape" && !popup && panel === id) { e.preventDefault(); setPanel(null); } }}
      >
        {label}
      </FilterPill>
    );
  };
  const nOn = on.length;
  // the count is part of the visible name (WCAG 2.5.3): "All filters 2" reads "All filters, 2 on"
  const allPill = pill("all", <>{mobile ? "Filters" : "All filters"}{nOn ? <><span className="sr-only">, </span><span className="uk-pill__n">{nOn}</span><span className="sr-only"> on</span></> : null}</>, { icon: "sliders", set: nOn > 0 });
  const facetPills = FACETS.filter((x) => facetIds.includes(x.id)).map((x) => {
    const onX = on.includes(x.id), t = pillText(f, x.id, hoods);
    return pill(x.id, t, { set: onX, ariaLabel: `${x.pill} filter${onX ? `: ${t}` : ""}` });
  });
  const violChipEls = improved ? [] : violChips(f, cats).map((c) => (
    <button key={c.key} type="button" className="uk-chip sr-preset sr-violchip"
      onClick={() => { setKeepFocus({ ...f, [c.key]: null }); window.requestAnimationFrame(() => pillEl("viol")?.focus({ preventScroll: true })); }}>
      <span>{c.text}</span><span className="sr-only">{c.sr}</span><Icon name="close" size={18} />
    </button>
  ));
  const sortPill = pill("sort", mobile ? sortOf.label : `Sort: ${sortOf.label}`, { ariaLabel: `Sort: ${sortOf.label}` });
  const clearBtn = nOn ? <button type="button" className="sr-clear" onClick={() => { setKeepFocus(clearAll(f)); pillEl("all")?.focus({ preventScroll: true }); }}>Clear all</button> : null;

  const near = area.neighborhood ?? "you";
  const panelBody = (id: Panel, single: boolean): ReactNode =>
    id === "sort" ? <SortFacet f={f} set={setKeepFocus} near={near} onPick={closePanel} />
    : id === "all" ? <div className="sr-all">{facetIds.map((x) => <FacetUI key={x} id={x} ctx={ctx} single={false} total={total} />)}</div>
    : <FacetUI id={id} ctx={ctx} single={single} total={total} />;
  const panelTitle = (id: Panel) => (id === "sort" ? "Sort by" : id === "all" ? (mobile ? "Filters" : "All filters") : FACETS.find((x) => x.id === id)!.title);
  const panelFoot = (id: Panel, size: "sm" | "lg") => id === "sort" ? null : (
    <>
      <Button variant="tertiary" size={size === "sm" ? "sm" : "md"} onClick={() => setKeepFocus(id === "all" ? clearAll(f) : clearFacet(f, id))}>{id === "all" ? "Clear all" : "Clear"}</Button>
      <Button variant="primary" size={size} onClick={closePanel}>{showLabel}</Button>
    </>
  );
  const sheetOpen = panel != null && (mobile || panel === "all");

  /* ---- results ---- */
  const items = data?.items ?? [];
  // results fade in only after an in-page reload (the first paint has the Screen's own reveal)
  const reloaded = useRef(false);
  if (busy) reloaded.current = true;
  const list = useRef<HTMLUListElement>(null);
  const more = async () => {
    const before = items.length;
    await q.fetchNextPage();
    window.requestAnimationFrame(() => list.current?.children[before]?.querySelector<HTMLAnchorElement>(".uk-card__link")?.focus());
  };
  const distOf = (p: EstablishmentSummary) => { const d = placeDistanceM(p, area.origin); return d == null ? null : formatDistance(d); };
  const card = (p: EstablishmentSummary) => {
    const why = local?.why.get(p.licenseNo);
    const props = {
      place: p, level: 3 as const, photo: cardPhoto(p), cuisine: p.cuisine, distance: distOf(p),
      following: follow.isFollowing(p.licenseNo), onFollowChange: (v: boolean) => follow.set(p, v),
      extra: why?.nextPassDate ? <><Icon name="history" size={16} /><span>Passed again {formatDate(why.nextPassDate)}{why.daysToRecover != null ? `, ${why.daysToRecover} days after a fail` : ""}</span></> : undefined,
    };
    return <li key={p.licenseNo} className="sr-item">{mobile ? <PlaceRow {...props} /> : <PlaceCard {...props} />}</li>;
  };

  const preset = f.preset ? PRESET_META[f.preset] : null;
  const title = desktop && f.q ? `Results for “${f.q}”` : preset ? preset.title : "Search";
  const presetChip = preset ? (
    <button type="button" className="uk-chip sr-preset" aria-pressed="true" aria-label={`Showing ${preset.title}. Remove to search every kitchen`}
      onClick={() => { set({ ...f, preset: null }); window.requestAnimationFrame(() => pillEl("all")?.focus({ preventScroll: true })); }}>
      <span>{preset.title}</span><Icon name="close" size={18} />
    </button>
  ) : null;
  const tryHoods = orderHoods(hoods).filter((n) => !f.hoods.includes(slug(n.name))).slice(0, 2);
  const tryChip = (label: string, next: Filters) => <Chip key={label} onClick={() => set(next)}>{label}</Chip>;
  const empty = (
    <div className="sr-empty">
      <span className="sr-empty__ic" aria-hidden="true"><Icon name="search" size={26} /></span>
      <h3 className="sr-empty__t">{f.q ? `No kitchens match “${f.q}”` : "No kitchens match these filters"}</h3>
      <p className="sr-empty__b">
        {on.length ? `Filters on: ${[...on.filter((id) => id !== "viol").map((id) => pillText(f, id, hoods)), ...violChips(f, cats).map((c) => c.text)].join(", ")}. ` : ""}
        {f.q ? "Check the spelling, or try a neighborhood or a cuisine." : "Widen the risk range or the time window, or clear a filter."}
      </p>
      <div className="sr-empty__acts">
        {on.length ? <Button variant="primary" onClick={() => { set(clearAll(f)); pillEl("all")?.focus({ preventScroll: true }); }}>Clear filters</Button> : null}
        {f.q ? <Button variant="secondary" onClick={() => { set({ ...f, q: "" }); field.current?.focus(); }}>Clear search</Button> : null}
      </div>
      <div className="sr-empty__try">
        <span>Try</span>
        {tryHoods.map((n) => tryChip(n.name, { ...clearAll(f), q: "", hoods: [slug(n.name)] }))}
        {tryChip("Pizza", { ...clearAll(f), q: "", cuisines: ["pizza"] })}
      </div>
    </div>
  );

  const skel = (
    <ul className={mobile ? "sr-rows" : "sr-grid"} aria-hidden="true">
      {Array.from({ length: mobile ? 6 : 8 }, (_, i) => <li key={i}><SkeletonCard layout={mobile ? "row" : "tile"} /></li>)}
    </ul>
  );

  const results = (
    <div className="sr-results" aria-busy={busy || undefined}>
      <h2 className="sr-count" ref={countEl}>
        <span>{busy || total == null ? "Searching…" : plural(total, "kitchen")}</span>
        <span className="sr-count__s">{busy || total == null ? "" : `· ${f.q ? `for “${f.q}” · ` : ""}${sortOf.short}`}</span>
      </h2>
      {similar && !busy ? (
        <p className="sr-similar"><Icon name="info" size={18} /><span>No exact match for “{f.q}”. Showing similar names.</span></p>
      ) : null}
      {q.isError && !data ? (
        <ErrorState level={3} title="Results didn't load" body="We couldn't reach the City data just now. Check your connection and try again." onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : busy ? (
        <>{skel}<p className="sr-only">Loading kitchens</p></>
      ) : items.length ? (
        <>
          <ul ref={list} className={cx(mobile ? "sr-rows" : "sr-grid", reloaded.current && !reduce && "sr-in")} role="list">{items.map(card)}</ul>
          {q.isFetchNextPageError ? (
            <ErrorState compact level={3} title="More results didn't load" body="Check your connection and try again." onRetry={() => void q.fetchNextPage()} retrying={q.isFetchingNextPage} />
          ) : q.hasNextPage ? (
            <div className="sr-more">
              <p className="sr-more__t">Showing {items.length} of {total ?? data!.total}</p>
              <Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => void more()}>Show more kitchens</Button>
            </div>
          ) : items.length > PAGE ? <p className="sr-more sr-more__t">All {plural(items.length, "kitchen")} shown</p> : null}
        </>
      ) : data ? empty : null}
    </div>
  );

  const fieldEl = (
    <SearchCombobox
      ref={field}
      className="sr-field"
      region="Search results"
      placeholder={mobile ? "Name, cuisine or neighborhood" : "Search restaurants, cuisines, neighborhoods"}
      value={f.q}
      mobile={mobile}
      open={sugOpen}
      setOpen={setSugOpen}
      onShownChange={setSugShown}
      onChoose={choose}
      recents={recents.list}
      onClearRecents={recents.clear}
      origin={area.origin}
      host={sugHost}
      autoFocus={autoFocus}
    />
  );

  return (
    <Screen title="Search" skeleton="list" loading={(q.isPending && !q.isError && !waitHoods) || (waitHoods && hoodsQ.isPending)} credit={false}>
      <div className="sr" ref={root}>
        {mobile ? (
          <>
            <div className="sr-mhead">
              <PushedBack />
              <h1 className="sr-title">{title}</h1>
              <IconButton icon="bell" label="Alerts" to="/following" badge={unread} badgeLabel={unread === 1 ? "new alert" : "new alerts"} />
            </div>
            <div ref={bar} className={cx("sr-mbar", sugShown && "is-open")}>
              {fieldEl}
              <div role="group" aria-label="Filters and sort" className="uk-hscroll uk-chiprow sr-mpills" hidden={sugShown}>
                {presetChip}{allPill}{sortPill}{violChipEls}{facetPills}
              </div>
            </div>
            <div ref={setSugHost} className="sr-sughost" />
            <div className="sr-body" hidden={sugShown}>
              {results}
              <Credit />
            </div>
          </>
        ) : (
          <>
            <div className="sr-head">
              <div className="sr-head__t">
                <h1 className="sr-title">{title}</h1>
                <p className="sr-sub">{preset ? preset.sub : "Find a kitchen by name, cuisine or neighborhood"}{asOf.label ? `. City results as of ${asOf.label}.` : "."}</p>
              </div>
              {fieldEl}
            </div>
            <div ref={bar} className="sr-bar" role="group" aria-label="Filters and sort">
              {presetChip}
              {allPill}
              <span className="sr-bar__sep" aria-hidden="true" />
              {facetPills}
              {violChipEls}
              {clearBtn}
              <div className="sr-bar__end">{sortPill}</div>
              {([...facetIds, "sort"] as Panel[]).map((id) => (
                <Popover key={id} id={`sr-pop-${id}`} open={panel === id} anchor={() => pillEl(id)} host={bar}
                  title={panelTitle(id)} width={id === "cuisine" ? 560 : id === "viol" ? 420 : id === "sort" ? 340 : 360}
                  onClose={(back) => { setPanel(null); if (back) pillEl(id)?.focus({ preventScroll: true }); }}
                  footer={panelFoot(id, "sm")}>
                  {panel === id ? panelBody(id, true) : null}
                </Popover>
              ))}
            </div>
            {results}
            <Credit />
          </>
        )}
      </div>
      <Sheet open={sheetOpen} onClose={() => setPanel(null)} title={panel ? panelTitle(panel) : ""} footer={panel && panel !== "sort" ? panelFoot(panel, mobile ? "lg" : "sm") : undefined} expandable={mobile && panel === "all"}>
        {panel && sheetOpen ? panelBody(panel, panel !== "all") : null}
      </Sheet>
      {follow.prompt}
    </Screen>
  );
}
