/**
 * The re-rank field's geometry, ported 1:1 from design-lab/fx/21-re-rank.js (measure / gridLayout / cloudLayout):
 * Vitra's start is a uniform grid (slots under the question card skipped, spare slots next to it); once an answer
 * is in, the ranked cloud places each plate, best match first, on the free spot nearest its target on an
 * area-weighted sunflower around the centre (spiral search), so big matches sit in the middle and nothing overlaps;
 * if the field runs out of room everything shrinks a step and it starts over. Pure functions over a measured box.
 */
export interface Rect { l: number; t: number; r: number; b: number }
export type Level = "grid" | "match" | "near" | "far";
export interface Geo {
  W: number; H: number; narrow: boolean;
  /** keep-out boxes (the question card) */
  keep: Rect[];
  /** the field (padded) */
  F: Rect;
  /** full plate diameter */
  D: number;
  gap: number;
  /** how many full matches show their name + dated result */
  caps: number;
}
export interface LayoutItem { level: Level; capW: number; capH: number }
/** a plate's centre, scale and whether its caption shows */
export interface Spot { x: number; y: number; s: number; cap: boolean }

export const LEVEL_SCALE = { match: 1, near: 0.54, far: 0.34 } as const;

/** the geometry for a W × H field with the card's box (relative to the field), or null when it's too small */
export function measure(W: number, H: number, card: Rect | null): Geo | null {
  if (W < 200 || H < 300) return null;
  const narrow = W < 700;
  const pad = narrow ? 10 : Math.max(16, W * 0.018);
  const m = narrow ? 8 : 16;
  const keep = card ? [{ l: card.l - m, t: card.t - m, r: card.r + m, b: card.b + m }] : [{ l: W / 2, t: H, r: W / 2, b: H }];
  const F = { l: pad, t: pad, r: W - pad, b: H - pad };
  const D = Math.round(Math.max(92, Math.min(narrow ? 0.3 * W : 0.19 * Math.min(W, H * 1.3), 184)));
  return { W, H, narrow, keep, F, D, gap: narrow ? 8 : 14, caps: narrow ? 3 : 5 };
}

const hitsKeep = (G: Geo, x: number, y: number, rad: number) => G.keep.some((k) => x + rad > k.l && x - rad < k.r && y + rad > k.t && y - rad < k.b);

/** Vitra's start: a uniform grid (8 columns, 4 on the phone); slots under the card are skipped, spare slots go next to it */
export function gridLayout(G: Geo, n: number): Spot[] {
  const { F, narrow } = G;
  const cols = narrow ? 4 : 8, fw = F.r - F.l, fh = F.b - F.t;
  let slots: { x: number; y: number }[] = [];
  let cell = 0;
  for (let rows = narrow ? 5 : 3; rows <= 16; rows++) {
    const cw = fw / cols, ch = fh / rows;
    cell = Math.min(cw, ch);
    slots = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = F.l + cw * (c + 0.5), y = F.t + ch * (r + 0.5);
      if (!hitsKeep(G, x, y, cell * 0.32)) slots.push({ x, y });
    }
    if (slots.length >= n) break;
  }
  const k = G.keep[0]!, kx = (k.l + k.r) / 2, ky = (k.t + k.b) / 2;
  const spare = slots.slice().sort((a, b) => Math.hypot(a.x - kx, a.y - ky) - Math.hypot(b.x - kx, b.y - ky)).slice(0, Math.max(0, slots.length - n));
  slots = slots.filter((sl) => !spare.includes(sl));
  const s = Math.min(0.66, (cell * 0.64) / G.D);
  return Array.from({ length: n }, (_, i) => {
    const sl = slots[Math.min(i, slots.length - 1)] ?? { x: (F.l + F.r) / 2, y: (F.t + F.b) / 2 };
    return { x: sl.x, y: sl.y, s, cap: false };
  });
}

function fits(G: Geo, x: number, y: number, w: number, hh: number, placed: { x: number; y: number; w: number; h: number }[]) {
  const { F, keep } = G;
  if (x - w / 2 < F.l || x + w / 2 > F.r || y - hh / 2 < F.t || y + hh / 2 > F.b) return false;
  for (const k of keep) if (x + w / 2 > k.l && x - w / 2 < k.r && y + hh / 2 > k.t && y - hh / 2 < k.b) return false;
  for (const b of placed) if (Math.abs(b.x - x) < (b.w + w) / 2 && Math.abs(b.y - y) < (b.h + hh) / 2) return false;
  return true;
}

