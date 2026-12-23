/**
 * Shimmer skeletons (kit.js K.skeleton). One highlight sweeps across the whole screen every 1.3 s and crosses
 * every block in step (useShimmerSync lines each block's sweep up with the viewport). Reduced motion: static grey.
 * Skeletons are aria-hidden; the container that waits says aria-busy (Screen does this).
 *   <Skeleton w={120} h={14} />  <SkeletonLines n={3} />  <SkeletonCard />  <SkeletonRows n={6} />
 *   <PageSkeleton kind="feed" | "list" | "map" | "detail" | "record" | "grid" | "form" />   (whole content area)
 */
import { Fragment, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useIsDesktop } from "../lib/useMedia";
import { useZoomSeed } from "../app/zoom";
import { cx, vars } from "./cx";

type Len = number | string;
const px = (v: Len) => (typeof v === "number" ? `${v}px` : v);

export function Skeleton({ w = "100%", h = 14, r = 8, className, style }: { w?: Len; h?: Len; r?: number; className?: string; style?: CSSProperties }) {
  return <span className={cx("uk-skel", className)} style={{ width: px(w), height: px(h), borderRadius: r, ...style }} />;
}

export function SkeletonLines({ n = 3 }: { n?: number }) {
  return (
    <div className="uk-skel-lines" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <span key={i} className="uk-skel uk-skel--line" style={{ width: i === n - 1 ? "58%" : "100%" }} />)}
    </div>
  );
}

/** a place card's shape (tile | row), optionally with the three inspection slots */
export function SkeletonCard({ layout = "tile", slots = false }: { layout?: "tile" | "row"; slots?: boolean }) {
  const pair = <span className="uk-skel-pair"><span className="uk-skel uk-skel--chip" style={{ width: 118 }} /><span className="uk-skel uk-skel--chip" style={{ width: 64 }} /></span>;
  return (
    <div className={cx("uk-card", `uk-card--${layout}`)} aria-hidden="true">
      <div className="uk-card__media uk-skel" />
      <div className="uk-card__body">
        <span className="uk-skel uk-skel--line" style={{ width: "72%" }} />
        <span className="uk-skel uk-skel--line uk-skel--thin" style={{ width: "54%" }} />
        {layout === "tile" ? pair : null}
        {slots && layout === "tile" ? <span className="uk-skel-slots"><Skeleton h={52} /><Skeleton h={52} /><Skeleton h={52} /></span> : null}
      </div>
      {layout === "row" ? <div className="uk-card__facts">{pair}</div> : null}
    </div>
  );
}

export function SkeletonRows({ n = 6 }: { n?: number }) {
  return <div className="uk-skel-rows" aria-hidden="true">{Array.from({ length: n }, (_, i) => <SkeletonCard key={i} layout="row" />)}</div>;
}

export function SkeletonTiles({ n = 8, min = 240 }: { n?: number; min?: number }) {
  return (
    <div className="uk-grid" aria-hidden="true" style={vars({ "--uk-min": `${min}px` })}>
      {Array.from({ length: n }, (_, i) => <SkeletonCard key={i} />)}
    </div>
  );
}

/** a loading carousel: header + n cards */
export function SkeletonCarousel({ n = 5, slots }: { n?: number; slots?: boolean }) {
  return (
    <div className="uk-sk-sec" aria-hidden="true">
      <div className="uk-sk-head"><Skeleton w={220} h={22} r={6} /><Skeleton w={160} h={14} r={6} /></div>
      <div className="uk-sk-track">{Array.from({ length: n }, (_, i) => <SkeletonCard key={i} slots={slots} />)}</div>
    </div>
  );
}

/** line every .uk-skel's sweep up with the viewport, so one highlight crosses all blocks together */
export function useShimmerSync(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const sync = () => root.querySelectorAll<HTMLElement>(".uk-skel").forEach((el) => el.style.setProperty("--skx", `${el.getBoundingClientRect().left}px`));
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(root);
    return () => ro.disconnect();
  }, [ref]);
}

export type SkeletonKind = "feed" | "list" | "map" | "detail" | "record" | "grid" | "form";

