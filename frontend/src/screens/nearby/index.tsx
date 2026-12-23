/**
 * Nearby = Rafay's pick F1a "Nearby map + photo list" (src/fx/features/F1a, copied here and re-skinned from D1 to
 * the A1 --ui-* tokens) in the app shell of design-lab/ui/nearby.js: the kitchens within ¼ · ½ · 1 mi of the
 * location chip's point (point.ts over useArea(): used for this request only), latest-result filters, nearest first.
 *
 * F1a's signature, unchanged: hovering (or focusing) a photo card zooms its photo 1 → 1.1 while the name lifts
 * 23.4 px to uncover the last visit's violations, on Grab&Go's authored 1000 ms cubic-bezier(0.075, 0.82, 0.165,
 * 1); the card's pin rises on the same curve. Selecting a card or pin glides the map to it (0.6 s, same curve).
 * Desktop: the photo list beside a sticky map; the selection lands an info card above its pin. Phone: the map with
 * the list as a bottom sheet over it (scroll the sheet up over the map); a card or pin opens F1a's dimmed store
 * sheet. "Open full record" zooms into the Restaurant page. The list is the map's text equivalent: every pin has a
 * card; pins are pointer shortcuts (aria-hidden). Leaflet + OSM tiles, attribution visible, no caching/prefetch.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Credit, HERE, MobileHeader, Screen, useAnnounce, useArea, useIsDesktop, useLayer, usePreferences, useReduceMotion, useZoomNavigate } from "../../app";
import { useNearby } from "../../data";
import { useAreaPoint } from "./point";
import { Button, ChipMulti, EmptyState, Icon, PlacePhoto, ResultMark } from "../../ui";
import { gsap, LIFT_PX, useGSAP } from "./ease";
import { NearbyMap } from "./NearbyMap";
import { catOf, fmt, hasPoint, nameOf, photoOf, type Place } from "./places";
import { StoreSheet } from "./StoreSheet";
import "./nearby.css";

const RADII = [
  { v: 0.25, m: 402, label: "¼ mi", sr: "Quarter mile", word: "¼ mile" },
  { v: 0.5, m: 805, label: "½ mi", sr: "Half a mile", word: "½ mile" },
  { v: 1, m: 1609, label: "1 mi", sr: "One mile", word: "1 mile" },
] as const;
type Radius = (typeof RADII)[number]["v"];
const RESULTS = [
  { id: "pass", label: "Pass", icon: "pass" },
  { id: "fail", label: "Fail", icon: "fail" },
  { id: "closed", label: "Closed", icon: "store" },
] as const;
type ResultId = (typeof RESULTS)[number]["id"];

/** F1a's photo card: a button that selects the place (map glide + info card / store sheet) */
function Card({ p, selected, phone, nearest, onPick, onHot, refCb }: {
  p: Place; selected: boolean; phone: boolean; nearest: boolean;
  onPick: (id: string) => void; onHot: (id: string | null) => void; refCb: (el: HTMLButtonElement | null) => void;
}) {
  const ph = photoOf(p);
  const v = fmt.violations(p);
  return (
    <li className={nearest && !phone ? "nb-card nb-card--wide" : "nb-card"} data-zoom-origin={p.licenseNo}>
      <button
        ref={refCb}
        type="button"
        aria-pressed={selected}
        onClick={() => onPick(p.licenseNo)}
        onMouseEnter={() => onHot(p.licenseNo)}
        onMouseLeave={() => onHot(null)}
        onFocus={() => onHot(p.licenseNo)}
        onBlur={() => onHot(null)}
        className="nb-c"
      >
        <span className="nb-c__zoom" data-zoom-photo="">
          <PlacePhoto name={nameOf(p)} src={ph?.src} srcSet={ph?.srcSet} sizes={phone ? "92vw" : nearest ? "600px" : "300px"} neighborhood={p.neighborhood} />
        </span>
        <span aria-hidden="true" className="nb-c__fade" />
        <span className="nb-c__status"><ResultMark latest={p.latestResult} size="sm" /></span>
        <span className="nb-c__dist">
          {nearest ? <span className="nb-c__closest">Closest · </span> : null}
          {fmt.dist(p)}
        </span>
        <span className="nb-c__text">
          <span className="nb-c__lift">
            <span className="uk-display nb-c__name">{nameOf(p)}</span>
            <span className="nb-c__meta">Risk {fmt.risk(p)}</span>
          </span>
          <span className="nb-c__reveal">{[v, p.neighborhood].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
    </li>
  );
}

/** info card pinned above the selected pin (desktop); arrives like the hovered card it came from */
function InfoCard({ p, fromLabel, reducedMotion, onClose, onOpen }: { p: Place; fromLabel: string; reducedMotion: boolean; onClose: () => void; onOpen: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const ph = photoOf(p);
  useGSAP(
    () => {
      if (reducedMotion) {
        gsap.fromTo(root.current, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none" });
        return;
      }
      gsap
        .timeline()
        .fromTo(root.current, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: "none" }, 0)
        .fromTo(root.current, { y: LIFT_PX }, { y: 0, duration: 1, ease: "nb-circ" }, 0)
        .fromTo(".nb-info__photo", { scale: 1.1 }, { scale: 1, duration: 1, ease: "nb-circ" }, 0);
    },
    { scope: root, dependencies: [p.licenseNo], revertOnUpdate: true },
  );
  const v = fmt.violations(p);
  return (
    <div className="nb-info">
      <div ref={root} role="group" aria-labelledby={titleId} className="nb-info__card">
        <div className="nb-info__media">
          <div className="nb-info__photo">
            <PlacePhoto name={nameOf(p)} src={ph?.src} srcSet={ph?.srcSet} sizes="300px" neighborhood={p.neighborhood} eager />
          </div>
          <span aria-hidden="true" className="nb-info__fade" />
          <h2 id={titleId} className="uk-display nb-info__title">{nameOf(p)}</h2>
          <button type="button" onClick={onClose} aria-label={`Close ${nameOf(p)} details`} className="nb-info__close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="nb-info__body">
          <ResultMark latest={p.latestResult} />
          <dl className="nb-info__dl">
            <div><dt className="nb-label">Risk estimate</dt><dd>{fmt.risk(p)}</dd></div>
            <div><dt className="nb-label">Distance</dt><dd>{fmt.dist(p)} from {fromLabel}</dd></div>
          </dl>
          {v ? <p className="nb-info__v">{v}</p> : null}
          <button type="button" onClick={onOpen} className="nb-info__open">
            <span className="nb-open__arrow"><Icon name="arrow-right" size={18} /></span>
            Open full record
          </button>
        </div>
      </div>
      <span aria-hidden="true" className="nb-info__tip" />
    </div>
  );
}

export default function NearbyScreen() {
  const area = useArea();
  const ap = useAreaPoint();
  const origin = ap.point;
  const desktop = useIsDesktop();
  const phone = !desktop;
  const reducedMotion = useReduceMotion();
  const { resolvedTheme } = usePreferences();
  const layer = useLayer();
  const announce = useAnnounce();
  const zoomTo = useZoomNavigate();

  const [radius, setRadius] = useState<Radius>(0.5);
  const [results, setResults] = useState<ResultId[]>([]);
  const r = RADII.find((x) => x.v === radius)!;
  const q = useNearby(origin ? { lat: origin.lat, lng: origin.lng, radius: r.m, limit: 50 } : null);
  const places = useMemo(() => {
    const all = (q.data?.items ?? []).filter(hasPoint);
    return results.length ? all.filter((p) => p.latestResult && (results as string[]).includes(p.latestResult.category)) : all;
  }, [q.data, results]);
  const byId = useMemo(() => new Map(places.map((p) => [p.licenseNo, p])), [places]);

  const [selected, setSelected] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const returnFocus = useRef<HTMLElement | null>(null);
  const said = useRef(false);
  const sel = selected ? byId.get(selected) : undefined;
  const sheetPlace = sheetId ? byId.get(sheetId) : undefined;

  const located = ap.located;
  const where = ap.label;
  const fromLabel = located ? "you" : ap.centre ? `the centre of ${ap.label}` : HERE.area;

  useEffect(() => {
    setSelected(null);
    setSheetId(null);
  }, [places]);

  // the count is announced when a radius / filter change has landed
  useEffect(() => {
    if (!said.current || q.isPlaceholderData || !q.data) return;
    said.current = false;
    announce(`${places.length} ${places.length === 1 ? "kitchen" : "kitchens"} within ${r.word}`);
  }, [q.isPlaceholderData, q.data, places.length, r.word, announce]);

  const say = useCallback((p: Place) => announce(`${nameOf(p)}: ${fmt.status(p)}${fmt.date(p) ? `, inspected ${fmt.date(p)}` : ""}, risk ${fmt.risk(p)}, ${fmt.dist(p)} away.`), [announce]);

  const pick = useCallback(
    (id: string, from: "list" | "map") => {
      const p = byId.get(id);
      if (!p) return;
      setSelected(id);
      if (phone) {
        returnFocus.current = (from === "list" ? cards.current.get(id) : null) ?? (document.activeElement as HTMLElement | null);
        setSheetId(id);
        return;
      }
      say(p);
      if (from === "map") cards.current.get(id)?.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
    },
    [byId, phone, reducedMotion, say],
  );

  const closeInfo = useCallback(() => {
    const id = selected;
    setSelected(null);
    if (id && document.activeElement?.closest(".nb-map")) cards.current.get(id)?.focus({ preventScroll: false });
  }, [selected]);

  // Escape closes the desktop info card (only on the visible page)
  useEffect(() => {
    if (phone || !selected || !layer.active) return;
    const on = (e: globalThis.KeyboardEvent) => e.key === "Escape" && closeInfo();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [phone, selected, closeInfo, layer.active]);

  const openRecord = (p: Place, from: Element | null) => zoomTo(`/r/${encodeURIComponent(p.licenseNo)}`, from, { name: nameOf(p), id: p.licenseNo });
  const mapLabel = `Map of ${places.length} ${places.length === 1 ? "kitchen" : "kitchens"} near ${where}. Pins are pointer shortcuts; the list has the same places.`;

  // phone: the sheet slides over the sticky map; a "Map" pill brings the map back once the list covers it
  const scroller = layer.scroller;
  const sheetEl = useRef<HTMLDivElement>(null);
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const sc = scroller.current;
    if (!phone || !sc) return;
    // covered = the sheet's top edge is in the top 35 % of the screen or above it (the map is mostly hidden)
    let raf = 0;
    const check = () => {
      raf = 0;
      const s = sheetEl.current;
      if (!s) return;
      const top = s.getBoundingClientRect().top - sc.getBoundingClientRect().top;
      setCovered(top < sc.clientHeight * 0.35);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(check); };
    sc.addEventListener("scroll", on, { passive: true });
    check();
    return () => { sc.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [phone, scroller, q.isPending]);
  const toMap = () => scroller.current?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });

  const head = (
    <div className="nb-head">
      <div className="nb-titlerow">
        <h1 className="nb-title" id="nb-h">Nearby</h1>
        {phone ? radiusCtl() : null}
      </div>
      <p className="nb-where">
        <Icon name={located ? "locate" : "pin"} size={18} />
        <span>
          Within {r.word} of {ap.centre ? "the centre of " : null}<b>{ap.label}</b>
          {located ? ". Used for this search only, never stored." : ap.centre ? "." : `, ${HERE.near}.`}
        </span>
      </p>
      {area.geo.message ? <p className="nb-geo" role="status">{area.geo.message}</p> : null}
      {phone ? null : radiusCtl()}
      <ChipMulti label="Filter by latest result" options={RESULTS.map((x) => ({ id: x.id, label: x.label, icon: x.icon }))} value={results}
        onChange={(v) => {
          setResults(v);
          const n = (q.data?.items ?? []).filter((p) => hasPoint(p) && (!v.length || (p.latestResult && (v as string[]).includes(p.latestResult.category)))).length;
          announce(`${n} ${n === 1 ? "kitchen" : "kitchens"} within ${r.word}`);
        }} />
      <p className="nb-count">
        <span><b>{places.length}</b> {places.length === 1 ? "kitchen" : "kitchens"} within {r.word}</span>
        <span>Nearest first</span>
      </p>
    </div>
  );
  function radiusCtl() {
    return (
      <div className="nb-ctrl">
        <span className="nb-ctrl__k" aria-hidden="true">Within</span>
        <div className="nb-seg" role="group" aria-label="Distance">
          {RADII.map((x) => (
            <button key={x.v} type="button" aria-pressed={x.v === radius} onClick={() => { if (x.v !== radius) { said.current = true; setRadius(x.v); } }}>
              <span aria-hidden="true">{x.label}</span><span className="sr-only">{x.sr}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const list = (
    <section aria-labelledby="nb-list-h" className="nb-list">
      <h2 id="nb-list-h" className="sr-only">Kitchens within {r.word}, nearest first</h2>
      {places.length ? (
        <ul className="nb-cards">
          {places.map((p, i) => (
            <Card
              key={p.licenseNo}
              p={p}
              phone={phone}
              nearest={i === 0}
              selected={selected === p.licenseNo}
              onPick={(id) => pick(id, "list")}
              onHot={setHot}
              refCb={(el) => {
                if (el) cards.current.set(p.licenseNo, el);
                else cards.current.delete(p.licenseNo);
              }}
            />
          ))}
        </ul>
      ) : (
        <EmptyState icon="search" title="No kitchens here match" body="Try a wider distance or fewer filters." compact level={3}
          actions={results.length ? <Button variant="secondary" onClick={() => setResults([])}>Clear filters</Button> : null} />
      )}
      <Credit />
    </section>
  );

  const map = origin ? (
    <NearbyMap
      places={places}
      origin={origin}
      showOrigin={!ap.centre}
      radiusM={r.m}
      radiusLabel={r.label}
      selected={selected}
      hot={hot}
      onPick={(id) => pick(id, "map")}
      onHot={setHot}
      reducedMotion={reducedMotion}
      theme={resolvedTheme}
      label={mapLabel}
      anchorY={phone ? 0.3 : 0.74}
      className="nb-map--fill"
    >
      {!phone && sel ? <InfoCard key={sel.licenseNo} p={sel} fromLabel={fromLabel} reducedMotion={reducedMotion} onClose={closeInfo} onOpen={() => openRecord(sel, cards.current.get(sel.licenseNo) ?? null)} /> : null}
    </NearbyMap>
  ) : null;

  return (
    <Screen title="Nearby" skeleton="map" loading={!origin || q.isPending} bleed credit={false}>
      <div className={`nb ${phone ? "nb--phone" : "nb--desk"} ${reducedMotion ? "nb-rm" : ""}`}>
        {phone ? (
          <>
            <div className="nb-mhead"><MobileHeader /></div>
            <div className="nb-mmap" onFocusCapture={toMap}>{map}</div>
            <div ref={sheetEl} className="nb-sheet">
              <span className="nb-sheet__handle" aria-hidden="true" />
              {head}
              {list}
            </div>
            {covered && !sheetPlace ? (
              <button type="button" className="nb-mappill" onClick={toMap}><Icon name="map" size={18} />Map</button>
            ) : null}
            {sheetPlace ? (
              <StoreSheet
                key={sheetPlace.licenseNo}
                place={sheetPlace}
                fromLabel={fromLabel}
                reducedMotion={reducedMotion}
                onOpenRecord={(photo) => { const p = sheetPlace; openRecord(p, photo); returnFocus.current = null; setSheetId(null); }}
                onShowOnMap={() => { returnFocus.current = null; setSheetId(null); toMap(); }}
                onClosed={() => {
                  setSheetId(null);
                  const back = returnFocus.current;
                  returnFocus.current = null;
                  requestAnimationFrame(() => back?.isConnected && back.focus({ preventScroll: true }));
                }}
              />
            ) : null}
          </>
        ) : (
          <>
            <div className="nb-side">
              {head}
              {list}
            </div>
            <div className="nb-mapcol"><div className="nb-sticky">{map}</div></div>
          </>
        )}
      </div>
    </Screen>
  );
}
