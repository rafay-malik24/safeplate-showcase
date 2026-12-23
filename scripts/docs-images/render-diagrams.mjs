/**
 * Renders the C4 diagrams in docs/images/src/*.html (c4.js + c4.css) to PNGs in docs/images/, white background,
 * at 2x (or less, so no PNG is wider than 2400 px).
 * Prints any overlap or overflow the renderer finds (window.C4_PROBLEMS); exits 1 if there are some.
 *   node scripts/docs-images/render-diagrams.mjs [name ...]      e.g. c1-context c3-database
 */
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { OUT, SRC, fileUrl, launch } from "./lib.mjs";

const only = process.argv.slice(2);
const names = readdirSync(SRC)
  .filter((f) => /^c\d.*\.html$/.test(f))
  .map((f) => f.replace(/\.html$/, ""))
  .filter((n) => only.length === 0 || only.includes(n));

const browser = await launch();
let bad = 0;
for (const name of names) {
  const url = fileUrl(resolve(SRC, name + ".html"));
  // measure at 1x, then render at the scale that keeps the PNG at most 2400 px wide
  const probe = await browser.newPage();
  await probe.goto(url);
  const w = await probe.evaluate(() => document.getElementById("diagram").offsetWidth);
  const h = await probe.evaluate(() => document.getElementById("diagram").offsetHeight);
  await probe.close();
  const scale = Math.min(2, 2400 / w);
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const problems = await page.evaluate(() => window.C4_PROBLEMS ?? ["render did not finish"]);
  await page.locator("#diagram").screenshot({ path: resolve(OUT, name + ".png") });
  const all = [...errors, ...problems];
  bad += all.length;
  console.log(`${name}.png ${Math.round(w * scale)}x${Math.round(h * scale)}${all.length ? "" : " ok"}`);
  for (const p of all) console.log("  - " + p);
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