/** a whole content area of grey blocks in a screen kind's layout (the real rail / top bar / tab bar stay) */
export function PageSkeleton({ kind = "feed", children }: { kind?: SkeletonKind | string; children?: ReactNode }) {
  const desktop = useIsDesktop();
  const m = !desktop;
  const seed = useZoomSeed();
  const ref = useRef<HTMLDivElement>(null);
  useShimmerSync(ref);
  const b = (w: Len, h: number, r = 8, extra?: string) => <Skeleton w={w} h={h} r={r} className={extra} />;
  const head = (w = 220) => <div className="uk-sk-head">{b(w, 22, 6)}{b(Math.round(w * 0.7), 14, 6)}</div>;
  const row = (...kids: ReactNode[]) => <div className="uk-sk-row">{kids.map((k, i) => <Fragment key={i}>{k}</Fragment>)}</div>;
  let content: ReactNode;
  if (children) content = children;
  else if (kind === "map") {
    content = m ? (
      <div className="uk-sk-map uk-sk-map--m">
        {b("100%", 420, 0, "uk-sk-mapblock")}
        <div className="uk-sk-sheet">{b(40, 5, 3, "uk-sk-handle")}{head(180)}<SkeletonRows n={3} /></div>
      </div>
    ) : (
      <div className="uk-sk-map">
        <div className="uk-sk-maplist">{head(200)}{row(b(84, 40, 999), b(96, 40, 999), b(110, 40, 999))}<SkeletonRows n={5} /></div>
        {b("100%", 836, 0, "uk-sk-mapblock")}
      </div>
    );
  } else if (kind === "detail" || kind === "record") {
    const hero = kind === "record" ? null : seed?.src ? (
      <div className="uk-sk-hero uk-sk-hero--photo" style={{ height: m ? 260 : 300, borderRadius: m ? 0 : 16 }}>
        <img src={seed.src} srcSet={seed.srcSet} alt="" />
      </div>
    ) : b("100%", m ? 260 : 300, m ? 0 : 16, "uk-sk-hero");
    content = (
      <div className="uk-sk-detail">
        {hero}
        <div className="uk-sk-pad">
          {seed?.name ? <p className="uk-sk-name">{seed.name}</p> : b("62%", m ? 30 : 38, 8)}
          {b("46%", 16, 6)}
          {row(b(170, 26, 999), b(76, 26, 999))}
          {row(b(96, 40, 999), b(110, 40, 999), b(96, 40, 999), b(96, 40, 999))}
          <div className="uk-sk-sec">{head(200)}{b("100%", 120, 16)}<div style={{ height: 16 }} />{b("100%", 120, 16)}</div>
        </div>
      </div>
    );
  } else if (kind === "grid") {
    content = (
      <div className="uk-sk-pad">
        {head(260)}
        <div className="uk-sk-stats">{Array.from({ length: 4 }, (_, i) => <span key={i}>{b("100%", 112, 16)}</span>)}</div>
        {b("100%", 260, 16)}
        {b("100%", 200, 16)}
      </div>
    );
  } else if (kind === "form") {
    content = <div className="uk-sk-form">{b(64, 64, 999)}{b("60%", 28, 8)}{b("80%", 14, 6)}{b("100%", 48, 12)}{b("100%", 48, 12)}{b("100%", 48, 999)}</div>;
  } else if (kind === "list") {
    content = (
      <div className="uk-sk-pad">
        {m ? b("100%", 48, 999) : null}
        {row(b(88, 40, 999), b(112, 40, 999), b(96, 40, 999), b(124, 40, 999), b(80, 40, 999))}
        {b(180, 22, 6)}
        {m ? <SkeletonRows n={6} /> : <SkeletonTiles n={8} min={250} />}
      </div>
    );
  } else {
    content = (
      <div className="uk-sk-pad">
        {m ? b("100%", 48, 999) : null}
        <div className="uk-sk-cats">{Array.from({ length: m ? 5 : 8 }, (_, i) => <span key={i} className="uk-sk-cat">{b(64, 64, 999)}{b(52, 12, 6)}</span>)}</div>
        {row(b(92, 40, 999), b(108, 40, 999), b(96, 40, 999), b(86, 40, 999), b(104, 40, 999))}
        {b("100%", m ? 112 : 82, 16)}
        <SkeletonCarousel n={m ? 2 : 5} slots />
        <SkeletonCarousel n={m ? 2 : 5} slots />
      </div>
    );
  }
  const lead = m && kind !== "map" && kind !== "detail" && !children ? <div className="uk-sk-mhead">{b(140, 22, 999)}{b(28, 28, 999)}</div> : null;
  return (
    <div ref={ref} className={cx("uk-sk-page", m ? "is-mobile" : "is-desktop", `uk-sk--${kind}`)} aria-hidden="true">
      {lead}
      {content}
    </div>
  );
}
