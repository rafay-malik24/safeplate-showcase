/**
 * First-load preloader: the intro + scribble of design-lab/fx/14-scribble.js (the headline words, bell sticker and
 * alert card are not ported). The A1 accent ground (--ui-primary-ground) holds the "SafePlate" wordmark
 * (--ui-on-primary-ground, ≥ 4.5:1 in light and dark: palettes.ts CONTRAST_PAIRS), wiggling in the lab's 300 ms
 * steps(2) for 0.6 s. Then the lab's very thick hand-drawn scribble, which already covers the screen, erases itself
 * from its start (DrawSVG "0% 100%" → "100% 100%", power2.inOut) while it thins from 31 % to 8 % of the screen
 * diagonal (the lab's thinning CustomEase) and a 20 % wash of the ground fades out. Ground and wordmark are painted
 * through the stroke (an SVG mask), so they leave with it and the app underneath shows through. 0.6 + 1.5 s ≈ 2.1 s.
 *
 * - The app renders and fetches underneath from the first frame; this only paints over it.
 * - aria-hidden, nothing in it is focusable, it never takes focus; it leaves the DOM when done.
 * - Any click, tap or key (or wheel) skips it: a 200 ms fade. The tap that skips is swallowed by the overlay; once the
 *   screen is mostly revealed, pointers pass through to the app (and still skip it).
 * - Once per browser session (sessionStorage; if storage is blocked it never shows). Never on route changes: AppRoot
 *   renders it once, above the router outlet.
 * - Skipped under reduced motion (OS setting or the in-app switch), and when navigator.webdriver is true unless the
 *   URL has ?preload=1 (tests stay fast).
 * - GSAP (useGSAP, DrawSVG, CustomEase) arrives lazily with PreloaderMotion, only when the preloader shows; the
 *   ground holds until then, and fades instead if it hasn't arrived by 1.2 s. GSAP animates only the mask path and
 *   the wash; the wordmark's wiggle is CSS, the skip fade is a CSS transition on the root (one engine per element).
 */
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { cx } from "../ui/cx";
import type { PreloaderMotionProps } from "./PreloaderMotion";
import { useReduceMotion } from "./preferences";

const KEY = "safeplate-preloaded";
/** the intro on the ground before the scribble, and the scribble itself (s) */
const HOLD = 0.6;
const ERASE = 1.5;
/** the motion module hasn't arrived by then (ms): fade the ground instead */
const LATE = 1200;
const FADE = 200;
const MASK = "sp-pre-mask";

let decided: boolean | null = null;
let startedAt = 0;

/** once per page load: show it on the first load of a browser session only */
function firstLoad(reduce: boolean): boolean {
  if (decided !== null) return decided;
  decided = false;
  if (reduce || typeof window === "undefined") return decided;
  try {
    const forced = new URLSearchParams(window.location.search).get("preload") === "1";
    if (navigator.webdriver && !forced) return decided;
    if (window.sessionStorage.getItem(KEY)) return decided;
    window.sessionStorage.setItem(KEY, "1");
    decided = true;
    startedAt = performance.now();
  } catch {
    /* storage blocked: it couldn't stay once per session, so it never shows */
  }
  return decided;
}

/** the lab's seeded random (LAB.mock.rng, mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The lab's hand-drawn zig-zag (fx 14 scribble()): hatches run lower-left ↔ upper-right, marching from the top-left
 * corner to the bottom-right one, spaced so the 31 % stroke covers the screen; then a tail leaves off-corner, so on
 * screen the stroke end exits at speed. ONSCREEN = the share of the path that crosses the screen.
 */
