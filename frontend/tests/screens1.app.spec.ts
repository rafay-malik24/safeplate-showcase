/**
 * Screens 1 gate (projects app-desktop 1440×900 and app-mobile 390×844): Home, Nearby and the Help me choose
 * re-rank finder. Per route: h1, no console / page errors, axe WCAG 2.2 A/AA + best practices = 0 violations (light
 * and dark), no sideways scrolling at the project width and at 320 px. Then the behaviour: the finder re-ranks
 * (DOM order = rank order changes after an answer, "N matches" in its polite live region; instant under reduced
 * motion), and Nearby's photo list is the map's text equivalent (one card per pin, pins aria-hidden).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ROUTES = ["/", "/nearby", "/choose"];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";

test.beforeEach(async ({ page }) => {
  // no real OSM tile requests from tests
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return () => errors.filter((e) => !/Download the React DevTools/.test(e));
}

const top = (page: Page) => page.locator("#main .sp-layer:not(.is-parked):not([inert])");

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

async function settled(page: Page) {
  await expect(top(page)).toHaveCount(1);
  await expect(top(page).locator(".sp-scroll__content h1").first()).toBeAttached();
  await expect(top(page).locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await calm(page);
  await page.waitForTimeout(400);
}

async function audit(page: Page, label: string) {
  await calm(page);
  const raw = (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations;
  // WCAG 2.5.8 "equivalent" exception for overlapping map markers (the same action is in the 44 px list)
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

const tileOrder = (page: Page) => top(page).locator(".rr-tile").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.zoomOrigin).join(","));

for (const theme of ["light", "dark"] as const) {
  for (const route of ROUTES) {
    test(`${route} (${theme}): h1, axe, no errors, no sideways scroll`, async ({ page }) => {
      if (theme === "dark") await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "dark", reduceMotion: false })));
      const errors = watchErrors(page);
      await page.goto(route);
      await settled(page);
      await audit(page, `${route} ${theme}`);
      expect(await overflow(page), `horizontal overflow at ${route} (px)`).toBeLessThanOrEqual(1);
      expect(await top(page).locator("h1").count(), "one h1").toBe(1);
      expect(errors()).toEqual([]);
    });
  }
}

test("reflow at 320 px: Home, Nearby, Help me choose", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  await page.setViewportSize({ width: 320, height: 700 });
  for (const route of ROUTES) {
    await page.goto(route);
    await settled(page);
    expect(await overflow(page), `overflow at 320 px on ${route}`).toBeLessThanOrEqual(1);
    if (route === "/choose") {
      // every plate and the card stay inside the field
      const out = await top(page).locator(".rr-stage").evaluate((stage) => {
        const s = stage.getBoundingClientRect();
        return [...stage.querySelectorAll(".rr-card, .rr-plate")].filter((el) => { const r = el.getBoundingClientRect(); return r.left < s.left - 1 || r.right > s.right + 1; }).length;
      });
      expect(out, "plates / card outside the field at 320 px").toBe(0);
    }
  }
});

test("finder: an answer re-ranks the field (DOM order = rank order) and announces the matches", async ({ page }) => {
  await page.goto("/choose");
  await settled(page);
  const field = top(page).locator(".rr-field");
  await expect(field.locator(".rr-tile")).toHaveCount(26);
  const before = await tileOrder(page);
  await expect(top(page).locator(".rr-count")).toHaveText("26 places nearby");
  await expect(top(page).locator(".rr-count")).toHaveAttribute("aria-live", "polite");

  // step 1: the walk slider answers on commit (keyboard step 15 → 10 min)
  const range = top(page).getByRole("slider", { name: "How far will you walk?" });
  await range.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(top(page).locator(".rr-count")).toHaveText(/\d+ match(es)?$/);
  const afterWalk = await tileOrder(page);
  expect(afterWalk).not.toBe(before);
  await expect(top(page).locator(".rr-foot")).toContainText("Up to 10 min");

  // the best match is first in the DOM and reads as such
  await expect(field.locator(".rr-tile").first().locator("a > .sr-only")).toContainText(/^1\. .+ Matches every answer\./);

  // step 3 (Yes): the card moves on with Next, and the field re-ranks again
  await top(page).getByRole("button", { name: "Next question" }).click();
  await expect(top(page).getByText("Step 2 of 4")).toBeVisible();
  await top(page).getByRole("button", { name: "Next question" }).click();
  await expect(top(page).getByText("Step 3 of 4")).toBeVisible();
  await top(page).getByRole("button", { name: "Yes" }).click();
  await expect(top(page).getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => tileOrder(page)).not.toBe(afterWalk);

  // full matches show their name + dated result once the plates land
  await expect(field.locator('.rr-tile[data-level="match"] .rr-cap').first()).toBeVisible({ timeout: 4000 });
  await page.waitForTimeout(1200); // the glide (290 ms + 1000 ms) has landed
  await audit(page, "finder, ranked cloud");

  // a plate opens the Restaurant page
  const first = field.locator(".rr-tile").first();
  const id = await first.getAttribute("data-zoom-origin");
  await first.locator("a").click();
  await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
});

test("finder: reduced motion re-orders instantly", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "light", reduceMotion: true })));
  await page.goto("/choose");
  await settled(page);
  const before = await tileOrder(page);
  await top(page).getByRole("button", { name: "Next question" }).click();
  await top(page).getByRole("button", { name: "Next question" }).click();
  await top(page).getByRole("button", { name: "Yes" }).click();
  // no glide: right after the answer every plate already sits at its slot (no Flip transform on any tile)
  const moving = await top(page).locator(".rr-tile").evaluateAll((els) => els.filter((e) => { const t = getComputedStyle(e).transform; return t !== "none" && t !== "matrix(1, 0, 0, 1, 0, 0)"; }).length);
  expect(moving).toBe(0);
  expect(await tileOrder(page)).not.toBe(before);
});

test("nearby: the photo list is the map's text equivalent (a card for every pin)", async ({ page }) => {
  await page.goto("/nearby");
  await settled(page);
  const cards = top(page).locator(".nb-card");
  const pins = top(page).locator(".leaflet-marker-icon.nb-marker");
  await expect(pins.first()).toBeAttached();
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  await expect(pins).toHaveCount(n);
  // pins are pointer shortcuts only (aria-hidden), the list carries the same places
  expect(await pins.evaluateAll((els) => els.every((e) => e.getAttribute("aria-hidden") === "true"))).toBe(true);
  const listIds = await cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.zoomOrigin).sort().join(","));
  const pinIds = await pins.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id).sort().join(","));
  expect(pinIds).toBe(listIds);
  // the attribution stays visible
  await expect(top(page).locator(".leaflet-control-attribution")).toContainText("OpenStreetMap");

  // a wider radius brings more kitchens, still one card per pin
  await top(page).getByRole("button", { name: "One mile" }).click();
  await expect.poll(() => cards.count()).toBeGreaterThan(n);
  await expect(pins).toHaveCount(await cards.count());

  // selecting a card: desktop lands the info card on the map; the phone opens the store sheet (modal)
  await cards.nth(1).locator("button").click();
  if (isMobile()) {
    const dlg = page.getByRole("dialog");
    await expect(dlg).toBeVisible();
    await audit(page, "nearby store sheet");
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    await expect(cards.nth(1).locator("button")).toBeFocused();
  } else {
    const info = top(page).locator(".nb-info");
    await expect(info).toBeVisible();
    await audit(page, "nearby info card");
    await info.getByRole("button", { name: "Open full record" }).click();
    await expect(page).toHaveURL(/\/r\/L-/);
  }
});

test("home: chips filter the rows, the count is shown, Help me choose opens the finder", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  const count = top(page).locator(".ha-count");
  await expect(count).toContainText("places near you");
  await top(page).getByRole("button", { name: "Pass only" }).click();
  await expect(count).toContainText("match");
  await expect(top(page).getByRole("button", { name: "Pass only" })).toHaveAttribute("aria-pressed", "true");
  // Filters opens in place (bottom sheet on the phone, right panel on desktop)
  await top(page).getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Show \d+ places?$/ })).toBeVisible();
  await audit(page, "home filters sheet");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  // every card shows the last-three inspection slots
  const firstCard = top(page).locator(".ha-rows .uk-card").first();
  await expect(firstCard.locator(".uk-slots")).toBeVisible();
  await top(page).getByRole("link", { name: /Start/ }).click();
  await expect(page).toHaveURL(/\/choose$/);
  await expect(top(page).locator("h1")).toHaveText("Help me choose");
});