function nearestFree(G: Geo, tx: number, ty: number, w: number, hh: number, placed: { x: number; y: number; w: number; h: number }[]) {
  const step = G.narrow ? 5 : 8, maxR = Math.hypot(G.W, G.H);
  tx = Math.min(G.F.r - w / 2, Math.max(G.F.l + w / 2, tx));
  ty = Math.min(G.F.b - hh / 2, Math.max(G.F.t + hh / 2, ty));
  if (fits(G, tx, ty, w, hh, placed)) return { x: tx, y: ty };
  for (let rad = step; rad < maxR; rad += step) {
    const n = Math.max(12, Math.round((2 * Math.PI * rad) / step));
    let best: { x: number; y: number } | null = null, bd = Infinity;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = tx + Math.cos(a) * rad * 1.25, y = ty + Math.sin(a) * rad * 0.8; // prefer sideways moves: the field is wide
      if (!fits(G, x, y, w, hh, placed)) continue;
      const dd = Math.hypot(x - G.F.l - (G.F.r - G.F.l) / 2, y - ty); // tie-break toward the centre line
      if (dd < bd) { bd = dd; best = { x, y }; }
    }
    if (best) return best;
  }
  return null;
}

/** the ranked cloud (items in rank order); null if it never fits (the caller falls back to the grid) */
export function cloudLayout(G: Geo, order: LayoutItem[]): Spot[] | null {
  const { F, D, keep, gap } = G;
  const cardTop = keep[0]!.t;
  const C = { x: (F.l + F.r) / 2, y: F.t + (cardTop - F.t) * 0.5 };
  // full matches are graded too (closest first): a few large plates, then smaller ones
  const M = order.filter((t) => t.level === "match").length;
  let r = 0;
  const items = order.map((t) => {
    const match = t.level === "match", rk = match ? r++ : 0;
    const s = match ? (rk < 3 ? 1 : 1 - (M > 4 ? (0.36 * (rk - 2)) / (M - 3) : 0.08)) : LEVEL_SCALE[t.level === "grid" ? "far" : t.level];
    return { t, s, cap: match && rk < G.caps };
  });
  const free = (F.r - F.l) * (F.b - F.t) - keep.reduce((a, k) => a + (k.r - k.l) * (k.b - k.t), 0);
  const foot = items.reduce((a, it) => { const d = D * it.s; return a + (Math.max(d, it.cap ? it.t.capW : 0) + gap) * (d + (it.cap ? it.t.capH : 0) + gap); }, 0);
  let shrink = Math.min(1, Math.sqrt((free * 0.5) / foot));
  for (let attempt = 0; attempt < 10; attempt++, shrink *= 0.93) {
    const total = items.reduce((a, it) => a + (it.s * shrink) ** 2, 0);
    const placed: { x: number; y: number; w: number; h: number; oy: number; s: number; cap: boolean }[] = [];
    let acc = 0, ok = true;
    for (let i = 0; i < items.length && ok; i++) {
      const it = items[i]!;
      const d = D * it.s * shrink, a = (it.s * shrink) ** 2;
      const rr = Math.sqrt((acc + a / 2) / total);
      acc += a;
      const th = i * 2.399963 + 0.9, sy = Math.sin(th);
      const w = Math.max(d, it.cap ? it.t.capW : 0) + gap, hh = d + (it.cap ? it.t.capH : 0) + gap;
      const oy = it.cap ? it.t.capH / 2 : 0;
      const tx = C.x + Math.cos(th) * rr * (F.r - F.l) * 0.47;
      const ty = C.y + oy + sy * rr * (sy < 0 ? C.y - F.t : F.b - C.y) * 0.92;
      const spot = nearestFree(G, tx, ty, w, hh, placed);
      if (!spot) { ok = false; break; }
      placed.push({ x: spot.x, y: spot.y, w, h: hh, oy, s: it.s * shrink, cap: it.cap });
    }
    if (ok) return placed.map((b) => ({ x: b.x, y: b.y - b.oy, s: b.s, cap: b.cap }));
  }
  return null;
}