function scribble(W: number, H: number, sw: number, rnd: () => number, ONSCREEN = 0.5) {
  const R2 = Math.SQRT2;
  const span = (W + H) / R2;
  const s = sw * 0.4;
  const pts: [number, number][] = [];
  const at = (u: number, v: number): [number, number] => [(u + v) / R2, (u - v) / R2];
  const range = (u: number) => { const c = u * R2, x0 = Math.max(0, c - H), x1 = Math.min(W, c); return [(2 * x0 - c) / R2, (2 * x1 - c) / R2] as const; };
  let i = 0;
  for (let u = -sw * 0.6; u < span + sw * 0.6; u += s, i++) {
    const uu = u + (rnd() - 0.5) * s * 0.3;
    const [v0, v1] = range(Math.min(span, Math.max(0, uu)));
    const pad = sw * (0.3 + rnd() * 0.16);
    pts.push(at(uu, i % 2 ? v1 + pad : v0 - pad));
  }
  const last = pts[pts.length - 1]!;
  const onLen = pts.reduce((L, p, k) => (k ? L + Math.hypot(p[0] - pts[k - 1]![0], p[1] - pts[k - 1]![1]) : 0), 0);
  const tail = onLen * (1 / ONSCREEN - 1);
  const dir = [1 / R2, 1 / R2] as const;
  pts.push([last[0] + dir[0] * tail * 0.35 + sw * 0.2, last[1] + dir[1] * tail * 0.35 - sw * 0.3]);
  pts.push([last[0] + dir[0] * tail * 0.7, last[1] + dir[1] * tail * 0.7 + sw * 0.2]);
  pts.push([last[0] + dir[0] * tail, last[1] + dir[1] * tail]);
  // Catmull-Rom → cubic Bézier: rounded, hand-drawn turns
  const n = (v: number) => Math.round(v * 10) / 10;
  let d = `M${n(pts[0]![0])} ${n(pts[0]![1])}`;
  for (let k = 0; k < pts.length - 1; k++) {
    const p0 = pts[k - 1] ?? pts[k]!, p1 = pts[k]!, p2 = pts[k + 1]!, p3 = pts[k + 2] ?? p2;
    const t = 0.5 / 3;
    d += ` C${n(p1[0] + (p2[0] - p0[0]) * t)} ${n(p1[1] + (p2[1] - p0[1]) * t)} ${n(p2[0] - (p3[0] - p1[0]) * t)} ${n(p2[1] - (p3[1] - p1[1]) * t)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d;
}

function geometry() {
  const W = Math.max(1, Math.round(window.innerWidth)), H = Math.max(1, Math.round(window.innerHeight));
  const diag = Math.sqrt((W * W + H * H) / 2); // what an SVG stroke-width % resolves against
  const sw0 = 0.31 * diag, sw1 = 0.08 * diag;
  return { W, H, sw0, sw1, d: scribble(W, H, sw0, rng(W < 600 ? 14 : 41)), fs: Math.round(Math.max(28, Math.min(56, W * 0.04))) };
}

/** rendered once by AppRoot, after the router outlet */
export function Preloader() {
  const reduce = useReduceMotion();
  const [on, setOn] = useState(() => firstLoad(reduce));
  const done = useCallback(() => setOn(false), []);
  return on ? <Overlay reduce={reduce} onDone={done} /> : null;
}

function Overlay({ reduce, onDone }: { reduce: boolean; onDone: () => void }) {
  const [geo] = useState(geometry);
  const root = useRef<HTMLDivElement>(null);
  const path = useRef<SVGPathElement>(null);
  const tint = useRef<SVGRectElement>(null);
  const [Motion, setMotion] = useState<ComponentType<PreloaderMotionProps> | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [through, setThrough] = useState(false);
  const throughRef = useRef(false);
  /** a pointer went down on the overlay: it stays (transparent) until that tap's click, so the tap never lands below */
  const held = useRef(false);
  const faded = useRef(false);
  const gone = useRef(false);

  const leavingRef = useRef(false);

  const finish = useCallback(() => { if (!gone.current) { gone.current = true; onDone(); } }, [onDone]);
  const leave = useCallback(() => { leavingRef.current = true; setLeaving(true); }, []);
  const pass = useCallback(() => { throughRef.current = true; setThrough(true); }, []);

  // GSAP loads only now (its own chunk); if it is late, the ground fades instead
  useEffect(() => {
    let live = true;
    const late = window.setTimeout(() => { if (live) leave(); }, Math.max(0, LATE - (performance.now() - startedAt)));
    import("./PreloaderMotion").then(
      (m) => { if (!live || leavingRef.current) return; window.clearTimeout(late); setMotion(() => m.default); },
      () => { if (live) leave(); },
    );
    return () => { live = false; window.clearTimeout(late); };
  }, [leave]);

  // any key or wheel skips it (focus and the key itself carry on as usual); late in the scribble, any pointer too
  useEffect(() => {
    const down = () => { if (throughRef.current) leave(); };
    window.addEventListener("keydown", leave, true);
    window.addEventListener("wheel", leave, { capture: true, passive: true });
    window.addEventListener("pointerdown", down, true);
    return () => {
      window.removeEventListener("keydown", leave, true);
      window.removeEventListener("wheel", leave, { capture: true });
      window.removeEventListener("pointerdown", down, true);
    };
  }, [leave]);

  // the in-app Reduce motion switch flipped while it shows: gone at once
  useEffect(() => { if (reduce) finish(); }, [reduce, finish]);

  useEffect(() => {
    if (!leaving) return;
    const t1 = window.setTimeout(() => { faded.current = true; if (!held.current) finish(); }, FADE + 20);
    const t2 = window.setTimeout(finish, FADE + 700);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [leaving, finish]);

  const release = () => { held.current = false; if (faded.current) finish(); };
  const { W, H } = geo;
  return (
    <div
      ref={root}
      className={cx("sp-pre", leaving && "is-leaving", through && "is-through")}
      aria-hidden="true"
      data-preloader={leaving ? "leaving" : "on"}
      onPointerDown={() => { held.current = true; leave(); }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={release}
      onPointerCancel={release}
    >
      <svg className="sp-pre__svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <mask id={MASK} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <path ref={path} className="sp-pre__stroke" d={geo.d} strokeWidth={geo.sw0} />
          </mask>
        </defs>
        <rect ref={tint} className="sp-pre__ground" x="0" y="0" width={W} height={H} />
        <g mask={`url(#${MASK})`}>
          <rect className="sp-pre__ground" x="0" y="0" width={W} height={H} />
          <text className="sp-pre__word" x={W / 2} y={H / 2} textAnchor="middle" dominantBaseline="central" style={{ fontSize: geo.fs }}>SafePlate</text>
        </g>
      </svg>
      {Motion ? (
        <Motion
          scope={root} path={path} tint={tint} sw0={geo.sw0} sw1={geo.sw1} hold={HOLD} erase={ERASE}
          elapsed={(performance.now() - startedAt) / 1000} paused={leaving} onThrough={pass} onComplete={finish}
        />
      ) : null}
    </div>
  );
}
