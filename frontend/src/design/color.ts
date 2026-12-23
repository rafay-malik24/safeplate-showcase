/**
 * Color math for the design system: WCAG 2.x contrast, color-vision-deficiency (CVD) simulation,
 * and OKLab distance. Used by palette cards (live numbers) and tests/contrast.spec.ts (gate).
 */

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const toSrgb = (l: number) => {
  const c = Math.min(1, Math.max(0, l));
  return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
};

const linearRgb = (hex: string): RGB => hexToRgb(hex).map(toLinear) as RGB;

/** WCAG 2.x relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = linearRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio, 1–21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// Machado, Oliveira & Fernandes (2009), severity 1.0, applied in linear RGB.
const CVD: Record<CvdType, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
export type CvdType = "protanopia" | "deuteranopia" | "tritanopia";
export const CVD_TYPES: CvdType[] = ["protanopia", "deuteranopia", "tritanopia"];

export function simulateCvd(hex: string, type: CvdType): string {
  const rgb = linearRgb(hex);
  const out = CVD[type].map((row) => row[0]! * rgb[0] + row[1]! * rgb[1] + row[2]! * rgb[2]);
  return "#" + out.map((v) => toSrgb(v).toString(16).padStart(2, "0")).join("");
}

function oklab(hex: string): RGB {
  const [r, g, b] = linearRgb(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Euclidean distance in OKLab (×100 for readability; ~2 = just noticeable). */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = oklab(a);
  const [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100;
}

/** Smallest pairwise distance among status colors under normal vision and each CVD type. */
export function statusSeparation(colors: string[]): Record<"normal" | CvdType, number> {
  const minPair = (cs: string[]) => {
    let min = Infinity;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) min = Math.min(min, deltaE(cs[i]!, cs[j]!));
    return min;
  };
  return {
    normal: minPair(colors),
    protanopia: minPair(colors.map((c) => simulateCvd(c, "protanopia"))),
    deuteranopia: minPair(colors.map((c) => simulateCvd(c, "deuteranopia"))),
    tritanopia: minPair(colors.map((c) => simulateCvd(c, "tritanopia"))),
  };
}

/** sRGB mix: t = 0 → a, t = 1 → b. */
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i]! - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * Smallest mix of `from` toward `toward` that reaches `min` contrast against `bg`
 * (e.g. a muted text tint that still passes 4.5:1). Returns `toward` if nothing lighter passes.
 */
export function mixForContrast(from: string, toward: string, bg: string, min: number): string {
  for (let t = 0; t <= 1.0001; t += 0.01) {
    const c = mix(from, toward, t);
    if (contrast(c, bg) >= min) return c;
  }
  return toward;
}
