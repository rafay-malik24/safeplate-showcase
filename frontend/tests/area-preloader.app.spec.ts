/**
 * The brand, the first-load preloader (fx 14 Scribble) and the /area location picker (fx 28 Name pop), on the
 * app-desktop (1440×900) and app-mobile (390×844) projects, mock data.
 * - Brand: just the "SafePlate" wordmark ("SafePlate, Home"), no mark, no "Boston".
 * - Preloader: runs with ?preload=1 (aria-hidden, never focused, the app renders underneath, gone in ~2 s), once per
 *   session, never on a route change; skipped by default under webdriver and under reduced motion (OS or the app's
 *   switch); a key or a click skips it (the click never lands on the app); no overlay left behind.
 * - /area: the chip opens it (push), "Your location" first then the 22 neighborhoods A to Z, the current one marked;
 *   choosing one updates the chip and returns; "Your location" with mocked geolocation (located, outside Boston);
 *   keyboard; axe = 0 at 1440 / 390; no sideways scroll at 1920 / 320; reduced motion swaps instantly.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TOP = "#main .sp-layer:not(.is-parked):not([inert])";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";
const HOODS = ["Allston", "Back Bay", "Beacon Hill", "Brighton", "Charlestown", "Chinatown", "Dorchester", "Downtown", "East Boston", "Fenway", "Hyde Park", "Jamaica Plain", "Mattapan", "Mission Hill", "North End", "Roslindale", "Roxbury", "South Boston", "South Boston Waterfront", "South End", "West End", "West Roxbury"];

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return () => errors.filter((e) => !/Download the React DevTools/.test(e));
}

async function calm(page: Page) {
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (let i = 0; i < 3; i++) {
      await frame();
      const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity);
      if (!running.length) break;
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
  });
}

async function settled(page: Page) {
  const top = page.locator(TOP);
  await expect(top).toHaveCount(1);
  await expect(top.locator(".sp-scroll__content h1").first()).toBeVisible();
  await expect(top.locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await calm(page);
  await page.waitForTimeout(250);
}

async function audit(page: Page, label: string) {
  await calm(page);
  const violations = (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations;
  const report = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
  expect(violations, `${label}\n${report}`).toEqual([]);
}

async function overflow(page: Page) {
  return page.evaluate((sel) => {
    const doc = document.documentElement.scrollWidth - window.innerWidth;
    const sc = document.querySelector<HTMLElement>(`${sel} .sp-scroll`);
    return Math.max(doc, sc ? sc.scrollWidth - sc.clientWidth : 0);
  }, TOP);
}

/** records whether the preloader overlay was ever in the DOM (set before any page script runs) */
async function spyPreloader(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __pre: { seen: boolean; at: number; gone: number } };
    w.__pre = { seen: false, at: 0, gone: 0 };
    new MutationObserver(() => {
      const on = !!document.querySelector(".sp-pre");
      if (on && !w.__pre.seen) { w.__pre.seen = true; w.__pre.at = performance.now(); }
      if (!on && w.__pre.seen && !w.__pre.gone) w.__pre.gone = performance.now();
    }).observe(document, { childList: true, subtree: true });
  });
}
const preSpy = (page: Page) => page.evaluate(() => (window as unknown as { __pre: { seen: boolean; at: number; gone: number } }).__pre);

const chip = (page: Page) => page.locator(".uk-loc__btn:visible").first();
const names = (page: Page) => page.locator(`${TOP} .ar-flow .ar-name`);

/* ------------------------------------------------------------------ brand */

test("brand: the wordmark alone, \"SafePlate, Home\", no mark and no \"Boston\"", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await expect(page.locator(".uk-brand__mark, .uk-brand__city")).toHaveCount(0);
  for (const b of await page.locator(".uk-brand").all()) {
    await expect(b).toHaveAttribute("aria-label", "SafePlate, Home");
    expect((await b.textContent())?.trim()).toBe("SafePlate");
  }
  if (!isMobile()) {
    const brand = page.getByRole("link", { name: "SafePlate, Home" });
    await expect(brand).toBeVisible();
    await expect(brand).toHaveText("SafePlate");
  }
});

