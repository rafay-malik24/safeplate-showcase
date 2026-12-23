/**
 * Restaurant page additions (projects app-desktop 1440×900 and app-mobile 390×844, + 320 px reflow on the phone):
 * - Compare → "Compare with other <Chain> locations": the one-line summary (rank from the lowest + chain median), this
 *   location marked without colour alone, rows sorted by risk estimate (no estimate last), other rows open their page,
 *   loading / error / only-location states, and "Show all N locations" (focus + polite announcement).
 * - Inspections → long histories start with the recent visits; "Show older visits" / "Show fewer", the tabs keyboard
 *   over the slots shown, the Older button and ?visit= reveal older windows. Violations → the same for violations.
 * Long histories and long chains don't exist in the sample data, so the tests add them: inspections through the mock's
 * admin API, extra chain locations by wrapping the app's API (setApi) before a retry. axe = 0, no sideways scrolling.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";
const TOP = "#main .sp-layer:not(.is-parked):not([inert])";
const top = (page: Page) => page.locator(TOP);

/** Juniper Grill, Charlestown: risk 61; its chain (1) has 3 locations at 42, 61 and 91 */
const JUNIPER = "L-282342";
/** Copper Café, North End: risk 28; its chain (3) has 4 locations at 28, 29, 32 and 65 */
const COPPER = "L-390545";
/** Copper Café No. 7742, Allston: 4 visits on file (2023-11-29 … 2026-05-05); the timeline tests add 29 more */
const ALLSTON = "L-132742";

test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
  // the dev server's module URLs are listed in resource timing (inPage finds the app's API module there)
  await page.addInitScript(() => performance.setResourceTimingBufferSize(20_000));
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
  await expect(top(page).locator("[aria-busy='true']")).toHaveCount(0);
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

/** no sideways scrolling, also once the whole page has been scrolled through (lazily laid-out parts) */
async function noOverflow(page: Page, label: string) {
  expect(await overflow(page), `overflow: ${label}`).toBeLessThanOrEqual(1);
  await page.evaluate((sel) => { const sc = document.querySelector<HTMLElement>(`${sel} .sp-scroll`)!; sc.scrollTop = sc.scrollHeight; }, TOP);
  await page.waitForTimeout(300);
  expect(await overflow(page), `overflow: ${label} (end)`).toBeLessThanOrEqual(1);
}

/**
 * Runs in the page with the app's own API module (`m`) and API (`api`); a string so it runs as written. The module is
 * the instance the app loaded (a dev server that has seen edits serves it as client.ts?t=…, a separate instance).
 */
const inPage = <T = unknown>(page: Page, body: string): Promise<T> =>
  page.evaluate(`(async () => {
    const url = performance.getEntriesByType("resource").map((e) => e.name).find((n) => n.includes("/src/data/client.ts")) || "/src/data/client.ts";
    const m = await import(url);
    const api = m.getApi();
    ${body}
  })()`) as Promise<T>;

const announced = (page: Page, text: string | RegExp) => page.locator("[aria-live='polite']").filter({ hasText: text });

/* ------------------------------------------------------------------ chain locations */

const chainBlock = (page: Page) => top(page).locator(".rcl");
/** each row's risk estimate (null = not estimated), in the order shown */
const risks = (rows: Locator) =>
  rows.evaluateAll((rs) => rs.map((r) => { const m = /Risk\s*(\d+)/.exec(r.querySelector(".rcl-risk")?.textContent ?? ""); return m ? Number(m[1]) : null; }));

/**
 * Open COPPER with the chain comparison failing (the compact error state), then make the next answer the real
 * locations plus `extra` made-up ones (risk estimates as given) and press Try again.
 */
