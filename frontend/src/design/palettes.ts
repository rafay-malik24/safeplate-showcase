/**
 * Phase 1B color system (DDR-011). Ten simple palettes (L1–L3 light-first, added 2026-11-28):
 *   D1–D3 duotones: two colors only, high contrast. "dark" = color A ground + color B ink;
 *         "light" = the inverted version (B ground + A ink). Neutrals are tints of the two colors.
 *   A1–A4 two-plus-accent: two base colors + one accent, still simple and bold.
 * Every token is derived from the base colors and checked for WCAG AA in tests/contrast.spec.ts.
 * Status colors (pass / conditional / fail) are a separate small system that appears only on
 * result badges, always with icon + label, and is kept clearly apart from each brand accent.
 */
import { contrast, mix, mixForContrast } from "./color.ts";
import { STATUS_BY_PALETTE } from "./status.generated.ts";

export type PaletteId = "D1" | "D2" | "D3" | "A1" | "A2" | "A3" | "A4" | "L1" | "L2" | "L3";
export const PALETTE_IDS: PaletteId[] = ["D1", "D2", "D3", "A1", "A2", "A3", "A4", "L1", "L2", "L3"];

export interface Tokens {
  bg: string;
  surface: string;
  surface2: string;
  border: string; // decorative dividers
  borderStrong: string; // control boundaries (≥ 3:1)
  text: string;
  muted: string; // secondary text (≥ 4.5:1 on bg, surface, surface2)
  primary: string;
  onPrimary: string;
  secondary: string;
  onSecondary: string;
  accent: string;
  onAccent: string;
  /** Accent used as text on bg (≥ 4.5:1); equals accent when it passes, else a darker/lighter step. */
  accentText: string;
  /**
   * Large accent areas (full-screen overlays, menus, headers, full-bleed panels): the accent sunk toward
   * the ground so a whole screen never glares. Bright `accent` stays for small fills (buttons, chips,
   * indicators). Rafay, 2026-11-28: a full screen of D1 lime looked "very bright and weird".
   */
  accentGround: string;
  onAccentGround: string;
  pass: string;
  passBg: string;
  passFg: string;
  cond: string;
  condBg: string;
  condFg: string;
  fail: string;
  failBg: string;
  failFg: string;
  focus: string;
}

export interface Palette {
  id: PaletteId;
  kind: "duotone" | "accent";
  name: string;
  mood: string;
  /** Base colors: [A, B] (+ accent for A-palettes). */
  colors: { a: string; b: string; accent?: string };
  /** Which theme is the palette's home (duotones are dark-first: A ground). */
  home: "light" | "dark";
  /** Reference colors that informed it (docs/DESIGN_RESEARCH.md Effects catalog). */
  inspiredBy: string;
  light: Tokens;
  dark: Tokens;
}

/**
 * Status system (DDR-011). Result badges are self-contained light "stickers" in both themes: a
 * light tint, an icon in the solid status color, and a text label (pass = circle-check, conditional
 * = triangle, fail = octagon-x). Status colors appear nowhere else. One set per palette, picked by
 * scripts/status-colors.ts: statuses ≥ 12 OKLab ΔE apart under normal vision and protan/deutan/tritan
 * simulation, and ≥ 15 ΔE from the accent of both themes, so pass never reads as "another accent".
 */
const FALLBACK_STATUS = { pass: "#1D83A4", passBg: "#D7F0FB", passFg: "#235466", cond: "#9D6C2D", condBg: "#F9E8D6", condFg: "#624727", fail: "#90101A", failBg: "#FFE4E1", failFg: "#7A3430" };

const WHITE = "#FFFFFF";

/** Best text color on `bg` among candidates (first that passes `min`, else highest contrast). */
function onColor(bg: string, candidates: string[], min = 4.5) {
  return candidates.find((c) => contrast(c, bg) >= min) ?? [...candidates].sort((x, y) => contrast(y, bg) - contrast(x, bg))[0]!;
}