/* ------------------------------------------------------------------ preloader */

test("preloader: runs with ?preload=1 over a live app, aria-hidden and never focused, then leaves the DOM", async ({ page }) => {
  const errors = watchErrors(page);
  await spyPreloader(page);
  await page.goto("/?preload=1");
  const pre = page.locator(".sp-pre");
  await expect(pre).toBeAttached();
  await expect(pre).toHaveAttribute("aria-hidden", "true");
  expect(await pre.locator("a, button, input, [tabindex]").count()).toBe(0);
  // the app renders (and fetches) underneath from the start
  await expect(page.locator("#sp-app #main")).toBeAttached();
  expect(await page.evaluate(() => !!document.activeElement?.closest(".sp-pre"))).toBe(false);
  // the scribble runs (DrawSVG writes a dash array on the mask stroke)
  await expect.poll(() => page.locator(".sp-pre__stroke").evaluate((p) => (p as SVGPathElement).style.strokeDasharray).catch(() => "gone"), { timeout: 2000 }).not.toBe("");
  await expect(pre).toHaveCount(0, { timeout: 4000 });
  const s = await preSpy(page);
  expect(s.seen).toBe(true);
  const ms = s.gone - s.at;
  expect(ms, `preloader lasted ${Math.round(ms)} ms`).toBeGreaterThan(1500);
  expect(ms, `preloader lasted ${Math.round(ms)} ms`).toBeLessThan(3200);
  await settled(page);
  await audit(page, "/ after the preloader");
  // once per session: a reload doesn't bring it back, nor does a route change
  await page.reload();
  await settled(page);
  expect((await preSpy(page)).seen).toBe(false);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Search", exact: true }).click();
  await settled(page);
  expect((await preSpy(page)).seen).toBe(false);
  expect(errors()).toEqual([]);
});

test("preloader: skipped by default under webdriver", async ({ page }) => {
  await spyPreloader(page);
  await page.goto("/");
  await settled(page);
  await page.waitForTimeout(300);
  expect((await preSpy(page)).seen).toBe(false);
});

test("preloader: skipped under reduced motion (OS setting)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await spyPreloader(page);
  await page.goto("/?preload=1");
  await settled(page);
  expect((await preSpy(page)).seen).toBe(false);
});

test("preloader: skipped under the app's Reduce motion switch", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "system", reduceMotion: true })));
  await spyPreloader(page);
  await page.goto("/?preload=1");
  await settled(page);
  expect((await preSpy(page)).seen).toBe(false);
});

test("preloader: a key press skips it at once; focus carries on as usual", async ({ page }) => {
  await spyPreloader(page);
  await page.goto("/?preload=1");
  await expect(page.locator(".sp-pre")).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(page.locator(".sp-pre")).toHaveCount(0, { timeout: 1000 });
  const s = await preSpy(page);
  expect(s.gone - s.at).toBeLessThan(1400);
  await expect(page.locator(":focus")).toHaveText("Skip to content");
});

test("preloader: a click skips it and never lands on the app underneath", async ({ page }) => {
  await page.goto("/?preload=1");
  await expect(page.locator(".sp-pre")).toBeAttached();
  const vp = page.viewportSize()!;
  if (isMobile()) await page.touchscreen.tap(vp.width / 2, vp.height / 2);
  else await page.mouse.click(vp.width / 2, vp.height / 2);
  await expect(page.locator(".sp-pre")).toHaveCount(0, { timeout: 1500 });
  await expect(page).toHaveURL(/\/\?preload=1$/);
});

/* ------------------------------------------------------------------ /area */