async function longChain(page: Page, extra: (number | null)[] | "only") {
  await page.goto(`/r/${COPPER}?mockError=chainCompare&latency=0`);
  await settled(page);
  const block = chainBlock(page);
  await expect(block.getByRole("alert")).toContainText("The other locations didn't load");
  await inPage(page, `
    m.getMockControl().configure({ errors: {} });
    const base = { ...api };
    const extra = ${JSON.stringify(extra)};
    m.setApi({ ...base, chainCompare: async (p) => {
      const r = await base.chainCompare(p);
      if (extra === "only") return { ...r, locations: r.locations.filter((l) => l.licenseNo === "${COPPER}") };
      const made = extra.map((risk, k) => ({ ...r.locations[0], licenseNo: "L-90000" + k, businessName: "Copper Café No. 90" + k, address: (10 + k) + " Sample Street", neighborhood: "Back Bay", riskScore: risk }));
      return { ...r, locations: [...r.locations, ...made] };
    } });
  `);
  await block.getByRole("button", { name: "Try again" }).click();
  await expect(block.locator(".rcl-say")).toBeVisible();
  return block;
}

test("chain: summary, this location marked, sorted lowest first, other rows open their page", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`/r/${JUNIPER}`);
  await settled(page);
  const block = chainBlock(page);
  await expect(block.getByRole("heading", { level: 3, name: "Compare with other Juniper Grill locations" })).toBeVisible();
  await expect(block.locator(".rcl-say")).toHaveText("This location: risk estimate 61 (lower is better), 2nd lowest of 3 Juniper Grill locations in Boston · chain median 61.");
  await expect(block).not.toContainText(/\b(best|worst)\b/i);

  const rows = block.locator(".rcl-row");
  await expect(rows).toHaveCount(3);
  expect(await risks(rows)).toEqual([42, 61, 91]);
  // this location: a label and a bar (not colour alone), aria-current, not a link to itself
  const me = rows.nth(1);
  await expect(me).toHaveAttribute("aria-current", "true");
  await expect(me.locator(".rcl-this")).toHaveText("This location");
  await expect(me.getByRole("link")).toHaveCount(0);
  await expect(me.locator(".uk-status time")).toHaveAttribute("datetime", "2026-09-11");
  // every other row: address + neighborhood + distance, result as icon + label + date, estimate, a link to its page
  const other = rows.nth(0);
  await expect(other.getByRole("link")).toHaveAttribute("href", "/r/L-162580");
  await expect(rows.nth(2).getByRole("link")).toHaveAttribute("href", "/r/L-319456");
  await expect(other.locator(".rcl-meta")).toHaveText(/^Back Bay · \d+(\.\d)? mi from you$/);
  await expect(other.locator(".uk-status svg")).toHaveCount(1);
  await expect(other.locator(".uk-status")).toContainText("Fail");
  await expect(other.locator(".uk-status time")).toHaveAttribute("datetime", "2026-03-07");
  // 3 locations: no Show all; the full comparison is one link away
  await expect(block.getByRole("button", { name: /^Show all/ })).toHaveCount(0);
  await expect(block.getByRole("link", { name: /Compare all 3 locations/ })).toHaveAttribute("href", "/chains/1");
  await audit(page, "chain block");
  expect(await overflow(page)).toBeLessThanOrEqual(1);

  const link = other.getByRole("link");
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await settled(page);
  await expect(top(page).locator("h1")).toHaveText("Juniper Grill No. 1580");
  await expect(chainBlock(page).locator(".rcl-row.is-self")).toContainText("Back Bay");
  expect(errors()).toEqual([]);
});

test("chain: a skeleton while the locations load", async ({ page }) => {
  await page.goto(`/r/${JUNIPER}?latency=1500`);
  const block = chainBlock(page);
  await expect(block.locator(".rcl-sk")).toBeVisible({ timeout: 15_000 });
  await expect(block).toHaveAttribute("aria-busy", "true");
  await expect(block.locator(".rcl-row")).toHaveCount(3, { timeout: 15_000 });
  await expect(block).not.toHaveAttribute("aria-busy", "true");
});

