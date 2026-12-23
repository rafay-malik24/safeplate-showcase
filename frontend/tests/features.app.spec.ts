/**
 * Proposal features (projects app-desktop 1440×900 and app-mobile 390×844): Reviews on the Restaurant page, the
 * Search Violations filter, Recovery tracking (Insights card, Home's "Most improved", the timeline's "Passed again"),
 * the phone's edge-swipe Back, and the data contract the UI now follows (numbers and the as-of date from the API,
 * Boston's result categories). Each checks axe = 0, no console errors and no sideways scrolling where it renders.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";
const TOP = "#main .sp-layer:not(.is-parked):not([inert])";
const top = (page: Page) => page.locator(TOP);
const JUNIPER = "L-282342";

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

async function settled(page: Page) {
  await expect(top(page)).toHaveCount(1);
  await expect(top(page).locator(".sp-scroll__content h1").first()).toBeAttached();
  await expect(top(page).locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await calm(page);
  await page.waitForTimeout(200);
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

/** the app's own API (the mock adapter in dev): what the UI must show */
const api = <T,>(page: Page, call: string): Promise<T> =>
  page.evaluate(`import("/src/data/client.ts").then((m) => m.getApi().${call})`) as Promise<T>;

async function signIn(page: Page) {
  await page.goto("/login?latency=0");
  await settled(page);
  await page.evaluate(`import("/src/data/client.ts").then((m) => m.getMockControl().signInAs("sam@example.com"))`);
}

/* ------------------------------------------------------------------ reviews */

test("reviews: signed out, the summary as text, the list, the calm note and a sign-in prompt that returns here", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`/r/${JUNIPER}`);
  await settled(page);
  const detail = await api<{ reviewSummary: { count: number; average: number | null } }>(page, `establishment({ licenseNo: "${JUNIPER}" })`);
  const sec = top(page).locator("section[data-sec='reviews']");
  await sec.scrollIntoViewIfNeeded();
  await expect(sec.getByRole("heading", { name: "Reviews", level: 2 })).toBeVisible();
  await expect(sec).toContainText(`${detail.reviewSummary.average!.toFixed(1)} out of 5 · ${detail.reviewSummary.count} reviews`);
  await expect(sec).toContainText("Reviews are diners' opinions");
  await expect(sec).toContainText("the City's inspections");
  await expect(sec.locator(".rv-item")).toHaveCount(Math.min(5, detail.reviewSummary.count));
  await expect(sec.locator(".rv-score").first()).toHaveText(/^[1-5] out of 5$/);
  expect(await sec.locator("text=★").count(), "no star glyphs").toBe(0);
  await expect(sec.getByRole("link", { name: "Sign in to review" })).toHaveAttribute("href", `/login?next=%2Fr%2F${JUNIPER}`);
  await expect(top(page).locator("nav[aria-label='Sections']").getByRole("link", { name: "Reviews" })).toBeVisible();
  await audit(page, "restaurant reviews, signed out");
  expect(errors()).toEqual([]);
});

