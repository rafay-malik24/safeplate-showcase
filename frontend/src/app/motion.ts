/**
 * Navigation motion values, ported 1:1 from design-lab/app-ui.js (MS, EASE_IOS, EASE_OUT, clipFrames).
 * Transform + opacity only. Durations in ms (Motion takes seconds: use sec()).
 */
export const MS = { push: 380, zoom: 460, unzoom: 420, tab: 180, tabOut: 110, fade: 220, fadeOut: 120, rise: 320, reveal: 180, rail: 320 } as const;
export const EASE_IOS = [0.32, 0.72, 0, 1] as const;
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_CSS_OUT = [0, 0, 0.58, 1] as const; // CSS "ease-out"
export const EASE_CSS_IN = [0.42, 0, 1, 1] as const; // CSS "ease-in"
export const MAX_STACK = 10;
export const sec = (ms: number) => ms / 1000;

/** cubic-bezier(x1, y1, x2, y2) as a function of time (zoom keyframes are sampled densely with linear easing) */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t: number) => ((ax * t + bx) * t + cx) * t, Y = (t: number) => ((ay * t + by) * t + cy) * t, dX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) { const d = X(t) - x; if (Math.abs(d) < 1e-5) break; const s = dX(t); if (Math.abs(s) < 1e-6) break; t -= d / s; }
    return Y(Math.max(0, Math.min(1, t)));
  };
}
const iosCurve = bezier(...EASE_IOS);

/**
 * Card ↔ detail (phone): the page is a clip box scaled from the card photo's rect on BOTH axes (k = 0) up to the
 * full stage (k = 1); its inner layer is counter-scaled so the content keeps a uniform scale (no stretch).
 * Sampled on the iOS curve with linear easing so the counter-scale stays exact at every step.
 */
export function clipFrames(W: number, H: number, r: { x: number; y: number; w: number; h: number }, from: number, to: number) {
  const sx0 = r.w / W, sy0 = r.h / H, N = 18;
  const outer: string[] = [], inner: string[] = [];
  for (let i = 0; i <= N; i++) {
    const e = iosCurve(i / N), k = from + (to - from) * e;
    const sx = sx0 + (1 - sx0) * k, sy = sy0 + (1 - sy0) * k;
    outer.push(`translate(${(r.x * (1 - k)).toFixed(2)}px, ${(r.y * (1 - k)).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`);
    inner.push(`scale(1, ${(sx / sy).toFixed(4)})`);
  }
  return { outer, inner };
}
