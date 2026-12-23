/**
 * Screens 3 (Following + alerts, Insights, Account, Sign in, Create account, Privacy, About, Terms, Admin, 404) at
 * desktop 1440×900 and phone 390×844 (projects app-desktop / app-mobile), signed out and signed in (demo diner and
 * demo admin): one h1, no console errors, axe 0 violations, no sideways scrolling (390 and 320); then the flows:
 * sign-in / create-account validation and ?next=, mark read → the badge, unfollow + Undo, and the admin trigger demo
 * creating alerts that show up in Following.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const isMobile = () => test.info().project.name === "app-mobile";
const ROUTES = ["/following", "/insights", "/account", "/login", "/register", "/privacy", "/about", "/terms", "/admin", "/no-such-page"];

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return () => errors.filter((e) => !/Download the React DevTools|net::ERR_FAILED/.test(e));
}

/** the Following tab / rail link's name with its unread count ("Following, 3 new alerts") */
const unread = (n: number) => new RegExp(`^Following\\s*,\\s*${n} new alerts?$`);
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
  await expect(top(page).locator(".sp-scroll__content h1").first()).toBeVisible();
  await expect(top(page).locator(".sp-screen__skel")).toHaveCount(0);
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
  return page.evaluate(() => {
    const doc = document.documentElement.scrollWidth - window.innerWidth;
    const sc = document.querySelector<HTMLElement>("#main .sp-layer:not(.is-parked):not([inert]) .sp-scroll");
    return Math.max(doc, sc ? sc.scrollWidth - sc.clientWidth : 0);
  });
}

async function signIn(page: Page, who: "sam" | "admin") {
  await page.goto("/login?latency=0");
  await settled(page);
  await page.getByRole("button", { name: who === "admin" ? "Continue as the demo admin" : "Continue as Sam Rivera (demo)" }).click();
  await page.waitForURL(/\/account$/);
  await settled(page);
}

async function checkRoutes(page: Page, who: string, routes = ROUTES) {
  for (const route of routes) {
    await page.goto(route);
    await settled(page);
    await audit(page, `${route} (${who})`);
    expect(await overflow(page), `overflow at ${route} (${who})`).toBeLessThanOrEqual(1);
    expect(await page.locator("h1:visible").count(), `one visible h1 on ${route} (${who})`).toBe(1);
  }
}

for (const who of ["signed out", "sam", "admin"] as const) {
  test(`routes: ${who}`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    if (who !== "signed out") await signIn(page, who);
    await checkRoutes(page, who, who === "signed out" ? ROUTES : ["/following", "/account", "/admin", "/insights", "/login"]);
    expect(errors()).toEqual([]);
  });
}

test("dark theme: the screens pass axe", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "dark", reduceMotion: false })));
  await signIn(page, "sam");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await checkRoutes(page, "sam, dark", ["/following", "/insights", "/account", "/about"]);
  expect(errors()).toEqual([]);
});

test("reflow at 320 px: no sideways scrolling", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const route of ROUTES) {
    await page.goto(route);
    await settled(page);
    expect(await overflow(page), `overflow at 320 px on ${route}`).toBeLessThanOrEqual(1);
  }
  await signIn(page, "sam");
  for (const route of ["/following", "/account", "/insights"]) {
    await page.goto(route);
    await settled(page);
    expect(await overflow(page), `overflow at 320 px on ${route} (signed in)`).toBeLessThanOrEqual(1);
  }
});

test("sign in: Google only, no password fields; ?error= explains a failed sign-in; success returns to ?next=", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/login?latency=0&next=%2Finsights&error=cancelled");
  await settled(page);
  const summary = top(page).locator(".ac-summary");
  await expect(summary).toBeFocused();
  await expect(summary).toContainText("Sign-in was cancelled");
  await expect(top(page).getByLabel("Password")).toHaveCount(0);
  await expect(top(page).getByText(/never sees your password/)).toBeVisible();
  // the sample data has no Google: labelled demo buttons stand in for it
  await page.getByRole("button", { name: "Continue as Sam Rivera (demo)" }).click();
  await page.waitForURL(/\/insights$/);
  await settled(page);
  expect(errors()).toEqual([]);
});

