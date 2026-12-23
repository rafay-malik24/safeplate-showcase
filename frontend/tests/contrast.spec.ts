/**
 * Design gate (no browser): every palette × theme meets WCAG AA for every text/background pair it
 * uses (CONTRAST_PAIRS + STATUS_PAIRS); status colors stay ≥ 12 OKLab ΔE apart under normal vision
 * and protan/deutan/tritan simulation; and every status stays ≥ 15 ΔE from the palette's accent in
 * both themes (DDR-011: "pass" must never read as another accent).
 */
import { expect, test } from "@playwright/test";
import { CONTRAST_PAIRS, PALETTES, STATUS_PAIRS } from "../src/design/palettes";
import { contrast, deltaE, statusSeparation } from "../src/design/color";

const MIN_STATUS_DELTA = 12;
const MIN_ACCENT_DELTA = 15;

for (const p of PALETTES) {
  for (const mode of ["light", "dark"] as const) {
    test(`palette ${p.id} ${p.name} (${mode}) meets AA`, () => {
      const t = p[mode];
      const failures = [...CONTRAST_PAIRS, ...STATUS_PAIRS]
        .filter(([fg, bg, min]) => contrast(t[fg], t[bg]) < min)
        .map(([fg, bg, min, label]) => `${label}: ${contrast(t[fg], t[bg]).toFixed(2)} < ${min} (${t[fg]} on ${t[bg]})`);
      expect(failures, failures.join("\n")).toEqual([]);
    });

    test(`palette ${p.id} ${p.name} (${mode}) status colors separate under CVD and from the accent`, () => {
      const t = p[mode];
      const sep = statusSeparation([t.pass, t.cond, t.fail]);
      const weak = Object.entries(sep).filter(([, d]) => d < MIN_STATUS_DELTA).map(([k, d]) => `${k}: ${d.toFixed(1)}`);
      const nearAccent = (["pass", "cond", "fail"] as const).filter((k) => deltaE(t[k], t.accent) < MIN_ACCENT_DELTA).map((k) => `${k} vs accent ${deltaE(t[k], t.accent).toFixed(1)}`);
      expect([...weak, ...nearAccent], [...weak, ...nearAccent].join(", ")).toEqual([]);
    });
  }
}
