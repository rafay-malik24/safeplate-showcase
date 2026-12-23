/**
 * Restaurant, Chain comparison and Search (projects app-desktop 1440×900 and app-mobile 390×844):
 * every state renders its one h1 with no console errors, axe-core WCAG 2.2 A/AA + best practices = 0 violations
 * (light and dark), no sideways scrolling at the project width and at 320 px; the sticky section nav never hides
 * the focused element; Follow asks a signed-out person to sign in and toggles (with a toast) once signed in; the
 * inspection timeline works by keyboard; Search filters update the URL and the announced count; recent searches
 * stay on the device and clear; the chain table sorts by keyboard; a card zooms into its Restaurant page.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";

const ROUTES = [
  "/r/L-282342", "/r/L-282342?visit=2024-07-15", "/r/NO-SUCH-1", "/r/L-282342?mockError=establishment",
  "/chains/1", "/chains/3", "/chains/999", "/chains/1?mockError=chainCompare",
  "/search", "/search?result=fail&sort=risk", "/search?q=zzzzqq", "/search?cuisine=bakery&hood=south-end&inspected=90&risk=0-39",
  "/search?preset=improved&sort=recent", "/search?preset=recent&sort=recent&cuisines=bakery&results=pass&riskMax=39&withinDays=90&neighborhoods=3",
  "/search?viol=pests&noviol=temperature", "/r/L-282342?mockError=reviews",
];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";
const TOP = "#main .sp-layer:not(.is-parked):not([inert])";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
});

/** every console error and page error counts, whichever screen's code it comes from (preloaded chunks included) */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m: ConsoleMessage) => { if (m.type() === "error") errors.push(`${m.text()} (${m.location()?.url ?? ""})`); });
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