test("sign in: an unknown ?error= gets the general message", async ({ page }) => {
  await page.goto("/login?latency=0&error=%3Cscript%3E");
  await settled(page);
  await expect(top(page).locator(".ac-summary")).toContainText("We couldn't sign you in with Google");
});

test("sign in: an off-site ?next= is ignored", async ({ page }) => {
  await page.goto("/login?latency=0&next=%2F%2Fevil.example%2Fx");
  await settled(page);
  await page.getByRole("button", { name: "Continue as Sam Rivera (demo)" }).click();
  await page.waitForURL(/^http:\/\/localhost:\d+\/account$/);
});

test("create account: /register opens sign-in (Google creates the account) and keeps ?next=", async ({ page }) => {
  await page.goto("/register?latency=0&next=%2Ffollowing");
  await page.waitForURL(/\/login\?next=%2Ffollowing$/);
  await settled(page);
  await page.getByRole("button", { name: "Continue as Sam Rivera (demo)" }).click();
  await page.waitForURL(/\/following$/);
});

test("following: mark read updates the badge; mark all read clears it; unfollow has Undo", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, "sam");
  await page.goto("/following?latency=0");
  await settled(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  const tab = nav.getByRole("link", { name: /^Following/ });
  await expect(tab).toHaveAccessibleName(unread(3));
  await top(page).getByRole("button", { name: /^Mark read/ }).first().click();
  await expect(tab).toHaveAccessibleName(unread(2));
  await expect(top(page).getByRole("button", { name: /^Mark read/ }).first()).toBeFocused();
  await top(page).getByRole("button", { name: "Mark all read" }).click();
  await expect(tab).toHaveAccessibleName(/^Following$/);
  await expect(top(page).locator(".fo-al.is-unread")).toHaveCount(0);
  // unfollow + Undo
  if (isMobile()) await top(page).getByRole("tab", { name: /^Following/ }).click();
  const cards = top(page).locator(".fo-card");
  const before = await cards.count();
  const first = (await cards.first().locator(".fo-card__title").innerText()).trim();
  await top(page).getByRole("button", { name: `Unfollow ${first}` }).click();
  await expect(cards).toHaveCount(before - 1);
  await page.getByRole("button", { name: `Undo unfollow ${first}` }).click();
  await expect(cards).toHaveCount(before);
  expect(errors()).toEqual([]);
});

test("following signed out: a calm explainer with sign in and create account", async ({ page }) => {
  await page.goto("/following");
  await settled(page);
  await expect(top(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Ffollowing");
});

test("admin: a Fail creates alerts for followers, and they show up in Following", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  // non-admins see "Admins only"
  await signIn(page, "sam");
  await page.goto("/admin?latency=0");
  await settled(page);
  await expect(top(page).getByRole("heading", { name: "Admins only" })).toBeVisible();
  await page.goto("/account?latency=0");
  await settled(page);
  await top(page).getByRole("button", { name: "Sign out" }).click();
  await expect(top(page).getByRole("heading", { name: "Sign in to SafePlate" })).toBeVisible();

  await signIn(page, "admin");
  await page.goto("/admin?latency=0");
  await settled(page);
  await top(page).getByRole("searchbox").fill("Copper Café");
  const row = top(page).locator(".ad-place", { hasText: "Downtown" }).first();
  await expect(row).toBeVisible();
  await row.click();
  await top(page).getByRole("button", { name: /^Follow Copper Café/ }).click(); // the admin follows it too
  await expect(top(page).getByRole("button", { name: /^Following Copper Café/ })).toBeVisible();
  // the City's result codes: HE_Fail = "Failed"
  await top(page).locator(".ad-radio", { has: page.locator('input[value="HE_Fail"]') }).click();
  await top(page).getByRole("button", { name: "Record inspection" }).click();
  await expect(top(page).locator(".ad-count")).toHaveText(/2\s*alerts created/);
  await top(page).getByRole("link", { name: "See alerts in Following" }).click();
  await settled(page);
  await expect(page).toHaveURL(/\/following$/);
  const alert = top(page).locator(".fo-al.is-unread", { hasText: "Copper Café" }).first();
  await expect(alert).toBeVisible();
  await expect(alert.locator(".uk-status")).toContainText("Fail");
  await expect(alert.locator(".uk-status time")).toHaveText("Nov 1, 2026");

  // the demo diner (who follows the Downtown Copper Café) got one too
  await page.goto("/account?latency=0");
  await settled(page);
  await top(page).getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "sam");
  const tab = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Following/ });
  await expect(tab).toHaveAccessibleName(unread(4));
  expect(errors()).toEqual([]);
});