test("reviews: signed in, write (rating radio group + counter), then edit replaces it", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  const before = (await api<{ items: unknown[] }>(page, `reviews({ licenseNo: "${JUNIPER}" })`)).items.length;
  await page.goto(`/r/${JUNIPER}?latency=0`);
  await settled(page);
  const sec = top(page).locator("section[data-sec='reviews']");
  const form = sec.getByRole("form", { name: "Write a review" });
  await form.scrollIntoViewIfNeeded();
  // nothing chosen yet: both problems are named, focus goes to the rating
  await form.getByRole("button", { name: "Post review" }).click();
  await expect(form).toContainText("Choose a rating from 1 to 5.");
  await expect(form.getByRole("radiogroup", { name: "Your rating, 1 to 5" }).getByRole("radio", { name: "1" })).toBeFocused();
  // the rating is a radio group: arrow keys move and choose
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(form.getByRole("radio", { name: "4" })).toHaveAttribute("aria-checked", "true");
  const box = form.getByRole("textbox", { name: "Your review" });
  await box.fill("Quick lunch, clean tables.");
  await expect(form.locator(".rv-count")).toContainText("26 / 2,000");
  await audit(page, "review form");
  await form.getByRole("button", { name: "Post review" }).click();
  await expect(page.locator(".ov-snackhost")).toContainText("Your review of Juniper Grill is posted.");
  const mine = sec.locator(".rv-item", { hasText: "your review" });
  await expect(mine).toContainText("4 out of 5");
  await expect(mine).toContainText("Quick lunch, clean tables.");
  // reload: the form is prefilled from my review; posting again replaces it (one review per person)
  await page.reload();
  await settled(page);
  const edit = sec.getByRole("form", { name: "Edit your review" });
  await edit.scrollIntoViewIfNeeded();
  await expect(edit.getByRole("radio", { name: "4" })).toHaveAttribute("aria-checked", "true");
  await expect(edit.getByRole("textbox", { name: "Your review" })).toHaveValue("Quick lunch, clean tables.");
  await edit.getByRole("radio", { name: "2" }).click();
  await edit.getByRole("textbox", { name: "Your review" }).fill("Slower this time.");
  await edit.getByRole("button", { name: "Update review" }).click();
  await expect(page.locator(".ov-snackhost")).toContainText("Your review of Juniper Grill is updated.");
  await expect(sec.locator(".rv-item", { hasText: "your review" })).toContainText("2 out of 5");
  const after = (await api<{ items: { mine?: boolean }[] }>(page, `reviews({ licenseNo: "${JUNIPER}" })`)).items;
  expect(after.length).toBe(before + 1);
  expect(after.filter((r) => r.mine).length).toBe(1);
  await expect(top(page).locator("section[data-sec='reviews'] .ra-sec__sub")).toContainText(`${before + 1} reviews`);
  expect(errors()).toEqual([]);
});

/* ------------------------------------------------------------------ violation filter */

test("search: the Violations filter sends cited / not cited, lives in the URL and removes as a chip", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/search");
  await settled(page);
  const count = top(page).locator(".sr-count");
  await top(page).getByRole("button", { name: "Violations filter" }).click();
  const panel = page.getByRole("dialog", { name: "Violations" });
  await expect(panel).toBeVisible();
  const cats = await api<{ items: { slug: string; label: string }[] }>(page, "violationCategories()");
  for (const c of cats.items) await expect(panel.getByRole("group", { name: "Not cited in the last 12 months", exact: true }).getByText(c.label, { exact: true })).toBeVisible();
  await audit(page, "violations panel");
  await panel.getByRole("group", { name: "Not cited in the last 12 months", exact: true }).getByText("Pests", { exact: true }).click();
  await expect(page).toHaveURL(/\/search\?noviol=pests$/);
  // cited for one, not cited for the same is impossible: choosing "cited" moves it
  await panel.getByRole("group", { name: "Cited in the last 12 months", exact: true }).getByText("Pests", { exact: true }).click();
  await expect(page).toHaveURL(/\/search\?viol=pests$/);
  await panel.getByRole("group", { name: "Not cited in the last 12 months", exact: true }).getByText("Temperature", { exact: true }).click();
  await expect(page).toHaveURL(/\/search\?viol=pests&noviol=temperature$/);
  if (isMobile()) await panel.getByRole("button", { name: /^Show \d+ kitchens?$|^No matches$|^Show results$/ }).click();
  else await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  // the count is what the API says for the same two parameters
  const want = await api<{ total: number }>(page, `search({ violation: "pests", excludeViolation: "temperature", limit: 1 })`);
  await expect(count).toHaveText(new RegExp(`^${want.total} kitchens?`));
  // both show as removable chips; removing one keeps the other
  const chip = top(page).getByRole("button", { name: "Cited: Pests in the last 12 months. Remove this filter" });
  await expect(chip.locator("span").first()).toHaveText("Cited: Pests");
  await expect(top(page).getByRole("button", { name: "Not cited: Temperature in the last 12 months. Remove this filter" })).toBeVisible();
  await audit(page, "search with violation chips");
  await chip.click();
  await expect(page).toHaveURL(/\/search\?noviol=temperature$/);
  await expect(top(page).getByRole("button", { name: "Violations filter: Violations · 1" })).toBeFocused();
  expect(errors()).toEqual([]);
});