async function settled(page: Page) {
  const top = page.locator(TOP);
  await expect(top).toHaveCount(1);
  await expect(top.locator(".sp-scroll__content h1").first()).toBeAttached();
  await expect(top.locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await expect(top.locator("[aria-busy='true']")).toHaveCount(0);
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

for (const route of ROUTES) {
  test(`renders ${route}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(route);
    await settled(page);
    await audit(page, route);
    expect(await overflow(page), `horizontal overflow at ${route}`).toBeLessThanOrEqual(1);
    expect(await page.locator(`${TOP} h1`).count(), "one h1").toBe(1);
    expect(errors()).toEqual([]);
  });
}

test("dark theme: axe passes on all three screens", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "dark", reduceMotion: false })));
  for (const route of ["/r/L-282342", "/chains/1", "/search"]) {
    await page.goto(route);
    await settled(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await audit(page, `${route} (dark)`);
  }
});

test("reflow at 320 px: no sideways scrolling", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  await page.setViewportSize({ width: 320, height: 700 });
  for (const route of ROUTES) {
    await page.goto(route);
    await settled(page);
    expect(await overflow(page), `overflow at 320 px on ${route}`).toBeLessThanOrEqual(1);
    // scroll the whole page: lazily laid-out parts (the compare plot, carousels) stay inside too
    await page.evaluate((sel) => { const sc = document.querySelector<HTMLElement>(`${sel} .sp-scroll`)!; sc.scrollTop = sc.scrollHeight; }, TOP);
    await page.waitForTimeout(300);
    expect(await overflow(page), `overflow at 320 px on ${route} (end)`).toBeLessThanOrEqual(1);
  }
});

/* ------------------------------------------------------------------ Restaurant */

test("restaurant: the sticky section nav never hides the focused element", async ({ page }) => {
  await page.goto("/r/L-282342");
  await settled(page);
  const nav = page.locator(`${TOP} nav[aria-label="Sections"]`);
  await nav.getByRole("link", { name: "Violations" }).click();
  await expect(nav.getByRole("link", { name: "Violations" })).toHaveAttribute("aria-current", "true");
  await expect(page.locator(`${TOP} h2:focus`)).toHaveText("Violations");
  // obscured = the sticky nav (or the phone's compact bar) is what's painted over the focused element
  const covered = async () => page.evaluate((sel) => {
    const a = document.activeElement as HTMLElement | null;
    const bars = [...document.querySelectorAll<HTMLElement>(`${sel} .ra-tabs, ${sel} .ra-bar.is-on`)];
    if (!a || a === document.body || bars.some((b) => b.contains(a))) return null;
    const r = a.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 2, Math.max(1, r.left + Math.min(12, r.width / 2)));
    const hits = [r.top + 2, r.top + r.height / 2].map((y) => document.elementFromPoint(x, y));
    return { tag: a.tagName + "." + a.className, top: r.top, hidden: hits.some((h) => !!h && bars.some((b) => b.contains(h))) };
  }, TOP);
  // backwards through the page (each focus scrolls the element into view under the sticky bars)
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(260); // the phone's compact bar follows the scroll position
    const c = await covered();
    if (c) expect(c.hidden, `focused ${c.tag} sits under the sticky nav (top ${c.top})`).toBe(false);
  }
  // and forwards from the Compare section
  await nav.getByRole("link", { name: "Compare" }).click();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    await page.waitForTimeout(120);
    const c = await covered();
    if (c) expect(c.hidden, `focused ${c.tag} sits under the sticky nav (top ${c.top})`).toBe(false);
  }
});

test("restaurant: the inspection timeline works by keyboard and ?visit= opens that visit", async ({ page }) => {
  await page.goto("/r/L-282342?visit=2024-07-15");
  await settled(page);
  const list = page.locator(`${TOP} [role="tablist"]`);
  const selected = list.locator('[role="tab"][aria-selected="true"]');
  await expect(selected).toContainText("Jul 15");
  await expect(page.locator(`${TOP} [role="tabpanel"] h3`)).toHaveText("July 15, 2024");
  await selected.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(list.locator('[role="tab"]:focus')).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(`${TOP} [role="tabpanel"] h3`)).toHaveText("August 5, 2024");
  await page.keyboard.press("Home");
  await expect(page.locator(`${TOP} [role="tabpanel"] h3`)).toHaveText("September 11, 2026");
  await expect(page.locator(`${TOP} [role="tabpanel"]`)).toContainText("Latest visit");
  await page.keyboard.press("End");
  await expect(page.locator(`${TOP} [role="tabpanel"] h3`)).toHaveText("October 13, 2023");
  await expect(page.locator("[aria-live='polite']").filter({ hasText: "October 13, 2023" })).toHaveCount(1);
});

test("restaurant: risk estimate is SafePlate's, 0–100, lower is better, with a 'What this means' disclosure", async ({ page }) => {
  await page.goto("/r/L-282342");
  await settled(page);
  const risk = page.locator(`${TOP} .rd-risk`).first();
  await expect(risk).toContainText("SafePlate's estimate, 0–100, lower is better");
  const how = risk.getByRole("button", { name: "What this means" });
  await expect(how).toHaveAttribute("aria-expanded", "false");
  await how.click();
  await expect(how).toHaveAttribute("aria-expanded", "true");
  await expect(risk).toContainText("not a City grade");
});

test("restaurant: signed out, Follow asks to sign in and links to /login with a return path", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/r/L-282342");
  await settled(page);
  await page.locator(TOP).getByRole("button", { name: /^Follow Juniper Grill$/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Sign in to follow" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fr%2FL-282342");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator(TOP).getByRole("button", { name: /^Follow Juniper Grill$/ }).first()).toBeFocused();
  expect(errors()).toEqual([]);
});

test("restaurant: signed in, Follow toggles at once and says so in a toast", async ({ page }) => {
  await page.goto("/r/L-282342");
  await settled(page);
  // the mock adapter's demo account (the real app signs in with Google); kept as a string so it runs in the page as-is
  await page.evaluate(`import("/src/data/client.ts").then((m) => m.getMockControl().signInAs("sam@example.com"))`);
  await page.goto("/r/L-282342?latency=0"); // the session and follow list load at once, so the button shows the real state
  await settled(page);
  const btn = page.locator(TOP).getByRole("button", { name: /^(Follow|Following) Juniper Grill$/ }).first();
  await expect(btn).toHaveAttribute("aria-pressed", /true|false/);
  const was = (await btn.getAttribute("aria-pressed")) === "true";
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", String(!was));
  await expect(page.locator(".ov-snackhost")).toContainText(was ? "Unfollowed Juniper Grill" : "Following Juniper Grill");
  await page.locator(".ov-snackhost").getByRole("button", { name: /^Undo/ }).click();
  await expect(btn).toHaveAttribute("aria-pressed", String(was));
});

test("restaurant: an unknown license shows a not-found state", async ({ page }) => {
  await page.goto("/r/NO-SUCH-1");
  await settled(page);
  await expect(page.locator(TOP)).toContainText("We couldn't find that restaurant");
  await expect(page.locator(TOP).getByRole("link", { name: "Search restaurants" })).toBeVisible();
});

test("restaurant: Compare links a chain location to its chain comparison", async ({ page }) => {
  await page.goto("/r/L-282342");
  await settled(page);
  const link = page.locator(TOP).getByRole("link", { name: /Compare all 3 locations/ });
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await settled(page);
  await expect(page.locator(`${TOP} h1`)).toHaveText("Juniper Grill");
  await expect(page).toHaveTitle("Juniper Grill locations · SafePlate Boston");
});

/* ------------------------------------------------------------------ Chain comparison */

test("chain: the table sorts by keyboard (desktop) and each location opens its page", async ({ page }) => {
  test.skip(isMobile(), "the table is the desktop layout; the phone has cards");
  await page.goto("/chains/3");
  await settled(page);
  const table = page.locator(`${TOP} table`);
  const risks = () => table.locator("tbody tr").evaluateAll((rows) => rows.map((r) => Number(/Risk\s*(\d+)/.exec(r.textContent ?? "")?.[1] ?? -1)));
  const riskTh = table.locator("thead th").filter({ hasText: "Risk estimate" });
  await expect(table.locator("thead th").filter({ hasText: "Location" })).toHaveAttribute("aria-sort", "ascending");
  await riskTh.getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(riskTh).toHaveAttribute("aria-sort", "ascending");
  const up = await risks();
  expect(up).toEqual([...up].sort((a, b) => a - b));
  await page.keyboard.press("Space");
  await expect(riskTh).toHaveAttribute("aria-sort", "descending");
  const down = await risks();
  expect(down).toEqual([...down].sort((a, b) => b - a));
  await expect(page.locator("[aria-live='polite']").filter({ hasText: "Sorted by risk estimate, highest first." })).toHaveCount(1);
  await expect(table.locator("thead th[aria-sort]")).toHaveCount(1);
  await table.locator("tbody tr").first().getByRole("link").click();
  await settled(page);
  // chain locations carry the City's store number ("Copper Café No. 4417"), shown as published
  await expect(page.locator(`${TOP} h1`)).toHaveText(/^Copper Café( No\. \d{4})?$/);
});

test("chain: phone cards open the location's Restaurant page", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  await page.goto("/chains/1");
  await settled(page);
  await expect(page.locator(`${TOP} .ch-card`)).toHaveCount(3);
  await page.locator(`${TOP} .ch-card`).first().getByRole("link").click();
  await settled(page);
  await expect(page.locator(`${TOP} h1`)).toHaveText(/^Juniper Grill( No\. \d{4})?$/);
});

/* ------------------------------------------------------------------ Search */

test("search: filters update the URL in place and the announced count", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/search");
  await settled(page);
  const count = page.locator(`${TOP} .sr-count`);
  await expect(count).toHaveText(/^\d+ kitchens/);
  const before = await count.textContent();
  if (isMobile()) {
    await page.locator(TOP).getByRole("button", { name: "Result filter" }).click();
    const sheet = page.getByRole("dialog", { name: "Latest result" });
    await sheet.getByText("Fail", { exact: true }).click();
    await expect(page).toHaveURL(/\/search\?result=fail$/);
    await expect(sheet.getByRole("button", { name: /^Show \d+ kitchens$/ })).toBeVisible();
    await sheet.getByRole("button", { name: /^Show \d+ kitchens$/ }).click();
    await expect(sheet).toBeHidden();
  } else {
    await page.locator(TOP).getByRole("button", { name: "Result filter" }).click();
    const pop = page.getByRole("dialog", { name: "Latest result" });
    await expect(pop).toBeVisible();
    await pop.getByText("Fail", { exact: true }).click();
    await expect(page).toHaveURL(/\/search\?result=fail$/);
    await page.keyboard.press("Escape");
    await expect(pop).toBeHidden();
    await expect(page.locator(TOP).getByRole("button", { name: "Result filter: Fail" })).toBeFocused();
  }
  await expect(count).not.toHaveText(before ?? "");
  await expect(count).toHaveText(/^\d+ kitchens\s*· nearest first$/);
  const n = (await count.textContent())!.match(/^(\d+)/)![1];
  await expect(page.locator("[aria-live='polite']").filter({ hasText: `${n} kitchens match with 1 filter, nearest first.` })).toHaveCount(1);
  // sort lives in the URL too, and the page stays one layer (in place)
  await page.locator(TOP).getByRole("button", { name: "Sort: Nearest" }).click();
  await page.getByText("Lowest risk", { exact: true }).click();
  await expect(page).toHaveURL(/\/search\?result=fail&sort=risk$/);
  await expect(page.locator("#main .sp-layer")).toHaveCount(1);
  expect(errors()).toEqual([]);
});

test("search: a pre-filtered link opens with its filters on", async ({ page }) => {
  await page.goto("/search?cuisine=bakery&hood=south-end&inspected=90");
  await settled(page);
  await expect(page.locator(TOP).getByRole("button", { name: /^Cuisine filter: Bakery/ })).toBeVisible();
  await expect(page.locator(TOP).getByRole("button", { name: /^Neighborhood filter: South End/ })).toBeVisible();
  await expect(page.locator(TOP).getByRole("button", { name: /^Inspected filter: Last 3 months/ })).toBeVisible();
  await expect(page.locator(`${TOP} .sr-count`)).toHaveText(/^\d+ kitch|^No kitch|^1 kitchen/);
});

test("search: Home's API-style params are accepted, rewritten, and a preset shows as a removable pill + heading", async ({ page }) => {
  await page.goto("/search?preset=recent&sort=recent&cuisines=bakery&results=pass&riskMax=39&withinDays=90&neighborhoods=3");
  await settled(page);
  await expect(page).toHaveURL(/\/search\?result=pass&risk=0-39&hood=beacon-hill&cuisine=bakery&inspected=90&sort=recent&preset=recent$/); // neighborhood 3 = Beacon Hill
  await expect(page.locator(`${TOP} h1`)).toHaveText("Recently inspected");
  for (const name of [/^Result filter: Pass$/, /^Risk filter: Risk under 40$/, /^Neighborhood filter: Beacon Hill$/, /^Cuisine filter: Bakery/, /^Inspected filter: Last 3 months$/])
    await expect(page.locator(TOP).getByRole("button", { name })).toBeVisible();
  await page.goto("/search?preset=improved&sort=recent");
  await settled(page);
  await expect(page.locator(`${TOP} h1`)).toHaveText("Most improved");
  await expect(page.locator(`${TOP} .sr-item`).first()).toContainText("Passed again");
  await page.locator(TOP).getByRole("button", { name: "Showing Most improved. Remove to search every kitchen" }).click();
  await expect(page).toHaveURL(/\/search\?sort=recent$/);
  await expect(page.locator(`${TOP} h1`)).toHaveText("Search");
});

test("search: recent searches stay on this device and clear", async ({ page }) => {
  await page.goto("/search");
  await settled(page);
  const input = page.locator(TOP).getByRole("combobox", { name: "Search restaurants, cuisines, neighborhoods" });
  await expect(input).not.toBeFocused(); // a plain visit doesn't grab focus
  await input.click();
  await input.fill("dumplings");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=dumplings$/);
  expect(await page.evaluate(() => localStorage.getItem("safeplate-recent-searches"))).toContain("dumplings");
  await input.fill("");
  await input.click();
  const lb = page.getByRole("listbox", { name: "Search suggestions" });
  await expect(lb.getByRole("group", { name: "Recent searches" })).toContainText("dumplings");
  await page.getByRole("button", { name: "Clear recent searches" }).click();
  await expect(lb.getByRole("group", { name: "Recent searches" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("safeplate-recent-searches"))).toBeNull();
});

test("search: arriving from a search entry focuses the field", async ({ page }) => {
  await page.goto("/search?focus=1");
  await settled(page);
  await expect(page.locator(TOP).getByRole("combobox")).toBeFocused();
  await expect(page).toHaveURL(/\/search$/);
});

test("search: suggestions work by keyboard", async ({ page }) => {
  await page.goto("/search");
  await settled(page);
  const input = page.locator(TOP).getByRole("combobox");
  await input.click();
  await input.fill("pho");
  const lb = page.getByRole("listbox", { name: "Search suggestions" });
  await expect(lb.getByRole("option").filter({ hasText: "Harbor Pho" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
  await page.keyboard.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
});

test("search: no matches and a failed load are calm states with a way forward", async ({ page }) => {
  await page.goto("/search?q=zzzzqq");
  await settled(page);
  await expect(page.locator(TOP)).toContainText("No kitchens match “zzzzqq”");
  await expect(page.locator(TOP).getByRole("button", { name: "Clear search", exact: true })).toBeVisible();
  await page.goto("/search?mockError=search");
  await settled(page);
  await expect(page.locator(TOP).getByRole("alert")).toContainText("Results didn't load");
  await expect(page.locator(TOP).getByRole("button", { name: "Try again" })).toBeVisible();
});

test("search: Show more loads the next page and moves focus to it", async ({ page }) => {
  await page.goto("/search");
  await settled(page);
  const items = page.locator(`${TOP} .sr-item`);
  const first = await items.count();
  const more = page.locator(TOP).getByRole("button", { name: "Show more kitchens" });
  await more.scrollIntoViewIfNeeded();
  await more.click();
  await expect(items).toHaveCount(first * 2);
  await expect(items.nth(first).locator(".uk-card__link")).toBeFocused();
});

test("search → restaurant: the card opens its page (name shown at once) and Back returns", async ({ page }) => {
  await page.goto("/search");
  await settled(page);
  const link = page.locator(`${TOP} .uk-card__link`).first();
  const name = (await link.textContent())!.trim();
  await link.click();
  await expect(page.locator("#main .sp-layer:not(.is-parked) :is(.rx-sk__name, h1.ra-name)").filter({ hasText: name }).first()).toBeVisible({ timeout: 1500 });
  await settled(page);
  await expect(page).toHaveTitle(`${name} · SafePlate Boston`);
  await expect(page.locator(`${TOP} h1`)).toHaveText(name);
  if (isMobile()) await page.locator(TOP).getByRole("button", { name: "Back" }).first().click();
  else await page.goBack();
  await settled(page);
  // focus comes back to the card that was opened (its link, or the card's first control after a zoom)
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-zoom-origin]")?.querySelector(".uk-card__link")?.textContent ?? null)).toBe(name);
});
