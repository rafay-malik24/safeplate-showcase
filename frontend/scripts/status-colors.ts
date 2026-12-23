/**
 * Picks status colors (pass / conditional / fail) per palette and theme by grid search in OKLCH.
 * Hard constraints: solid icon ≥ 3:1 on surface and on its own tint; label ≥ 4.5:1 on the tint;
 * statuses ≥ 12 OKLab ΔE apart under normal vision and protan/deutan/tritan simulation; every
 * status ≥ 15 ΔE from the palette accent (≥ 8 under each CVD simulation). Soft: stay near the
 * conventional hues (pass blue-teal ~225°, conditional amber ~70°, fail red ~25°).
 * Usage: npx tsx scripts/status-colors.ts  → prints a STATUS_BY_PALETTE object for palettes.ts.
 */
import { writeFileSync } from "node:fs";
import { PALETTES } from "../src/design/palettes";
import { contrast, CVD_TYPES, deltaE, simulateCvd } from "../src/design/color";

function oklchToHex(L: number, C: number, hDeg: number): string | null {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  if (rgb.some((v) => v < -0.001 || v > 1.001)) return null;
  const toS = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
  };
  return "#" + rgb.map((v) => toS(v).toString(16).padStart(2, "0")).join("").toUpperCase();
}

type Set3 = { solid: string; bg: string; fg: string };
const HUES = { pass: [200, 255], cond: [45, 90], fail: [5, 35] } as const;
const PREF = { pass: 225, cond: 70, fail: 25 } as const;

function candidates(kind: keyof typeof HUES, theme: "light" | "dark", surface: string): (Set3 & { h: number })[] {
  const out: (Set3 & { h: number })[] = [];
  const [h0, h1] = HUES[kind];
  for (let h = h0; h <= h1; h += 5) {
    for (const L of theme === "light" ? [0.42, 0.47, 0.52, 0.57] : [0.72, 0.77, 0.82, 0.87]) {
      for (const C of [0.1, 0.13, 0.16, 0.19]) {
        const solid = oklchToHex(L, C, h);
        if (!solid || contrast(solid, surface) < 3) continue;
        const bg = oklchToHex(theme === "light" ? 0.94 : 0.27, 0.045, h) ?? oklchToHex(theme === "light" ? 0.94 : 0.27, 0.03, h);
        if (!bg) continue;
        let fg: string | null = null;
        for (const Lf of theme === "light" ? [0.42, 0.38, 0.34, 0.3] : [0.86, 0.89, 0.92, 0.95]) {
          const c = oklchToHex(Lf, 0.1, h) ?? oklchToHex(Lf, 0.06, h);
          if (c && contrast(c, bg) >= 4.6) {
            fg = c;
            break;
          }
        }
        if (!fg || contrast(solid, bg) < 3) continue;
        out.push({ solid, bg, fg, h });
      }
    }
  }
  return out;
}

const minSep = (cs: string[]) => {
  let m = Infinity;
  const sims = [cs, ...CVD_TYPES.map((t) => cs.map((c) => simulateCvd(c, t)))];
  for (const set of sims) for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) m = Math.min(m, deltaE(set[i]!, set[j]!));
  return m;
};
const accentSep = (c: string, acc: string) => ({ normal: deltaE(c, acc), cvd: Math.min(...CVD_TYPES.map((t) => deltaE(simulateCvd(c, t), simulateCvd(acc, t)))) });

const result: Record<string, Record<string, string>> = {};
for (const p of PALETTES) {
  // Badges are self-contained light "stickers" in both themes: one set per palette, separated from
  // the accent of both themes.
  const surface = p.light.surface;
  const accents = [p.light.accent, p.dark.accent];
  const ok = (x: Set3) => accents.every((acc) => {
    const a = accentSep(x.solid, acc);
    return a.normal >= 15 && a.cvd >= 8;
  });
  const P = candidates("pass", "light", surface).filter(ok), C = candidates("cond", "light", surface).filter(ok), F = candidates("fail", "light", surface).filter(ok);
  let best: { score: number; s: [Set3 & { h: number }, Set3 & { h: number }, Set3 & { h: number }] } | null = null;
  for (const a of P) for (const b of C) for (const c of F) {
    const sep = minSep([a.solid, b.solid, c.solid]);
    if (sep < 12) continue;
    const acc = Math.min(...[a, b, c].flatMap((x) => accents.map((ac) => accentSep(x.solid, ac).normal)));
    const huePen = Math.abs(a.h - PREF.pass) + Math.abs(b.h - PREF.cond) + Math.abs(c.h - PREF.fail);
    const score = sep * 2 + Math.min(acc, 30) - huePen * 0.25;
    if (!best || score > best.score) best = { score, s: [a, b, c] };
  }
  if (!best) {
    console.error(`${p.id}: no status set satisfies the constraints (P ${P.length}, C ${C.length}, F ${F.length})`);
    continue;
  }
  const [a, b, c] = best.s;
  result[p.id] = { pass: a.solid, passBg: a.bg, passFg: a.fg, cond: b.solid, condBg: b.bg, condFg: b.fg, fail: c.solid, failBg: c.bg, failFg: c.fg };
  console.error(`${p.id}: sep ${minSep([a.solid, b.solid, c.solid]).toFixed(1)}, accent ΔE min ${Math.min(...[a, b, c].flatMap((x) => accents.map((ac) => accentSep(x.solid, ac).normal))).toFixed(0)}, hues ${a.h}/${b.h}/${c.h}`);
}
const out = `// Generated by scripts/status-colors.ts. Do not edit by hand; re-run after changing palettes.ts base colors.
export const STATUS_BY_PALETTE: Record<string, Record<"pass" | "passBg" | "passFg" | "cond" | "condBg" | "condFg" | "fail" | "failBg" | "failFg", string>> = ${JSON.stringify(result, null, 2)};
`;
writeFileSync(new URL("../src/design/status.generated.ts", import.meta.url), out);
console.error("wrote src/design/status.generated.ts");