/** Derives a full token set from a ground and an ink (plus optional accent). */
function derive(id: PaletteId, ground: string, ink: string, accent: string | undefined, theme: "light" | "dark", duotone: boolean): Tokens {
  const surface = duotone ? mix(ground, ink, 0.05) : theme === "light" ? mix(ground, WHITE, 0.55) : mix(ground, ink, 0.06);
  const surface2 = mix(ground, ink, duotone ? 0.11 : 0.09);
  const acc = accent ?? ink;
  const muted = mixForContrast(mix(ink, ground, 0.45), ink, surface2, 4.6);
  const borderStrong = mixForContrast(mix(ground, ink, 0.35), ink, surface2, 3.1);
  const accentText = contrast(acc, ground) >= 4.6 && contrast(acc, surface) >= 4.6 ? acc : mixForContrast(acc, ink, surface2, 4.6);
  const focus = contrast(acc, ground) >= 3.2 && contrast(acc, surface2) >= 3.1 ? acc : ink;
  const accentGround = mix(ground, acc, theme === "dark" ? 0.2 : 0.3);
  const onAccentGround = onColor(accentGround, theme === "dark" ? [acc, ink, WHITE] : [ink, "#0B0B0B", WHITE]);
  const status = STATUS_BY_PALETTE[id] ?? FALLBACK_STATUS;
  return {
    bg: ground,
    surface,
    surface2,
    border: mix(ground, ink, 0.16),
    borderStrong,
    text: ink,
    muted,
    primary: ink,
    onPrimary: ground,
    secondary: surface2,
    onSecondary: ink,
    accent: acc,
    onAccent: onColor(acc, [ink, ground, WHITE, "#0B0B0B"]),
    accentText,
    accentGround,
    onAccentGround,
    ...status,
    focus,
  };
}

function duotone(id: PaletteId, name: string, mood: string, a: string, b: string, inspiredBy: string): Palette {
  return { id, kind: "duotone", name, mood, colors: { a, b }, home: "dark", inspiredBy, dark: derive(id, a, b, undefined, "dark", true), light: derive(id, b, a, undefined, "light", true) };
}

function accented(id: PaletteId, name: string, mood: string, light: string, dark: string, accent: string, accentDark: string, home: "light" | "dark", inspiredBy: string): Palette {
  return { id, kind: "accent", name, mood, colors: { a: light, b: dark, accent }, home, inspiredBy, light: derive(id, light, dark, accent, "light", false), dark: derive(id, dark, light, accentDark, "dark", false) };
}