test("search: a viol= link opens filtered, and cited + not cited for one category add up to every kitchen", async ({ page }) => {
  await page.goto("/search?viol=pests");
  await settled(page);
  const all = await api<{ total: number }>(page, "search({ limit: 1 })");
  const cited = await api<{ total: number }>(page, `search({ violation: "pests", limit: 1 })`);
  await expect(top(page).locator(".sr-count")).toHaveText(new RegExp(`^${cited.total} kitchens`));
  await expect(top(page).getByRole("button", { name: /^Cited: Pests in the last 12 months/ })).toBeVisible();
  await page.goto("/search?noviol=pests");
  await settled(page);
  await expect(top(page).locator(".sr-count")).toHaveText(new RegExp(`^${all.total - cited.total} kitchens`));
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test("search: the Result filter is Pass, Fail and Closed (Boston has no conditional result)", async ({ page }) => {
  await page.goto("/search?result=conditional");
  await settled(page);
  // an old ?result=conditional link is ignored: no filter is on
  await expect(top(page).getByRole("button", { name: "Result filter" })).toBeVisible();
  await top(page).getByRole("button", { name: "Result filter" }).click();
  const panel = page.getByRole("dialog", { name: "Latest result" });
  await expect(panel.locator(".uk-status__label")).toHaveText(["Pass", "Fail", "Closed"]);
  await expect(panel).not.toContainText("Conditional");
});

/* ------------------------------------------------------------------ recovery */

interface Recovery { items: { licenseNo: string; businessName: string; failDate: string; daysToRecover: number | null }[]; summary: { failedInspections: number; recoveredShare: number | null; medianDaysToRecover: number | null; repeatPlaces: number } }

test("insights: the recovery card shows the API's summary and two lists that link to each place", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/insights");
  await settled(page);
  const improved = await api<Recovery>(page, `recovery({ kind: "improved", limit: 5 })`);
  const repeat = await api<Recovery>(page, `recovery({ kind: "repeat", limit: 5 })`);
  const card = top(page).locator("section.in-rec");
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("heading", { name: "Back to a pass after a fail" })).toBeVisible();
  const s = improved.summary;
  await expect(card.locator(".in-rec__stat").nth(0)).toContainText(`${s.medianDaysToRecover} days`);
  await expect(card.locator(".in-rec__stat").nth(1)).toContainText(`${Math.round(s.recoveredShare! * 100)}%`);
  await expect(card.locator(".in-rec__stat").nth(1)).toContainText(`Of ${s.failedInspections.toLocaleString("en-US")} failed inspections`);
  await expect(card.locator(".in-rec__stat").nth(2)).toContainText(`${s.repeatPlaces} places`);
  const lists = card.locator(".in-rec__col");
  await expect(lists.nth(0).getByRole("heading", { name: "Passed again" })).toBeVisible();
  await expect(lists.nth(0).getByRole("link")).toHaveCount(improved.items.length);
  await expect(lists.nth(1).getByRole("link")).toHaveCount(repeat.items.length);
  await expect(lists.nth(0).getByRole("link").first()).toHaveAttribute("href", `/r/${improved.items[0]!.licenseNo}`);
  await audit(page, "insights recovery card");
  // scoped by the neighborhood filter
  await top(page).getByRole("button", { name: /^All \d+/ }).click();
  await page.getByRole("dialog", { name: "Neighborhood" }).getByRole("button", { name: /^Fenway/ }).click();
  await expect(page).toHaveURL(/neighborhood=fenway/);
  const fen = await api<Recovery>(page, `recovery({ kind: "improved", limit: 5, neighborhood: 10 })`);
  await expect(card.locator(".in-rec__stat").nth(1)).toContainText(`Of ${fen.summary.failedInspections.toLocaleString("en-US")} failed inspection`);
  await expect(card.locator(".in-card__sub")).toContainText("in Fenway");
  // a place link opens its page
  await card.locator(".in-rec__col").nth(0).getByRole("link").first().click();
  await settled(page);
  await expect(page).toHaveURL(/\/r\/L-/);
  expect(errors()).toEqual([]);
});