test("area: the chip opens /area; choosing a neighborhood updates the chip and returns", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await settled(page);
  await expect(chip(page)).toContainText("Fenway");
  await chip(page).click();
  await expect(page).toHaveURL(/\/area$/);
  await settled(page);
  await expect(page).toHaveTitle("Choose an area · SafePlate Boston");
  await expect(page.locator(`${TOP} h1`)).toHaveText("Choose an area");
  // "Your location" first, then every neighborhood A to Z; the current one is marked (aria-current + a check, not colour)
  const list = names(page);
  await expect(list).toHaveCount(23);
  expect((await list.allInnerTexts()).map((t) => t.trim())).toEqual(["Your location", ...HOODS]);
  const fenway = page.getByRole("button", { name: "Fenway", exact: true });
  await expect(fenway).toHaveAttribute("aria-current", "true");
  await expect(fenway.locator(".ar-name__check")).toHaveCount(1);
  await expect(page.locator("[aria-current='true'].ar-name")).toHaveCount(1);
  // the readout: the chosen neighborhood's places and its latest inspection (icon + label + date, a link)
  const read = page.locator(`${TOP} .ar-read`);
  await expect(read.locator(".ar-hood")).toContainText("Fenway");
  await expect(read.locator(".ar-count")).toHaveText(/^[\d,]+ places$/);
  await expect(read.locator(".ar-place")).toHaveAttribute("href", /^\/r\//);
  await expect(read.locator(".ar-place .uk-status time")).toHaveCount(1);
  await audit(page, "/area");
  await page.getByRole("button", { name: "Back Bay", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await settled(page);
  await expect(chip(page)).toContainText("Back Bay");
  await chip(page).click();
  await settled(page);
  await expect(page.getByRole("button", { name: "Back Bay", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "Fenway", exact: true })).not.toHaveAttribute("aria-current", /.*/);
  // Back returns without changing anything
  if (isMobile()) await page.locator(TOP).getByRole("button", { name: "Back" }).first().click();
  else await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await settled(page);
  await expect(chip(page)).toContainText("Back Bay");
  expect(errors()).toEqual([]);
});

test("area: pointing at or focusing a name pops its photos and fills the readout", async ({ page }) => {
  await page.goto("/area");
  await settled(page);
  const allston = page.getByRole("button", { name: "Allston", exact: true });
  if (isMobile()) await allston.focus();
  else await allston.hover();
  await expect(page.locator(`${TOP} .ar-read .ar-hood`)).toContainText("Allston");
  const ph = page.locator(`${TOP} .ar-item`).nth(1).locator(".ar-ph");
  await expect(ph).toHaveCount(2);
  await expect(ph.first()).toHaveAttribute("aria-hidden", "true");
  await expect(ph.first().locator("img")).toHaveAttribute("alt", "");
  await expect.poll(() => ph.evaluateAll((els) => els.map((e) => getComputedStyle(e).visibility).join())).toBe("visible,visible");
  // the previous name's photos tucked away
  const fenwayPh = page.locator(`${TOP} .ar-item`).nth(HOODS.indexOf("Fenway") + 1).locator(".ar-ph").first();
  await expect.poll(() => fenwayPh.evaluate((e) => getComputedStyle(e).visibility)).toBe("hidden");
  await audit(page, "/area with photos out");
});

test("area: pointing at every name never resizes, re-wraps or shifts the block (1440 / 1920)", async ({ page }) => {
  test.skip(isMobile(), "desktop project only");
  for (const [width, height] of [[1440, 900], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/area");
    await settled(page);
    // every name's box relative to the block, and the type size
    const snap = () => page.locator(`${TOP} .ar-flow`).evaluate((ul) => {
      const o = ul.getBoundingClientRect();
      return [getComputedStyle(ul).fontSize, ...Array.from(ul.querySelectorAll(".ar-name"), (e) => {
        const r = e.getBoundingClientRect();
        return `${Math.round(r.x - o.x)},${Math.round(r.y - o.y)},${Math.round(r.width)},${Math.round(r.height)},${getComputedStyle(e).fontSize}`;
      })];
    });
    const base = await snap();
    const list = names(page);
    const n = await list.count();
    for (let i = 0; i < n; i++) {
      await list.nth(i).hover();
      // a late font load re-runs the fit: whichever name is pointed (and however tall the readout), it lands the same
      await page.evaluate(() => document.fonts.dispatchEvent(new Event("loadingdone")));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      expect(await snap(), `after pointing at name ${i} at ${width} px`).toEqual(base);
    }
  }
});

test.describe("area: your location (granted)", () => {
  test.use({ geolocation: { latitude: 42.3601, longitude: -71.0589 }, permissions: ["geolocation"] });
  test("asks once, returns once located; the chip says Your location", async ({ page }) => {
    await page.goto("/");
    await settled(page);
    await chip(page).click();
    await settled(page);
    await expect(page.locator(`${TOP} .ar-status[role='status']`)).toHaveCount(1);
    await page.getByRole("button", { name: "Your location", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await settled(page);
    await expect(chip(page)).toContainText("Your location");
    await chip(page).click();
    await settled(page);
    await expect(page.getByRole("button", { name: "Your location", exact: true })).toHaveAttribute("aria-current", "true");
  });
});

test.describe("area: your location (outside Boston)", () => {
  test.use({ geolocation: { latitude: 40.7128, longitude: -74.006 }, permissions: ["geolocation"] });
  test("stays and says the calm fallback", async ({ page }) => {
    await page.goto("/area");
    await settled(page);
    await page.getByRole("button", { name: "Your location", exact: true }).click();
    await expect(page.locator(`${TOP} .ar-status`)).toHaveText(/outside Boston/);
    await expect(page).toHaveURL(/\/area$/);
    await expect(page.getByRole("button", { name: "Fenway", exact: true })).toHaveAttribute("aria-current", "true");
  });
});

test("area: keyboard: Tab walks the names (the readout follows), Enter chooses", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await chip(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/area$/);
  await settled(page);
  await expect(page.locator("h1:focus")).toHaveText("Choose an area");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveText("Your location");
  await expect(page.locator(`${TOP} .ar-read .ar-hood`)).toContainText("Your location");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const focused = page.locator(":focus");
  await expect(focused).toHaveText("Back Bay");
  expect(await focused.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  await expect(page.locator(`${TOP} .ar-read .ar-hood`)).toContainText("Back Bay");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/$/);
  await settled(page);
  await expect(chip(page)).toContainText("Back Bay");
});

test("area: axe at the project width and no sideways scroll at 1920 / 320", async ({ page }) => {
  await page.goto("/area");
  await settled(page);
  await audit(page, `/area at ${page.viewportSize()!.width}`);
  for (const width of isMobile() ? [390, 320] : [1440, 1920]) {
    await page.setViewportSize({ width, height: isMobile() ? 700 : 1080 });
    await page.waitForTimeout(200);
    expect(await overflow(page), `overflow at ${width} px`).toBeLessThanOrEqual(1);
    // the longest name, shown with its photos
    await page.getByRole("button", { name: "South Boston Waterfront", exact: true }).focus();
    await page.waitForTimeout(700);
    expect(await overflow(page), `overflow at ${width} px with photos out`).toBeLessThanOrEqual(1);
    const box = await page.getByRole("button", { name: "South Boston Waterfront", exact: true }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});

test("area: reduced motion swaps the photos instantly", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/area");
  await settled(page);
  await page.getByRole("button", { name: "North End", exact: true }).focus();
  const ph = page.locator(`${TOP} .ar-item`).nth(HOODS.indexOf("North End") + 1).locator(".ar-ph").first();
  // no tween: visible at full size on the next frame
  const st = await ph.evaluate((e) => new Promise<string>((r) => requestAnimationFrame(() => { const cs = getComputedStyle(e); r(`${cs.visibility} ${cs.opacity} ${cs.transform}`); })));
  expect(st).toMatch(/^visible 1 matrix\(0\.99/);
});