test("account: theme and reduce motion apply at once; delete asks first", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, "sam");
  await top(page).getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await top(page).getByRole("switch", { name: "Reduce motion" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-rm", "1");
  await top(page).getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await top(page).getByRole("button", { name: "Delete account" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete your account?" });
  await expect(sheet).toBeVisible();
  await audit(page, "/account delete sheet");
  await sheet.getByRole("button", { name: "Keep my account" }).click();
  await expect(sheet).toBeHidden();
  await top(page).getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("dialog", { name: "Delete your account?" }).getByRole("button", { name: "Delete account" }).click();
  await expect(top(page).getByRole("heading", { name: "Sign in to SafePlate" })).toBeVisible();
  await expect(page.locator("h1:focus")).toHaveText("Account");
  expect(errors()).toEqual([]);
});

test("insights: the numbers come from the data, the filter scopes them, the chart has a table", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/insights");
  await settled(page);
  // what the API says (the mock in dev): the screen hard-codes none of it
  type Hood = { neighborhood: { name: string }; inspections: number };
  const data = await page.evaluate(`import("/src/data/client.ts").then(async (m) => ({ meta: await m.getApi().meta(), ni: await m.getApi().neighborhoodInsights() }))`) as
    { meta: { stats: { inspections: number; passRate: number; establishments: number; neighborhoods: number } }; ni: { items: Hood[]; city: { passed: number; inspections: number } } };
  const n = (x: number) => x.toLocaleString("en-US");
  const kpis = top(page).locator(".in-kpis");
  await expect(kpis).toContainText(n(data.meta.stats.inspections));
  await expect(kpis).toContainText(`${Math.round((data.ni.city.passed / data.ni.city.inspections) * 100)}%`);
  await expect(kpis).toContainText(n(data.meta.stats.establishments));
  await expect(kpis).toContainText(String(data.meta.stats.neighborhoods));
  await top(page).getByRole("button", { name: "Show the numbers" }).click();
  await expect(top(page).locator(".in-card table").first().locator("tbody tr")).toHaveCount(12);
  await top(page).getByRole("group", { name: "Neighborhood" }).getByRole("button", { name: "Back Bay" }).click();
  await expect(page).toHaveURL(/neighborhood=back-bay/);
  await expect(kpis).toContainText(n(data.ni.items.find((h) => h.neighborhood.name === "Back Bay")!.inspections));
  await audit(page, "/insights?neighborhood=back-bay");
  // the full list (popover on desktop, sheet on the phone)
  await top(page).getByRole("button", { name: new RegExp(`^All ${data.meta.stats.neighborhoods}`) }).click();
  const menu = page.getByRole("dialog", { name: "Neighborhood" });
  await expect(menu).toBeVisible();
  await menu.getByRole("button", { name: /^West Roxbury/ }).click();
  await expect(page).toHaveURL(/neighborhood=west-roxbury/);
  await expect(kpis).toContainText(n(data.ni.items.find((h) => h.neighborhood.name === "West Roxbury")!.inspections));
  expect(errors()).toEqual([]);
});
