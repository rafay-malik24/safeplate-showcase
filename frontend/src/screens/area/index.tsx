/**
 * /area: the location picker the chip opens (a full-screen push; Back returns). A port of design-lab/fx/28-name-pop.js:
 * "Your location" first, then every neighborhood from GET /neighborhoods, alphabetical, set as one block of large type
 * separated by short dashes. Pointing at (or focusing) a name pops two small tilted photos out of the dashes beside it
 * on the lab's measured spring (ζ ≈ 0.59, ω ≈ 16.7 rad/s, sampled into a GSAP CustomEase); the readout under the
 * names gives that neighborhood's number of places and its most recent inspection (a plain line, not animated).
 * Phones (and narrow stages): one name per line; a reading line holds at mid-screen and whichever name crosses it
 * slides aside for its two photos, while the readout stays docked at the bottom.
 *
 * Choosing a name sets the area (its API centre becomes the origin for distances and walk times) and returns to the
 * previous screen. "Your location" asks the device once (setArea("here"): never stored or logged), says "Finding your
 * location…" in a polite live region, and returns once located; on denied / outside / error it stays and says the calm
 * fallback. The current choice carries aria-current + an underline and a check (never colour alone). Reduced motion
 * (OS or the in-app switch): the same states, swapped instantly. Photos are decorative (aria-hidden, alt "").
 * GSAP animates the photos and (phones) the name's slide; nothing here uses Motion.
 */
import { useGSAP } from "@gsap/react";
import type { NeighborhoodListItem } from "@safeplate/shared";
import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { BackButton, Credit, HERE, MobileHeader, Screen, useArea, useIsDesktop, useLayer, useNav, useReduceMotion } from "../../app";
import { mediaSources, useNeighborhoods } from "../../data";
import { useMedia } from "../../lib/useMedia";
import { ErrorState, formatDate, Icon, ResultMark, useAsOf } from "../../ui";
import { photosFor } from "./photos";
import "./area.css";

gsap.registerPlugin(useGSAP, CustomEase);

/* the measured spring (REF-SA6 photo pop: 10 % overshoot at ~233 ms, settled by ~0.45 s) → a GSAP ease, as the lab */
const Z = 0.59, WN = 16.7, POP = 0.55;
const WD = WN * Math.sqrt(1 - Z * Z);
const spring = (t: number) => 1 - Math.exp(-Z * WN * t) * (Math.cos(WD * t) + ((Z * WN) / WD) * Math.sin(WD * t));
let curve = "M0,0";
for (let i = 1; i <= 60; i++) { const u = i / 60; curve += ` L${u.toFixed(4)},${(i === 60 ? 1 : spring(u * POP)).toFixed(4)}`; }
const E_POP = CustomEase.get("ar-pop") ?? CustomEase.create("ar-pop", curve);
const ROT = [-7, 6] as const;
/** below this stage width: one name per line + the reading line (the lab's 720) */
const NARROW = 720;
/** names longer than this may wrap on phones (South Boston Waterfront); the rest size the type */
const LONG = 16;
/** desktop: the readout's reserved height (its CSS min-height + slack). The fit never reads the live readout, whose
    height changes with the pointed name, so pointing can never resize the type. */
const READ_RESERVE = 84;

interface Opt {
  key: string;
  here: boolean;
  name: string;
  hood: NeighborhoodListItem | null;
  photos: readonly { src: string; srcSet?: string }[];
}
interface ItemEls { li: HTMLLIElement | null; btn: HTMLButtonElement | null; word: HTMLSpanElement | null; sep: HTMLSpanElement | null; ph: (HTMLSpanElement | null)[] }

const fmt = (n: number) => n.toLocaleString("en-US");

export default function AreaScreen() {
  const q = useNeighborhoods();
  return (
    <Screen title="Choose an area" skeleton="list" loading={q.isPending} credit={false}>
      <MobileHeader back={{ fallback: "/" }} bell={false} />
      <Picker items={q.data?.items ?? []} error={q.isError} onRetry={() => void q.refetch()} retrying={q.isFetching} />
    </Screen>
  );
}

