/**
 * <Screen>: the root of every screen. It sets the document title, wraps the content in the centred .uk-main
 * column (or `bleed` for full-width maps / heroes), ends it with the data credit, and shows the first-visit
 * shimmer skeleton while the screen's data loads, then reveals the content the way the lab does
 * (app-ui.js mountPage): the skeleton fades off (MS.reveal 180 ms) and, on desktop, the content rises 8 px
 * (MS.rise 320 ms). Reduced motion: an instant swap.
 *
 * Two ways to say "loading" (use either):
 *   1. Suspense: children that suspend (useSuspenseQuery, lazy parts) show the skeleton until they resolve.
 *   2. `loading`: pass `loading={query.isPending}` for plain useQuery.
 * Data already in the TanStack cache renders at once, so a page you've seen before comes back without a skeleton.
 *
 *   export default function Home() {
 *     const feed = useFeed();
 *     return (
 *       <Screen title="Home" skeleton="feed" loading={feed.isPending}>
 *         <MobileHeader />
 *         <h1 className="sr-only">Home</h1>
 *         …
 *       </Screen>
 *     );
 *   }
 */
import { animate } from "motion/react";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useIsDesktop } from "../lib/useMedia";
import { cx } from "../ui/cx";
import { useAsOf } from "../ui/asOf";
import { PageSkeleton, type SkeletonKind } from "../ui/Skeleton";
import { EASE_CSS_OUT, EASE_OUT, MS, sec } from "./motion";
import { useLayer } from "./nav/layer";
import { useReduceMotion } from "./preferences";

export interface ScreenProps {
  /** document title ("Fig & Fennel" → "Fig & Fennel · SafePlate Boston"); default: the route's title */
  title?: string | null;
  /** a PageSkeleton kind or your own skeleton node; default: the route's kind (routes.ts) */
  skeleton?: SkeletonKind | ReactNode;
  /** show the skeleton while true (plain useQuery: pass isPending) */
  loading?: boolean;
  /** full width: no max-width column or side padding (maps, full-bleed heroes) */
  bleed?: boolean;
  /** end with the data credit (default true) */
  credit?: boolean;
  className?: string;
  children: ReactNode;
}

/** "Data: City of Boston, Analyze Boston · results as of … · Risk is SafePlate's estimate …" (kit.js K.credit) */
export function Credit({ className }: { className?: string }) {
  const asOf = useAsOf();
  return (
    <p className={cx("uk-credit", className)}>
      Data: City of Boston, Analyze Boston{asOf.label ? ` · results as of ${asOf.label}` : ""} · Risk is SafePlate's estimate, 0–100, lower is better.
    </p>
  );
}

function SkeletonHold({ children, shown }: { children: ReactNode; shown: RefObject<boolean> }) {
  useLayoutEffect(() => { shown.current = true; }, [shown]);
  return (
    <div className="sp-screen__skel" aria-busy="true">
      <p className="sr-only">Loading</p>
      {children}
    </div>
  );
}

function SkeletonFade({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const a = animate(ref.current, { opacity: [1, 0] }, { duration: sec(MS.reveal), ease: EASE_CSS_OUT });
    a.finished.then(onDone, onDone);
    return () => a.stop();
  }, [onDone]);
  return <div ref={ref} className="sp-screen__skel is-over" aria-hidden="true" inert>{children}</div>;
}

function Reveal({ shown, onReveal, rise, className, children }: { shown: RefObject<boolean>; onReveal: () => void; rise: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!shown.current) return;
    shown.current = false;
    onReveal();
    if (rise && ref.current) {
      const el = ref.current;
      const a = animate(el, { transform: ["translateY(8px)", "translateY(0px)"] }, { duration: sec(MS.rise), ease: EASE_OUT });
      a.finished.then(() => { el.style.transform = ""; }, () => {});
    }
  }, [shown, onReveal, rise]);
  return <div ref={ref} className={className}>{children}</div>;
}

export function Screen({ title, skeleton, loading = false, bleed = false, credit = true, className, children }: ScreenProps) {
  const layer = useLayer();
  const desktop = useIsDesktop();
  const reduce = useReduceMotion();
  const shown = useRef(false);
  const [overlay, setOverlay] = useState(false);
  const { setTitle } = layer;

  useEffect(() => {
    if (title) setTitle(title);
    return () => setTitle(null);
  }, [title, setTitle]);

  const skel = skeleton === undefined || typeof skeleton === "string" ? <PageSkeleton kind={(skeleton as string | undefined) ?? layer.skeleton} /> : skeleton;
  const reveal = useStable(() => { if (!reduce) setOverlay(true); });
  const hide = useStable(() => setOverlay(false));

  const content = (
    <Reveal shown={shown} onReveal={reveal} rise={desktop && !reduce} className={cx(!bleed && "uk-main", className)}>
      {children}
      {credit && !bleed ? <Credit /> : null}
    </Reveal>
  );
  return (
    <div className="sp-screen">
      <Suspense fallback={<SkeletonHold shown={shown}>{skel}</SkeletonHold>}>
        {loading ? <SkeletonHold shown={shown}>{skel}</SkeletonHold> : content}
        {credit && bleed && !loading ? <div className="uk-main"><Credit /></div> : null}
      </Suspense>
      {overlay ? <SkeletonFade onDone={hide}>{skel}</SkeletonFade> : null}
    </div>
  );
}

/** a callback with a stable identity that always runs the latest closure */
function useStable(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  const [stable] = useState(() => () => ref.current());
  return stable;
}
