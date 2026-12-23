/**
 * The app's colour tokens (Phase 2, docs/APP_BUILD_BRIEF.md): palette A1 Stainless, light by default, dark as a
 * setting. Maps palettes.ts tokens onto the design lab's --ui-* role names (design-lab/ui/kit.css) so screen ports
 * from design-lab/ui/*.js are mechanical, and also writes the --sp-* names the Tailwind theme reads.
 * vite.config.ts writes the result to src/styles/tokens.generated.css at dev/build start. Pure (no DOM), so the
 * config bundle and tests can import it.
 */
import { contrast, mix } from "./color.ts";
import { paletteById, type PaletteId, type Tokens } from "./palettes.ts";

export const APP_PALETTE: PaletteId = "A1";

/** Neighborhood tints for the designed photo fallback (PlacePhoto): quiet hues sunk into surface-2. */
const TILE_HUES = ["#5B7C99", "#6E8B6A", "#A0705A", "#7D6A8F", "#9C8A4E", "#4F8A86"];

/** --ui-* role → value, per theme (the lab's kit.css roles, 1:1). */
export function uiRoles(t: Tokens, theme: "light" | "dark"): Record<string, string> {
  return {
    "--ui-bg": t.bg,
    "--ui-surface": t.surface,
    "--ui-surface-2": t.surface2,
    "--ui-text": t.text,
    "--ui-muted": t.muted,
    "--ui-line": t.border,
    "--ui-line-strong": t.borderStrong,
    "--ui-primary": t.accent, // accent FILL only: primary buttons, tab indicator, badges
    "--ui-on-primary": t.onAccent,
    "--ui-primary-text": t.accentText, // accent safe as text
    // large accent areas (banners, the Help me choose card, the preloader): the Stainless orange itself with ink on
    // it (Rafay, 2026-12-04: the tinted peach read as pale and dull). onAccent is computed for >= 4.5:1 on accent.
    "--ui-primary-ground": t.accent,
    "--ui-on-primary-ground": t.onAccent,
    "--ui-inverse": t.text, // selected chips/pills: ink fill
    "--ui-on-inverse": t.bg,
    "--ui-focus": t.focus,
    "--ui-pass": t.pass,
    "--ui-pass-bg": t.passBg,
    "--ui-pass-fg": t.passFg,
    "--ui-cond": t.cond,
    "--ui-cond-bg": t.condBg,
    "--ui-cond-fg": t.condFg,
    "--ui-fail": t.fail,
    "--ui-fail-bg": t.failBg,
    "--ui-fail-fg": t.failFg,
    // desktop progress bar: the accent when it reads ≥ 3:1 on the top bar, else ink (app-ui.js applyPalette)
    "--ui-progress": contrast(t.accent, t.surface) >= 3 ? t.accent : t.text,
    ...Object.fromEntries(TILE_HUES.map((hue, i) => [`--ui-tile-${i + 1}`, mix(t.surface2, hue, theme === "light" ? 0.16 : 0.24)])),
  };
}

/** Theme-dependent effects from kit.css (tints, scrims, shadows, shimmer). Recomputed per [data-theme] subtree. */
const EFFECTS = {
  light: {
    "--ui-tint": "color-mix(in srgb, var(--ui-text) 7%, transparent)",
    "--ui-scrim": "rgb(20 22 24 / .48)",
    "--ui-dim": "rgb(10 12 14 / .14)",
    "--ui-shadow-1": "0 1px 2px rgb(25 25 25 / .06), 0 4px 16px rgb(25 25 25 / .10)",
    "--ui-shadow-2": "0 8px 32px rgb(25 25 25 / .16), 0 2px 6px rgb(25 25 25 / .08)",
    "--ui-shimmer": "rgb(255 255 255 / .62)",
    "color-scheme": "light",
  },
  dark: {
    "--ui-tint": "color-mix(in srgb, var(--ui-text) 10%, transparent)",
    "--ui-scrim": "rgb(0 0 0 / .6)",
    "--ui-dim": "rgb(0 0 0 / .45)",
    "--ui-shadow-1": "0 1px 2px rgb(0 0 0 / .4), 0 4px 16px rgb(0 0 0 / .35)",
    "--ui-shadow-2": "0 8px 32px rgb(0 0 0 / .55), 0 0 0 1px var(--ui-line)",
    "--ui-shimmer": "rgb(255 255 255 / .075)",
    "color-scheme": "dark",
  },
} as const;

function block(selector: string, theme: "light" | "dark"): string {
  const t = paletteById(APP_PALETTE)[theme];
  const lines = [
    ...Object.entries(uiRoles(t, theme)),
    ...Object.entries(EFFECTS[theme]),
    // the --sp-* names (Tailwind @theme in index.css, legacy components)
    ...Object.entries(t).map(([k, v]) => [`--sp-${k}`, v] as const),
  ].map(([k, v]) => `  ${k}: ${v};`);
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

/** The generated stylesheet. [data-theme] works on any element (the /dev/ui kitchen sink nests a dark panel). */
export function appTokensCss(): string {
  return [
    "/* Generated from src/design/palettes.ts by src/design/appTokens.ts (vite.config.ts). Do not edit by hand. */",
    "/* Palette " + APP_PALETTE + " Stainless: light on :root, dark under [data-theme=\"dark\"]. */",
    block(':root,\n[data-theme="light"]', "light"),
    block('[data-theme="dark"]', "dark"),
  ].join("\n");
}