function Picker({ items, error, onRetry, retrying }: { items: readonly NeighborhoodListItem[]; error: boolean; onRetry: () => void; retrying: boolean }) {
  const area = useArea();
  const nav = useNav();
  const layer = useLayer();
  const reduce = useReduceMotion();
  const desktop = useIsDesktop();
  const fine = useMedia("(hover: hover) and (pointer: fine)");
  const asOf = useAsOf();
  const uid = useId();

  const opts = useMemo<Opt[]>(() => [
    { key: "here", here: true, name: "Your location", hood: null, photos: [] },
    ...items.slice().sort((a, b) => a.name.localeCompare(b.name)).map((h) => ({
      key: `n${h.id}`, here: false, name: h.name, hood: h,
      photos: photosFor(h.name).map((id) => mediaSources(id, 480)).filter((s): s is NonNullable<typeof s> => !!s),
    })),
  ], [items]);

  // the current choice: "Your location" once the device answered, else the neighborhood the chip names
  const located = area.value === "here" && area.geo.status === "located";
  const selName = area.neighborhood ?? HERE.area;
  const selected = located ? 0 : opts.findIndex((o) => !o.here && o.name === selName);
  const [active, setActive] = useState(() => Math.max(0, selected));
  const cur = opts[active] ?? opts[0]!;

  /* ---------- choosing ---------- */
  const [asked, setAsked] = useState(false);
  const status = area.geo.status;
  const { back } = nav;
  useEffect(() => {
    if (asked && status === "located") { setAsked(false); back("/"); }
  }, [asked, status, back]);
  const live = asked ? (status === "locating" ? "Finding your location…" : area.geo.message ?? "") : "";
  const choose = (o: Opt) => {
    if (o.here) { setAsked(true); area.setArea("here"); return; }
    setAsked(false);
    area.setArea(o.name);
    back("/");
  };

  /* ---------- the pop (GSAP, scoped; reverted on unmount) ---------- */
  const root = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLUListElement>(null);
  const rule = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const els = useRef<ItemEls[]>([]);
  const narrow = useRef(false);
  const shown = useRef(-1);
  const { contextSafe } = useGSAP({ scope: root });

  const positionSeps = useCallback(() => {
    const list = els.current;
    list.forEach((it, k) => {
      if (!it.li || !it.sep) return;
      const next = list[k + 1]?.li;
      const sameLine = !narrow.current && !!next && Math.abs(next.offsetTop - it.li.offsetTop) < 4;
      it.sep.hidden = !sameLine;
      // the photos take the dashes on either side of the shown name
      it.sep.style.opacity = k === shown.current || k === shown.current - 1 ? "0" : "";
    });
  }, []);

  const showPhotos = contextSafe((i: number, on: boolean, animate: boolean) => {
    const it = els.current[i];
    if (!it) return;
    it.ph.forEach((el, k) => {
      if (!el) return;
      const rot = ROT[k as 0 | 1];
      if (!animate) { gsap.set(el, on ? { autoAlpha: 1, scale: 1, rotation: rot } : { autoAlpha: 0, scale: 0.1, rotation: rot + (k ? 14 : -14) }); return; }
      if (on) gsap.fromTo(el, { autoAlpha: 1, scale: 0.1, rotation: rot + (k ? 16 : -16) }, { scale: 1, rotation: rot, duration: POP, ease: E_POP, overwrite: true, delay: k * 0.03 });
      else gsap.to(el, { scale: 0.15, autoAlpha: 0, rotation: rot + (k ? 10 : -10), duration: 0.2, ease: "power2.in", overwrite: true });
    });
    if (!it.btn) return;
    // phones: the name slides aside to make room for the left photo
    const left = it.ph[0];
    if (narrow.current && left) {
      const fs = parseFloat(getComputedStyle(it.btn).fontSize) || 40;
      const shift = on ? left.offsetWidth + Math.round(fs * 0.14) : 0;
      if (animate) gsap.to(it.btn, { x: shift, duration: on ? POP : 0.25, ease: on ? E_POP : "power2.out", overwrite: true });
      else gsap.set(it.btn, { x: shift });
    } else gsap.set(it.btn, { x: 0 });
  });

  // the shown name follows `active`: the old pair tucks away, the new one pops (the first show and reduced motion: instant)
  useLayoutEffect(() => {
    if (shown.current === active) return;
    const animate = !reduce && shown.current >= 0;
    if (shown.current >= 0) showPhotos(shown.current, false, animate);
    shown.current = active;
    showPhotos(active, true, animate);
    positionSeps();
  }, [active, reduce, showPhotos, positionSeps]);

  /* ---------- layout: fit the type, phones vs desktop, dashes at line ends ---------- */
  /* the type is fitted from the stage size only (scroller box + stable scrollbar gutter), never from content that
     changes while pointing (the readout, the photos), so the block never grows, shrinks or re-wraps under the pointer */
  const size = useRef("");
  const layout = useCallback((force = false) => {
    const el = root.current, ul = flow.current, sc = layer.scroller.current;
    if (!el || !ul) return;
    const W = el.clientWidth || 1;
    const H = sc?.clientHeight ?? window.innerHeight;
    const key = `${W}x${H}x${sc?.clientWidth ?? 0}`;
    if (!force && key === size.current) return;
    size.current = key;
    narrow.current = W < NARROW;
    el.dataset.narrow = narrow.current ? "1" : "0";
    const availW = ul.clientWidth || W;
    const list = els.current;
    if (narrow.current) {
      // the longest (ordinary) name + a photo on each side fit the width; longer names wrap. Measured unwrapped at 100 px.
      ul.style.setProperty("--ar-fs", "100px");
      ul.dataset.measure = "1";
      const widest = Math.max(1, ...list.filter((it) => (it.word?.textContent ?? "").length <= LONG).map((it) => it.btn?.scrollWidth ?? 0));
      delete ul.dataset.measure;
      // a little larger than a strict fit (Rafay, 2026-12-04); very long names still wrap
      const fs = Math.max(32, Math.min(66, availW / (widest / 100 + 2.0)));
      ul.style.setProperty("--ar-fs", `${fs.toFixed(1)}px`);
      list.forEach((it) => {
        if (!it.li || !it.word) return;
        const r = document.createRange();
        r.selectNodeContents(it.word);
        const rects = Array.from(r.getClientRects());
        const textW = rects.length ? Math.max(...rects.map((x) => x.right)) - Math.min(...rects.map((x) => x.left)) : it.word.offsetWidth;
        it.li.style.setProperty("--ar-r", `${Math.round(textW + (it.ph[0]?.offsetWidth ?? 0) + fs * 0.28)}px`);
      });
    } else {
      // desktop: as large as fits, so the block and the readout share one screen where they can
      let fs = Math.min(140, W * 0.094);
      ul.style.setProperty("--ar-fs", `${fs.toFixed(1)}px`);
      // the block's top in the page, from layout offsets (a running reveal transform must not change the fit)
      let top = 0;
      for (let e: HTMLElement | null = ul; e && e !== sc; e = e.offsetParent as HTMLElement | null) top += e.offsetTop;
      // allowed to run about a quarter past the screen (a short scroll) so the type stays large (Rafay, 2026-12-04)
      const availH = (H - top - READ_RESERVE - 24) * 1.25;
      for (let n = 0; n < 30 && fs > 46 && (ul.offsetHeight > availH || ul.scrollWidth > availW + 1); n++) {
        fs = Math.max(46, fs * 0.95);
        ul.style.setProperty("--ar-fs", `${fs.toFixed(1)}px`);
      }
      list.forEach((it) => it.li?.style.removeProperty("--ar-r"));
    }
    positionSeps();
    if (shown.current >= 0) showPhotos(shown.current, true, false);
  }, [layer.scroller, positionSeps, showPhotos]);

  useLayoutEffect(() => {
    layout(true);
    // resize work runs on the next frame, outside the observer callback (no "ResizeObserver loop" warnings)
    let rq = 0, rqH = 0;
    // only the stage's own size (window, rail) re-fits the type; the page's content height never does
    const ro = new ResizeObserver(() => { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => layout()); });
    const sc = layer.scroller.current;
    if (sc) ro.observe(sc);
    else if (root.current) ro.observe(root.current);
    const roFlow = new ResizeObserver(() => positionSeps()); // a late font swap re-wraps the lines
    if (flow.current) roFlow.observe(flow.current);
    // the phone readout is fixed: keep its height reserved at the end of the page
    const roRead = new ResizeObserver(() => {
      cancelAnimationFrame(rqH);
      rqH = requestAnimationFrame(() => { if (root.current && readout.current) root.current.style.setProperty("--ar-read-h", `${Math.ceil(readout.current.offsetHeight)}px`); });
    });
    if (readout.current) roRead.observe(readout.current);
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    let live = true;
    // a late font swap changes the metrics: re-fit (same stage, same inputs: the result only follows the font)
    const onFonts = () => { if (live) layout(true); };
    void fonts?.ready.then(onFonts);
    fonts?.addEventListener("loadingdone", onFonts);
    return () => { live = false; cancelAnimationFrame(rq); cancelAnimationFrame(rqH); ro.disconnect(); roFlow.disconnect(); roRead.disconnect(); fonts?.removeEventListener("loadingdone", onFonts); };
  }, [layout, positionSeps, opts.length, layer.scroller]);

  /* ---------- phones: the name on the reading line is the shown one ---------- */
  useEffect(() => {
    const sc = layer.scroller.current;
    if (!sc) return;
    let rq = 0;
    const read = () => {
      rq = 0;
      if (!narrow.current || !rule.current) return;
      const y = rule.current.getBoundingClientRect().top;
      let best = -1, bestD = Infinity;
      els.current.forEach((it, k) => {
        const r = it.li?.getBoundingClientRect();
        if (!r) return;
        const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        if (d < bestD) { bestD = d; best = k; }
      });
      if (best >= 0) setActive(best);
    };
    const onScroll = () => { if (narrow.current && !rq) rq = requestAnimationFrame(read); };
    sc.addEventListener("scroll", onScroll, { passive: true });
    return () => { sc.removeEventListener("scroll", onScroll); cancelAnimationFrame(rq); };
  }, [layer.scroller]);

  const latest = cur.hood?.latest ?? null;
  els.current.length = opts.length;
  return (
    <div ref={root} className="ar">
      <div className="ar-head">
        <div className="ar-head-l">
          {desktop ? <BackButton variant="text" fallback="/" className="ar-back" /> : null}
          <p className="ar-eyebrow"><Icon name="pin" size={16} />Location</p>
          <h1 className="ar-h">Choose an area</h1>
        </div>
        <div className="ar-head-r">
          <p className="ar-line">Distances and walk times are measured from the centre of the area you pick, or from your location, which we ask for once and never store.</p>
          {asOf.label ? <p className="ar-asof">Latest result · as of {asOf.label}</p> : null}
        </div>
      </div>

      <p className="ar-status" role="status">{live}</p>

      <div className="ar-list">
        <div ref={rule} className="ar-rule" aria-hidden="true" />
        <ul ref={flow} className="ar-flow" aria-label="Areas">
          {opts.map((o, i) => {
            const it = (els.current[i] ??= { li: null, btn: null, word: null, sep: null, ph: [] });
            const isCur = i === selected;
            const h = o.hood;
            return (
              <li key={o.key} ref={(el) => { it.li = el; }} className="ar-item">
                {o.photos[0] ? <Photo src={o.photos[0]} side="l" lazy={!isCur} set={(el) => { it.ph[0] = el; }} /> : null}
                <button
                  ref={(el) => { it.btn = el; }}
                  type="button"
                  className="ar-name"
                  aria-current={isCur ? "true" : undefined}
                  aria-describedby={`${uid}-d${i}`}
                  onPointerEnter={(e) => { if (fine && e.pointerType === "mouse") setActive(i); }}
                  onFocus={() => setActive(i)}
                  onClick={() => choose(o)}
                >
                  {o.here ? <Icon name="navigate" className="ar-name__icon" /> : null}
                  <span ref={(el) => { it.word = el; }} className="ar-word">{o.name}</span>
                  {isCur ? <Icon name="check" className="ar-name__check" /> : null}
                </button>
                <span id={`${uid}-d${i}`} hidden>
                  {o.here
                    ? "Distances from where you are. Asked once for this visit, never stored."
                    : `${h?.places != null ? `${fmt(h.places)} places. ` : ""}${h?.latest ? `Latest inspection: ${h.latest.businessName}, ${h.latest.result.label}, ${formatDate(h.latest.result.date)}.` : "No inspection on record."}`}
                </span>
                <span ref={(el) => { it.sep = el; }} className="ar-sep" aria-hidden="true" />
                {o.photos[1] ? <Photo src={o.photos[1]} side="r" lazy={!isCur} set={(el) => { it.ph[1] = el; }} /> : null}
              </li>
            );
          })}
        </ul>
        {error && !items.length ? <ErrorState title="Neighborhoods didn't load" onRetry={onRetry} retrying={retrying} compact className="ar-error" /> : null}
      </div>

      {/* the readout: the pointed (or chosen) area's facts, a plain line */}
      <div ref={readout} className="ar-read">
        <p className="ar-cell ar-hood">
          <Icon name={cur.here ? "navigate" : "pin"} size={18} />
          <span>{cur.name}</span>
          {active === selected ? <span className="ar-tag"><Icon name="check" size={14} />Current</span> : null}
        </p>
        <p className="ar-cell ar-count">
          {cur.here ? "Asked once, never stored" : cur.hood?.places != null ? `${fmt(cur.hood.places)} places` : null}
        </p>
        <div className="ar-cell ar-latest">
          {cur.here ? (
            <span className="ar-note">Distances from where you are</span>
          ) : latest ? (
            <>
              <span className="ar-latest__label">Latest</span>
              <Link className="ar-place" to={`/r/${encodeURIComponent(latest.licenseNo)}`}>
                <span className="ar-place__name">{latest.businessName}</span>
                <ResultMark latest={latest.result} size="sm" />
              </Link>
            </>
          ) : (
            <ResultMark latest={null} size="sm" label="No inspection on record" />
          )}
        </div>
      </div>
      {/* the data credit sits inside, above the space kept for the phone's fixed readout */}
      <Credit />
    </div>
  );
}

function Photo({ src, side, lazy, set }: { src: { src: string; srcSet?: string }; side: "l" | "r"; lazy: boolean; set: (el: HTMLSpanElement | null) => void }) {
  return (
    <span ref={set} className={`ar-ph ar-ph--${side}`} aria-hidden="true">
      <img src={src.src} srcSet={src.srcSet} sizes="128px" alt="" decoding="async" loading={lazy ? "lazy" : "eager"} draggable={false} />
    </span>
  );
}