export const PALETTES: Palette[] = [
  duotone("D1", "Night Market", "Near-black and electric lime: loud, nocturnal, confident.", "#0D0E0B", "#CCF25C",
    "Kind 50 (deep forest #0b291a + lime #ccf88e), Opal Tadpole (black + one yellow)"),
  duotone("D2", "Cobalt Press", "Cobalt ink on newsprint: civic, printed, unmistakable.", "#1228C9", "#F4F0E6",
    "Apartments Comparison (deep cobalt #001CA1 on white), La boîte à slides (one saturated blue-violet)"),
  duotone("D3", "Oxblood", "Oxblood and peach: warm, dining-room, a little dramatic.", "#3A0C15", "#F7C9A2",
    "BEINGS (near-black brown #1b0800 + peach #f6c9a1), Agrumea Farm (burgundy #762530 on cream)"),
  accented("A1", "Stainless", "Kitchen steel and graphite with a hot-orange signal.", "#E8EAE6", "#141618", "#FF5F1F", "#FF7A45", "light",
    "Grab&Go (orange #ff5f00 on sand), Workcation (marker red #F85540), Butter (ink #0f0f0f on #fafafa)"),
  accented("A2", "Back Bay", "Cream and espresso with an electric-blue signal.", "#F3ECDF", "#23170F", "#2A43FF", "#8C9BFF", "light",
    "Delta Cafés (espresso #2b1b14 / sand), Odyssee Clinic (cream #fffcf8), Apartments Comparison (cobalt)"),
  accented("A3", "Harbor Night", "Deep harbor teal and sea-glass with a periwinkle signal (dark-first).", "#D5E6DF", "#0A1F22", "#5A3FD8", "#B4A6FF", "dark",
    "Polpharma (teal #005453), La boîte à slides (violet #6630ff), Emotion Agency (lavender). A yellow accent was rejected: it collides with the conditional status."),
  accented("A4", "Pistachio", "Pistachio and plum with a rose signal.", "#E3ECCB", "#2B1030", "#D6336C", "#FF7AA2", "light",
    "Kind 50 (cream #fef7e9 + soft greens), Emotion Agency (lavender ground, deep ink #2a1647)"),
  // Light-first palettes (Rafay, 2026-11-28: "a few lighter color palettes … most of these are very dark").
  accented("L1", "Daylight Market", "Night Market in daylight: soft white, near-black ink, lime as the signal.", "#F4F6EE", "#0D0E0B", "#CCF25C", "#CCF25C", "light",
    "D1 Night Market (its light sibling); Kind 50 (cream + forest + lime), Butter (ink #0f0f0f on #fafafa)"),
  accented("L2", "Garden Ledger", "Cream paper and forest ink with a fresh green signal.", "#FBF8F0", "#10291C", "#B9E769", "#CCF88E", "light",
    "Kind 50 (deep forest #0b291a + lime #ccf88e on cream #fef7e9), Agrumea Farm (warm cream ground)"),
  accented("L3", "Civic White", "Clean white and graphite with a cobalt signal: plain, public, easy to read.", "#FAFAF8", "#14171C", "#2F54EB", "#8EA2FF", "light",
    "Apartments Comparison (cobalt on white), Butter (#fafafa + #0f0f0f), Opal Tadpole (restraint)"),
];

export const paletteById = (id: PaletteId) => PALETTES.find((p) => p.id === id) ?? PALETTES[0]!;

/** [foreground, background, minimum ratio, label]. 4.5 = text, 3 = UI components/graphics. */
export const CONTRAST_PAIRS: [keyof Tokens, keyof Tokens, number, string][] = [
  ["text", "bg", 4.5, "Text / background"],
  ["text", "surface", 4.5, "Text / surface"],
  ["text", "surface2", 4.5, "Text / surface 2"],
  ["muted", "bg", 4.5, "Muted / background"],
  ["muted", "surface", 4.5, "Muted / surface"],
  ["muted", "surface2", 4.5, "Muted / surface 2"],
  ["accentText", "bg", 4.5, "Accent text / background"],
  ["accentText", "surface", 4.5, "Accent text / surface"],
  ["onPrimary", "primary", 4.5, "On-primary / primary"],
  ["onSecondary", "secondary", 4.5, "On-secondary / secondary"],
  ["onAccent", "accent", 4.5, "On-accent / accent"],
  ["onAccentGround", "accentGround", 4.5, "On-accent-ground / accent ground"],
  ["passFg", "passBg", 4.5, "Pass label / pass tint"],
  ["condFg", "condBg", 4.5, "Conditional label / tint"],
  ["failFg", "failBg", 4.5, "Fail label / fail tint"],
  ["borderStrong", "bg", 3, "Control border / background"],
  ["borderStrong", "surface", 3, "Control border / surface"],
  ["focus", "bg", 3, "Focus ring / background"],
  ["focus", "surface", 3, "Focus ring / surface"],
];

/**
 * Status badges sit on their own tint (passBg etc.) with an icon in the solid status color, so the
 * badge never depends on the brand ground. Icon-on-tint pairs are checked too.
 */
export const STATUS_PAIRS: [keyof Tokens, keyof Tokens, number, string][] = [
  ["pass", "passBg", 3, "Pass icon / pass tint"],
  ["cond", "condBg", 3, "Conditional icon / tint"],
  ["fail", "failBg", 3, "Fail icon / fail tint"],
];