test("chain: error state, then a long chain shows 5 rows + this one, and Show all expands in place", async ({ page }) => {
  await page.goto(`/r/${COPPER}?mockError=chainCompare&latency=0`);
  await settled(page);
  await audit(page, "chain block error");

  const block = await longChain(page, [5, 9, 12, 15, 20, 24, 50, null]);
  await expect(block.locator(".rcl-say")).toHaveText("This location: risk estimate 28 (lower is better), 7th lowest of the 11 Copper Café locations with an estimate · chain median 24.");
  const rows = block.locator(".rcl-row");
  await expect(rows).toHaveCount(6);
  expect(await risks(rows)).toEqual([5, 9, 12, 15, 20, 28]);
  await expect(rows.nth(5)).toHaveAttribute("aria-current", "true");
  await expect(rows.nth(5)).toHaveClass(/is-gap/);
  await audit(page, "chain block, collapsed");

  // by keyboard: focus moves to the first newly shown row, the change is announced
  const all = block.getByRole("button", { name: "Show all 12 locations" });
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(12);
  expect(await risks(rows)).toEqual([5, 9, 12, 15, 20, 24, 28, 29, 32, 50, 65, null]);
  await expect(rows.nth(5).getByRole("link")).toBeFocused();
  await expect(announced(page, "Showing all 12 Copper Café locations, lowest risk estimate first.")).toHaveCount(1);
  await expect(rows.nth(11).locator(".uk-risk--none")).toHaveCount(1);
  await expect(block.locator(".rcl-row.is-gap")).toHaveCount(0);
  await expect(block.getByRole("link", { name: /Compare all 12 locations/ })).toHaveAttribute("href", "/chains/3");
  await audit(page, "chain block, expanded");
  expect(await overflow(page)).toBeLessThanOrEqual(1);

  const fewer = block.getByRole("button", { name: "Show fewer locations" });
  await fewer.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(6);
  await expect(block.getByRole("button", { name: "Show all 12 locations" })).toBeFocused();
  await expect(announced(page, "Showing 6 of 12 Copper Café locations.")).toHaveCount(1);
});

