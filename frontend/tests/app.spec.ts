/**
 * App gate (projects app-desktop 1440×900 and app-mobile 390×844): every app route renders its h1 with no
 * console/page errors, axe-core WCAG 2.2 A/AA + best practices = 0 violations, and no sideways scrolling
 * (document and the page's own scroller) at the project width, plus 320 px on the phone project.
 * Then the shell's behaviour: tab cross-fade → focus on the new h1 + title; push / Back restores the page and
 * returns focus; the desktop rail collapse is remembered; the dark preference applies before first paint.
 * Filter routes with APP_ROUTES="/,/search".
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ALL = [
  "/", "/nearby", "/search", "/choose", "/r/L-282342", "/chains/1", "/following", "/insights", "/account",
  "/login", "/register", "/privacy", "/about", "/terms", "/admin", "/no-such-page", "/dev/ui",
];
const ONLY = (process.env.APP_ROUTES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const ROUTES = ONLY.length ? ALL.filter((r) => ONLY.includes(r)) : ALL;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return () => errors.filter((e) => !/Download the React DevTools/.test(e));
}

/** finite animations (page transitions, reveals, fades) have finished: axe never reads a half-faded colour */
async function calm(page: Page) {
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // a scroll or state change may start a transition a frame later (the phone's compact bar fading in): settle twice
    for (let i = 0; i < 3; i++) {
      await frame();
      const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity);
      if (!running.length) break;
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
  });
}

/** the visible page: its h1 is there, nothing is loading, no transition is running */
async function settled(page: Page) {
  const top = page.locator("#main .sp-layer:not(.is-parked):not([inert])");
  await expect(top).toHaveCount(1);
  await expect(top.locator(".sp-scroll__content h1").first()).toBeVisible();
  await expect(top.locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await calm(page);
  await page.waitForTimeout(250);
}

async function audit(page: Page, label: string) {
  await calm(page);
  const raw = (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations;
  // WCAG 2.5.8 "equivalent" exception for overlapping map markers (same action in the 44 px list).
  const violations = raw
    .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !String(n.target).includes("leaflet-marker-icon")) } : v))
    .filter((v) => v.nodes.length);
  const report = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
  expect(violations, `${label}\n${report}`).toEqual([]);
}

async function overflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement.scrollWidth - window.innerWidth;
    const sc = document.querySelector<HTMLElement>("#main .sp-layer:not(.is-parked):not([inert]) .sp-scroll");
    return Math.max(doc, sc ? sc.scrollWidth - sc.clientWidth : 0);
  });
}

for (const route of ROUTES) {
  test(`route ${route}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(route);
    await settled(page);
    await audit(page, route);
    expect(await overflow(page), `horizontal overflow at ${route} (px)`).toBeLessThanOrEqual(1);
    expect(await page.locator("h1:visible").count(), "one visible h1").toBe(1);
    expect(errors()).toEqual([]);
  });
}

test("reflow at 320 px: no sideways scrolling on any route", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  await page.setViewportSize({ width: 320, height: 700 });
  for (const route of ROUTES) {
    await page.goto(route);
    await settled(page);
    expect(await overflow(page), `overflow at 320 px on ${route}`).toBeLessThanOrEqual(1);
  }
});

test("tab switch: focus moves to the new h1, the title updates, the tab is current", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await settled(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Search", exact: true }).click();
  await settled(page);
  await expect(page).toHaveTitle("Search · SafePlate Boston");
  await expect(page.locator("h1:focus")).toHaveText("Search");
  await expect(page.locator("[aria-live='polite']").filter({ hasText: "Search · SafePlate Boston" })).toHaveCount(1);
  await expect(nav.getByRole("link", { name: "Search", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Home", exact: true })).not.toHaveAttribute("aria-current", /.*/);
  expect(errors()).toEqual([]);
});

test("push + Back: the page underneath comes back as it was and focus returns to the card", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/dev/ui");
  await settled(page);
  const card = page.locator("#main .sp-layer:not(.is-parked) .uk-card__link", { hasText: "Sample Noodle House" }).first();
  await card.scrollIntoViewIfNeeded();
  const before = await page.locator("#main .sp-layer:not(.is-parked) .sp-scroll").evaluate((el) => el.scrollTop);
  await card.click();
  await settled(page);
  await expect(page).toHaveTitle("Restaurant · SafePlate Boston");
  await expect(page.locator("#main .sp-layer")).toHaveCount(2); // the UI kit page stays mounted underneath
  if (isMobile()) await page.locator("#main .sp-layer:not(.is-parked):not([inert])").getByRole("button", { name: "Back" }).click();
  else await page.goBack();
  await settled(page);
  await expect(page).toHaveTitle("UI kit · SafePlate Boston");
  const after = await page.locator("#main .sp-layer:not(.is-parked) .sp-scroll").evaluate((el) => el.scrollTop);
  expect(Math.abs(after - before)).toBeLessThan(2);
  await expect(page.locator("a:focus")).toHaveText("Sample Noodle House");
  expect(errors()).toEqual([]);
});

test("desktop rail: collapse slides it away, the choice is remembered, Open sidebar brings it back", async ({ page }) => {
  test.skip(isMobile(), "desktop project only");
  await page.goto("/");
  await settled(page);
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.locator(".uk-app")).toHaveClass(/is-rail-collapsed/);
  await expect(page.getByRole("button", { name: "Open sidebar" })).toBeFocused();
  await page.reload();
  await settled(page);
  await expect(page.locator(".uk-app")).toHaveClass(/is-rail-collapsed/);
  await expect(page.locator(".uk-rail")).toBeHidden();
  await audit(page, "/ with the rail collapsed");
  await page.getByRole("button", { name: "Open sidebar" }).click();
  await expect(page.locator(".uk-app")).not.toHaveClass(/is-rail-collapsed/);
  await expect(page.locator(".uk-rail")).toBeVisible();
});

test("dark preference: applied before first paint, and the app passes axe in dark", async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "dark", reduceMotion: false })));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await settled(page);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector(".uk-app")!).backgroundColor);
  expect(bg).toBe("rgb(20, 22, 24)"); // A1 dark ground #141618
  await audit(page, "/ dark");
  expect(errors()).toEqual([]);
});

test("reduced motion: navigation is instant (no page left mid-transition)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await settled(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1, { timeout: 150 });
  await settled(page);
});
