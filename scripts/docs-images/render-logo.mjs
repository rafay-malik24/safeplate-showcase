/**
 * The README logo: the favicon's plate-with-tick mark (frontend/public/favicon.svg) + the "SafePlate" wordmark in
 * Geologica 700. Writes, into docs/images/:
 *   safeplate-logo.svg / .png            navy wordmark, for light backgrounds
 *   safeplate-logo-dark.svg / .png       cream wordmark, for dark backgrounds (README <picture> source)
 * The SVGs embed the Latin Geologica subset (SIL OFL) with a system-font fallback; the PNGs are the SVGs rendered
 * at 2x by Chromium with a transparent background.
 *   node scripts/docs-images/render-logo.mjs
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CREAM, NAVY, OUT, geologicaDataUrl, launch } from "./lib.mjs";

const H = 80; // CSS px; the PNG is 2x
const MARK = 72;
const PAD = 4;
const GAP = 16;
const SIZE = 46;
const WORD = "SafePlate";
const FAMILY = "'Geologica', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const font = geologicaDataUrl();
const fontFace = `@font-face{font-family:'Geologica';font-weight:100 900;font-display:block;src:url(${font}) format('woff2');}`;

/** the favicon, scaled from its 64-unit viewBox into a MARK-px square at (PAD, PAD) */
const mark = () => {
  const s = MARK / 64;
  return `<g transform="translate(${PAD} ${PAD}) scale(${s})">
    <circle cx="32" cy="32" r="28" fill="${CREAM}" stroke="${NAVY}" stroke-width="4"/>
    <circle cx="32" cy="32" r="17" fill="none" stroke="${NAVY}" stroke-width="3" opacity=".35"/>
    <path d="M22 33l7 7 13-15" fill="none" stroke="${NAVY}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;
};

const svg = ({ width, baseline, color }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" role="img" aria-label="SafePlate">
  <title>SafePlate</title>
  <style>${fontFace}</style>
  ${mark()}
  <text x="${PAD + MARK + GAP}" y="${baseline}" fill="${color}" font-family="${FAMILY.replace(/"/g, "'")}" font-size="${SIZE}" font-weight="700" letter-spacing="-0.5">${WORD}</text>
</svg>
`;

const browser = await launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });

// 1. measure the wordmark in the real font
await page.setContent(`<style>${fontFace}</style><canvas></canvas>`);
const m = await page.evaluate(
  async ({ size, word }) => {
    await document.fonts.load(`700 ${size}px Geologica`);
    const ctx = document.querySelector("canvas").getContext("2d");
    ctx.font = `700 ${size}px Geologica`;
    ctx.letterSpacing = "-0.5px";
    const t = ctx.measureText(word);
    const cap = ctx.measureText("S");
    return { width: t.width, right: t.actualBoundingBoxRight, cap: cap.actualBoundingBoxAscent, ok: document.fonts.check(`700 ${size}px Geologica`) };
  },
  { size: SIZE, word: WORD },
);
if (!m.ok) throw new Error("Geologica did not load");

// cap height centred on the mark's centre; width = text ink + a little air
const baseline = Math.round((H / 2 + m.cap / 2) * 10) / 10;
const width = Math.ceil(PAD + MARK + GAP + Math.max(m.width, m.right) + PAD + 2);

// 2. write and render both colour variants
for (const v of [
  { name: "safeplate-logo", color: NAVY },
  { name: "safeplate-logo-dark", color: CREAM },
]) {
  const out = svg({ width, baseline, color: v.color });
  writeFileSync(resolve(OUT, v.name + ".svg"), out);
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${out}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(100);
  await page.locator("svg").screenshot({ path: resolve(OUT, v.name + ".png"), omitBackground: true });
  console.log(`${v.name}: ${width * 2}x${H * 2}`);
}

await browser.close();
