/**
 * Shared helpers for the README image scripts in scripts/docs-images/.
 * Playwright comes from the workspace install (@playwright/test, hoisted to the root node_modules).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const OUT = resolve(ROOT, "docs/images");
export const SRC = resolve(OUT, "src");
export const fileUrl = (p) => pathToFileURL(p).href;

/** Geologica (variable weight axis, Latin subset): the app's font, SIL OFL. */
export const GEOLOGICA_WOFF2 = resolve(ROOT, "node_modules/@fontsource-variable/geologica/files/geologica-latin-wght-normal.woff2");
export const geologicaDataUrl = () => "data:font/woff2;base64," + readFileSync(GEOLOGICA_WOFF2).toString("base64");

export const NAVY = "#1B2A3A";
export const CREAM = "#F4F1EA";

export const launch = () => chromium.launch();

/** Re-encodes a PNG buffer as WebP inside Chromium (no image tooling needed). Returns a Buffer. */
export async function pngToWebp(page, png, quality = 0.86) {
  const b64 = await page.evaluate(
    async ({ src, q }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d").drawImage(img, 0, 0);
      return c.toDataURL("image/webp", q).split(",")[1];
    },
    { src: "data:image/png;base64," + png.toString("base64"), q: quality },
  );
  return Buffer.from(b64, "base64");
}