test("chain: a chain with only this location says so", async ({ page }) => {
  const block = await longChain(page, "only");
  await expect(block.locator(".rcl-say")).toHaveText("This is the only active Copper Café location in the City's data, so there's no other location to compare it with.");
  await expect(block.locator(".rcl-row")).toHaveCount(0);
  await expect(block.getByRole("link", { name: /Open the chain's page/ })).toHaveAttribute("href", "/chains/3");
  await audit(page, "chain block, one location");
});

/* ------------------------------------------------------------------ long inspection histories */

type V = { date: string; resultCode: string; violations: { code: string; status?: string; comments?: string }[] };
const pass = (date: string, ...codes: string[]): V => ({ date, resultCode: "HE_Pass", violations: codes.map((code) => ({ code, status: "Corrected" })) });
const fail = (date: string, ...codes: string[]): V => ({ date, resultCode: "HE_Fail", violations: codes.map((code) => ({ code, status: "Cited" })) });
/** 7 visits in the 2 years to the data's as-of date (Nov 1, 2026) + the 3 on file = 10 recent; 22 older back to 2008 */
const ADDED: V[] = [
  pass("2026-07-14", "V-512"), pass("2026-03-02", "V-512"), pass("2026-01-20"), pass("2025-11-05", "V-512"), pass("2025-09-10"),
  pass("2025-03-20", "V-512"), pass("2025-01-15"),
  pass("2023-05-10", "V-512"), pass("2022-11-01"), pass("2022-04-12", "V-512"), pass("2021-10-05"), fail("2021-03-18", "V-302", "V-205"),
  pass("2020-08-20", "V-512"), pass("2020-02-11"), pass("2019-07-09"), pass("2019-01-15"), pass("2018-06-21"), pass("2017-12-05"),
  pass("2017-05-16"), pass("2016-11-08"), pass("2016-04-19"), fail("2015-09-30", "V-110"), pass("2014-10-14"), pass("2013-08-27"),
  fail("2012-07-10", "V-140"), pass("2011-06-07"), pass("2010-05-04"), pass("2009-03-31"), pass("2008-02-26"),
];

/** give ALLSTON 33 visits back to 2008 (the mock keeps them in this tab's sessionStorage) */
async function longHistory(page: Page) {
  await page.goto("/login?latency=0");
  await settled(page);
  await inPage(page, `
    m.getMockControl().signInAs("admin@example.com");
    for (const v of ${JSON.stringify(ADDED)}) await api.adminInspection({ licenseNo: "${ALLSTON}", ...v });
    await api.logout();
  `);
}

const timeline = (page: Page) => top(page).locator(".rx-tl");
const panelDate = (page: Page) => timeline(page).locator('[role="tabpanel"] h3');

test("timeline: a long history starts with the recent visits; Show older / Show fewer; keys move over the slots shown", async ({ page }) => {
  const errors = watchErrors(page);
  await longHistory(page);
  await page.goto(`/r/${ALLSTON}?latency=0`);
  await settled(page);
  const tl = timeline(page);
  const tabs = tl.getByRole("tab");
  await expect(tabs).toHaveCount(10);
  await expect(tl.locator(".rx-tl__more")).toContainText("Showing the 10 most recent of 33 visits, back to Nov 9, 2024");
  await expect(tl.getByRole("button", { name: "Show fewer" })).toHaveCount(0);

  // roving tabindex over the slots shown: End stops at the oldest one shown, ArrowRight there stays
  await tl.locator('[role="tab"][aria-selected="true"]').focus();
  await page.keyboard.press("End");
  await expect(panelDate(page)).toHaveText("November 9, 2024");
  await page.keyboard.press("ArrowRight");
  await expect(panelDate(page)).toHaveText("November 9, 2024");
  await expect(tabs).toHaveCount(10);
  await page.keyboard.press("Home");
  await expect(panelDate(page)).toHaveText("July 14, 2026");
  await expect(tl.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);

  // Show older visits: the next window shows; focus moves to its first visit, which opens; announced politely
  await tl.getByRole("button", { name: "Show older visits (10 more)" }).click();
  await expect(tabs).toHaveCount(20);
  await expect(panelDate(page)).toHaveText("November 29, 2023");
  await expect(tl.locator('[role="tab"][aria-selected="true"]')).toBeFocused();
  await expect(tl.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await expect(announced(page, "10 older visits shown, back to Jan 15, 2019. November 29, 2023: Pass")).toHaveCount(1);
  await expect(tl.locator(".rx-tl__more")).toContainText("Showing the 20 most recent of 33 visits, back to Jan 15, 2019");
  await page.keyboard.press("End");
  await expect(panelDate(page)).toHaveText("January 15, 2019");
  await audit(page, "timeline, 20 of 33 visits");

  // Show fewer: back to the first window; the hidden selection moves to the oldest visit shown; focus on Show older
  await tl.getByRole("button", { name: "Show fewer" }).click();
  await expect(tabs).toHaveCount(10);
  await expect(panelDate(page)).toHaveText("November 9, 2024");
  await expect(tl.getByRole("button", { name: "Show older visits (10 more)" })).toBeFocused();
  await expect(announced(page, "Showing the 10 most recent of 33 visits.")).toHaveCount(1);

  // the selected visit's Older button steps into hidden visits by revealing them
  await tl.getByRole("button", { name: /^Older visit/ }).click();
  await expect(tabs).toHaveCount(20);
  await expect(panelDate(page)).toHaveText("November 29, 2023");
  await expect(tl.locator('[role="tab"][aria-selected="true"]')).toBeFocused();

  // to the end: the last window is the rest; then only Show fewer
  await tl.getByRole("button", { name: "Show older visits (10 more)" }).click();
  await expect(tabs).toHaveCount(30);
  await tl.getByRole("button", { name: "Show older visits (3 more)" }).click();
  await expect(tabs).toHaveCount(33);
  await expect(tl.locator(".rx-tl__more")).toContainText("Showing all 33 visits");
  await expect(tl.getByRole("button", { name: /^Show older visits/ })).toHaveCount(0);
  await expect(tl.locator('[role="tab"][aria-selected="true"]')).toBeFocused();
  await page.keyboard.press("End");
  await expect(panelDate(page)).toHaveText("February 26, 2008");
  await expect(tl.getByRole("button", { name: /^Older visit/ })).toHaveCount(0);
  await audit(page, "timeline, all 33 visits");
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  expect(errors()).toEqual([]);
});

test("timeline: ?visit= an older visit reveals enough to include it and opens it", async ({ page }) => {
  await longHistory(page);
  await page.goto(`/r/${ALLSTON}?visit=2012-07-10&latency=0`);
  await settled(page);
  const tl = timeline(page);
  await expect(tl.getByRole("tab")).toHaveCount(30);
  await expect(tl.locator('[role="tab"][aria-selected="true"]')).toContainText("Jul 10");
  await expect(panelDate(page)).toHaveText("July 10, 2012");
  await expect(tl.getByRole("button", { name: "Show older visits (3 more)" })).toBeVisible();
  await expect(tl.getByRole("button", { name: "Show fewer" })).toBeVisible();
  // the timeline's own short histories are unchanged: every visit shows, no controls
  await page.goto(`/r/${JUNIPER}?visit=2024-07-15`);
  await settled(page);
  await expect(timeline(page).getByRole("tab")).toHaveCount(6);
  await expect(timeline(page).locator(".rx-tl__more")).toHaveCount(0);
});

test("violations: a long history starts with recently seen violations; Show older / Show fewer", async ({ page }) => {
  await longHistory(page);
  await page.goto(`/r/${ALLSTON}?latency=0`);
  await settled(page);
  const sec = top(page).locator('section[data-sec="violations"]');
  await expect(sec).toContainText("City code V-512");
  // a repeat lists its 5 latest dates
  await expect(sec).toContainText("Seen at 7 visits: Jul 14, 2026, Mar 2, 2026, Nov 5, 2025, Mar 20, 2025, May 10, 2023 and 2 earlier");
  await expect(sec).not.toContainText("City code V-302");
  await expect(sec).not.toContainText("City code V-110");
  await expect(sec.locator(".rx-vmore")).toContainText("seen at the 10 most recent visits, back to Nov 9, 2024");

  const older = sec.getByRole("button", { name: /^Show older violations \(\d+ more\)$/ });
  await older.click();
  await expect(sec).toContainText("City code V-302");
  await expect(sec).not.toContainText("City code V-110");
  await expect(older).toBeFocused();
  await expect(announced(page, /older violations? shown, from visits back to Jan 15, 2019\./)).toHaveCount(1);

  await older.click();
  await expect(sec).toContainText("City code V-110");
  await expect(sec).toContainText("City code V-140");
  await expect(sec.locator(".rx-vmore")).toContainText(/^Showing all \d+ violations from 33 visits/);
  await expect(sec.getByRole("button", { name: /^Show older violations/ })).toHaveCount(0);
  await expect(sec.getByRole("button", { name: "Show fewer" })).toBeFocused();
  await expect(announced(page, /older violations? shown: all \d+ violations from 33 visits\./)).toHaveCount(1);
  await audit(page, "violations, all shown");

  await sec.getByRole("button", { name: "Show fewer" }).click();
  await expect(sec).not.toContainText("City code V-110");
  await expect(sec.getByRole("button", { name: /^Show older violations/ })).toBeFocused();
  await expect(announced(page, "Showing violations from the 10 most recent visits.")).toHaveCount(1);
});

/* ------------------------------------------------------------------ reflow */

test("reflow at 320 px: the expanded chain list and a long timeline stay inside", async ({ page }) => {
  test.skip(!isMobile(), "phone project only");
  await page.setViewportSize({ width: 320, height: 700 });
  const block = await longChain(page, [5, 9, 12, 15, 20, 24, 50, null]);
  await block.getByRole("button", { name: "Show all 12 locations" }).click();
  await expect(block.locator(".rcl-row")).toHaveCount(12);
  await noOverflow(page, "chain list at 320 px");

  await longHistory(page);
  await page.goto(`/r/${ALLSTON}?latency=0`);
  await settled(page);
  await timeline(page).getByRole("button", { name: "Show older visits (10 more)" }).click();
  await expect(timeline(page).getByRole("tab")).toHaveCount(20);
  await noOverflow(page, "timeline at 320 px");
  await audit(page, "restaurant at 320 px");
});