test("insights: every number comes from the API (no hard-coded city figures)", async ({ page }) => {
  await page.goto("/insights");
  await settled(page);
  const meta = await api<{ asOf: string; stats: { inspections: number; passRate: number; establishments: number; neighborhoods: number } }>(page, "meta()");
  const kpis = top(page).locator(".in-kpis");
  await expect(kpis).toContainText(meta.stats.inspections.toLocaleString("en-US"));
  await expect(kpis).toContainText(meta.stats.establishments.toLocaleString("en-US"));
  await expect(kpis).toContainText(String(meta.stats.neighborhoods));
  const [y, m, d] = meta.asOf.split("-").map(Number) as [number, number, number];
  const label = `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${d}, ${y}`;
  await expect(top(page).locator(".in-eyebrow")).toHaveText(`Data as of ${label}`);
  await expect(top(page).locator(".uk-credit").first()).toContainText(`results as of ${label}`);
  await expect(top(page).getByRole("button", { name: new RegExp(`^All ${meta.stats.neighborhoods}`) })).toBeVisible();
  // how inspections ended: pass and fail (+ closed or other), never conditional
  await expect(top(page).locator(".in-share__list")).not.toContainText("Conditional");
});

test("home: Most improved comes from the API's kind=improved list", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  const row = top(page).locator(".uk-row", { has: page.getByRole("heading", { name: "Most improved" }) });
  await row.scrollIntoViewIfNeeded();
  const cards = row.locator(".uk-card");
  const n = await cards.count();
  if (n) {
    const improved = await api<Recovery>(page, `recovery({ kind: "improved", limit: 100 })`);
    const ids = new Set(improved.items.map((r) => r.licenseNo));
    const shown = await cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.zoomOrigin));
    expect(shown.every((id) => ids.has(id!))).toBe(true);
    await expect(cards.first()).toContainText("Passed again");
  }
  await expect(row.getByRole("link", { name: /See all/ })).toHaveAttribute("href", /preset=improved/);
});

test("restaurant timeline: a fail says when the place passed again (or that it failed again)", async ({ page }) => {
  await page.goto(`/r/${JUNIPER}?visit=2024-07-15`);
  await settled(page);
  const panel = top(page).locator("[role='tabpanel']");
  await expect(panel).toContainText("Passed again 21 days later (Aug 5, 2024).");
  await top(page).locator("[role='tab'][aria-selected='true']").focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(panel.locator("h3")).toHaveText("December 8, 2025");
  await expect(panel).toContainText("City result: Failed, more time given to fix");
  await expect(panel).toContainText("Failed again at the next inspection");
});

/* ------------------------------------------------------------------ edge-swipe Back (phone) */

/** drag from the left edge to x = `to`; `pause` ms between moves (a slow drag isn't a flick) */
async function dragFromEdge(page: Page, to: number, pause = 0, steps = 12) {
  const y = 420;
  await page.mouse.move(4, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(4 + ((to - 4) * i) / steps, y);
    if (pause) await page.waitForTimeout(pause);
  }
  await page.mouse.up();
}

