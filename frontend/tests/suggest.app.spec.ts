/**
 * Search suggestions (components/SearchCombobox) and the "similar names" note, on the mock data (projects app-desktop
 * 1440×900 and app-mobile 390×844): one letter offers a plain search, two bring places (name, neighborhood, distance,
 * dated result), cuisines and neighborhoods; the count is announced politely; the ARIA 1.2 combobox works by keyboard
 * (Down / Up / Enter / Escape, Tab moves on) and a pick opens the place or applies the cuisine / neighborhood filter;
 * the open list passes axe; the desktop top bar has the same suggestions on every page; recents are shared; reduced
 * motion stills the dropdown. A search with no exact match shows one calm line ("Showing similar names").
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TOP = "#main .sp-layer:not(.is-parked):not([inert])";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const isMobile = () => test.info().project.name === "app-mobile";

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
  await expect(top.locator(".sp-scroll__content h1").first()).toBeAttached();
  await expect(top.locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await expect(top.locator("[aria-busy='true']")).toHaveCount(0);
  await calm(page);
  await page.waitForTimeout(200);
}

async function audit(page: Page, label: string) {
  await calm(page);
  const violations = (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations;
  const report = violations.map((v) => `${v.id}: ${v.help}\n    ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
  expect(violations, `${label}\n${report}`).toEqual([]);
}

const field = (page: Page) => page.locator(TOP).getByRole("combobox", { name: "Search restaurants, cuisines, neighborhoods" });
const list = (page: Page) => page.getByRole("listbox", { name: "Search suggestions" });

test("suggestions: one letter offers a plain search; two bring places with their dated result and distance; Down + Enter opens a place", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/search");
  await settled(page);
  const input = field(page);
  await input.click();
  await input.fill("h");
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(list(page).getByRole("option").first()).toHaveText("Search for “h”");
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(input).toHaveAttribute("aria-controls", (await list(page).getAttribute("id"))!);

  await input.fill("harb");
  const places = list(page).getByRole("group", { name: "Places" }).getByRole("option");
  await expect(places.first()).toContainText(/^Harbor /);
  await expect(places.first()).toContainText(/ · \d+(\.\d)? mi/); // neighborhood · distance from the chosen point
  await expect(places.first().locator(".uk-status time")).toHaveCount(1); // the dated result sticker
  const n = await list(page).getByRole("option").count();
  await expect(page.locator("[aria-live='polite']").filter({ hasText: `${n - 1} suggestions for “harb”` })).toHaveCount(1);

  // Down: "Search for", Down: the first place (aria-activedescendant + aria-selected), Enter opens it
  await page.keyboard.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", (await list(page).getByRole("option").first().getAttribute("id"))!);
  await page.keyboard.press("ArrowDown");
  const pick = places.first();
  await expect(pick).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute("aria-activedescendant", (await pick.getAttribute("id"))!);
  const name = (await pick.locator(".sx-main").textContent())!.trim();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/r\/L-\d+$/);
  await settled(page);
  await expect(page.locator(`${TOP} h1`)).toHaveText(name);
  expect(errors()).toEqual([]);
});

test("suggestions: choosing a cuisine applies that cuisine group's filter; a neighborhood applies its filter", async ({ page }) => {
  await page.goto("/search?result=fail");
  await settled(page);
  const input = field(page);
  await input.click();
  await input.fill("bak");
  const cuisine = list(page).getByRole("group", { name: "Cuisines" }).getByRole("option").first();
  await expect(cuisine).toContainText(/^Bakery · \d+ places/);
  // by keyboard: Up wraps to the last option, which is the cuisine (no neighborhood starts with "bak")
  await page.keyboard.press("ArrowUp");
  await expect(cuisine).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?cuisine=bakery$/); // a fresh search: other filters and the text cleared
  await expect(page.locator(TOP).getByRole("button", { name: /^Cuisine filter: Bakery/ })).toBeVisible();
  await expect(input).toHaveValue("");

  await input.click();
  await input.fill("end");
  const hood = list(page).getByRole("group", { name: "Neighborhoods" }).getByRole("option").filter({ hasText: "South End" });
  await expect(hood).toContainText(/South End · \d+ places/);
  await hood.click();
  await expect(page).toHaveURL(/\/search\?hood=south-end$/);
  await expect(page.locator(TOP).getByRole("button", { name: /^Neighborhood filter: South End/ })).toBeVisible();
});

test("suggestions: Escape closes and then clears, Tab moves on, a click outside closes; the open list passes axe", async ({ page }) => {
  await page.goto("/search");
  await settled(page);
  const input = field(page);
  await input.click();
  await input.fill("harbor");
  await expect(list(page).getByRole("group", { name: "Places" }).getByRole("option").first()).toBeVisible();
  await audit(page, "/search with suggestions open");
  // every option is a 44 px target
  const heights = await list(page).getByRole("option").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);

  await page.keyboard.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("harbor");
  await page.keyboard.press("ArrowDown"); // opens again
  await expect(input).toHaveAttribute("aria-expanded", "true");

  // Tab moves on (never trapped): after the field's own buttons, focus leaves and the list closes
  for (let i = 0; i < 4 && (await input.getAttribute("aria-expanded")) === "true"; i++) await page.keyboard.press("Tab");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).not.toBeFocused();

  // a click outside closes
  await input.click();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await page.locator(`${TOP} h1`).click({ force: true });
  await expect(input).toHaveAttribute("aria-expanded", "false");

  // focus opens it again; Escape closes it, and Escape on the closed field clears the text
  await input.focus();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).toHaveValue("harbor");
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("");
});

test("suggestions: the top bar has them on every page, and recent searches are shared with Search", async ({ page }) => {
  test.skip(isMobile(), "desktop top bar");
  await page.goto("/");
  await settled(page);
  const top = page.getByRole("search", { name: "Site search" }).getByRole("combobox");
  await top.click();
  await top.fill("end");
  const opt = page.getByRole("listbox", { name: "Search suggestions" }).getByRole("option").filter({ hasText: "North End" });
  await expect(opt).toBeVisible();
  await audit(page, "/ with the top bar's suggestions open");
  await opt.click();
  await expect(page).toHaveURL(/\/search\?hood=north-end$/);
  await settled(page);
  await expect(page.locator(TOP).getByRole("button", { name: /^Neighborhood filter: North End/ })).toBeVisible();
  // the page's own field lists it as a recent search
  const input = field(page);
  await input.click();
  await expect(list(page).getByRole("group", { name: "Recent searches" })).toContainText("North End");
  await expect(page.locator("[aria-live='polite']").filter({ hasText: /recent search/ })).toHaveCount(1);
});

test("suggestions: reduced motion stills the dropdown", async ({ page }) => {
  test.skip(isMobile(), "the phone's list is inline (no motion)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/search");
  await settled(page);
  const input = field(page);
  await input.click();
  await input.fill("harb");
  const pop = page.locator(`${TOP} .sx-pop`);
  await expect(pop).toBeVisible();
  expect(await pop.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

test("similar: a close spelling or a partial match shows one calm line above the results; an exact match doesn't", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/search?q=larkspor");
  await settled(page);
  const note = page.locator(`${TOP} .sr-similar`);
  await expect(note).toHaveText("No exact match for “larkspor”. Showing similar names.");
  await expect(page.locator(`${TOP} .sr-item`).first()).toContainText("Larkspur");
  // the note sits above the results, under the count
  const [nb, lb] = await Promise.all([note.boundingBox(), page.locator(`${TOP} .sr-item`).first().boundingBox()]);
  expect(nb!.y + nb!.height).toBeLessThanOrEqual(lb!.y);
  await audit(page, "/search?q=larkspor");

  await page.goto("/search?q=harbor%20and%20fennel");
  await settled(page);
  await expect(note).toHaveText("No exact match for “harbor and fennel”. Showing similar names.");

  await page.goto("/search?q=fig%20and%20fennel"); // filler word + "&": an exact match
  await settled(page);
  await expect(page.locator(`${TOP} .sr-item`).first()).toContainText("Fig & Fennel");
  await expect(note).toHaveCount(0);

  await page.goto("/search?q=zzzzqq"); // nothing at all: the empty state, not the note
  await settled(page);
  await expect(note).toHaveCount(0);
  await expect(page.locator(TOP)).toContainText("No kitchens match “zzzzqq”");
  expect(errors()).toEqual([]);
});