test("phone: an edge swipe goes Back (and a short one settles), with a Back button always there too", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  const errors = watchErrors(page);
  await page.goto("/search");
  await settled(page);
  const name = (await top(page).locator(".uk-card__link").first().textContent())!.trim();
  await top(page).locator(".uk-card__link").first().click();
  await settled(page);
  await expect(top(page).locator("h1")).toHaveText(name);
  await expect(top(page).getByRole("button", { name: "Back" }).first()).toBeVisible();
  const strip = top(page).locator(".sp-edge");
  await expect(strip).toHaveAttribute("aria-hidden", "true");
  // a short, slow drag settles back on the same page
  await dragFromEdge(page, 60, 40);
  await page.waitForTimeout(500);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await expect(top(page).locator("h1")).toHaveText(name);
  await expect(page.locator("#main .sp-layer.is-parked")).toHaveCount(1);
  // past 35 % of the width it pops to the page underneath, as it was
  await dragFromEdge(page, 300);
  await settled(page);
  await expect(page).toHaveURL(/\/search$/);
  await expect(top(page).locator("h1")).toHaveText("Search");
  await expect(page.locator("#main .sp-layer")).toHaveCount(1);
  await expect(top(page).locator(".sp-edge")).toHaveCount(0); // nothing under a tab root
  expect(errors()).toEqual([]);
});

test("phone: a tab's root page opened deeper (Home → See all) shows a Back button", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  await page.goto("/");
  await settled(page);
  await top(page).getByRole("link", { name: /See all/ }).first().click();
  await settled(page);
  await expect(page).toHaveURL(/\/search\?/);
  const back = top(page).locator(".sr-mhead").getByRole("button", { name: "Back" });
  await expect(back).toBeVisible();
  await audit(page, "search pushed from Home");
  await back.click();
  await settled(page);
  await expect(page).toHaveURL(/\/$/);
});

/* ------------------------------------------------------------------ signed out is a state, not an error */

test("signed out: the session reads as no user and signed-in-only data stays idle", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/following");
  await settled(page);
  await expect(top(page).getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(top(page).getByRole("alert")).toHaveCount(0);
  // the API says 401 for /auth/me and /me/* while signed out; the app shows no error for it
  const me = await page.evaluate(`import("/src/data/client.ts").then((m) => m.getApi().me().then(() => "user", (e) => e.status))`);
  expect(me).toBe(401);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Following/ })).toHaveAccessibleName(/^Following$/);
  expect(errors()).toEqual([]);
});

/* ------------------------------------------------------------------ dark theme + error states */

test("dark: reviews (signed in), the violation chips and the recovery card pass axe", async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem("safeplate-prefs", JSON.stringify({ theme: "dark", reduceMotion: false })));
  await signIn(page);
  await page.goto(`/r/${JUNIPER}?latency=0`);
  await settled(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await top(page).locator("section[data-sec='reviews']").scrollIntoViewIfNeeded();
  await audit(page, "reviews, dark");
  await page.goto("/search?viol=pests&noviol=temperature");
  await settled(page);
  await audit(page, "violation chips, dark");
  await page.goto("/insights");
  await settled(page);
  await top(page).locator("section.in-rec").scrollIntoViewIfNeeded();
  await audit(page, "recovery card, dark");
  expect(errors()).toEqual([]);
});

test("error states: reviews, recovery and violation types fail calmly with Try again", async ({ page }) => {
  await page.goto(`/r/${JUNIPER}?mockError=reviews`);
  await settled(page);
  const sec = top(page).locator("section[data-sec='reviews']");
  await sec.scrollIntoViewIfNeeded();
  await expect(sec.getByRole("alert")).toContainText("Reviews didn't load");
  await expect(sec.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.goto("/insights?mockError=recovery");
  await settled(page);
  const card = top(page).locator("section.in-rec");
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole("alert")).toContainText("Recovery numbers didn't load");
  await audit(page, "recovery error");
  await page.goto("/search?mockError=violationCategories");
  await settled(page);
  await top(page).getByRole("button", { name: "Violations filter" }).click();
  const panel = page.getByRole("dialog", { name: "Violations" });
  await expect(panel.getByRole("alert")).toContainText("The violation types didn't load");
  await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
});
