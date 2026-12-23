/**
 * Responsive layout at every width (mock data). Desktop project: each main route at 1280, 1440, 1680, 1920 and 2560 px;
 * phone project: 390 and 320 px. For each: no horizontal overflow (document + page scroller); nothing cut off at the
 * edges (every element not inside a scroller of its own lies within the stage); no sentence crushed into a sliver; on
 * desktop no hidden-scrollbar row hides content without scroll buttons; the page column fills the stage (no big empty
 * sides: gutters at most 64 px until the column reaches its 2400 px cap) and lines up with the top bar; one h1, no
 * console errors, and axe-core WCAG 2.2 A/AA + best practices = 0 violations.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TOP = "#main .sp-layer:not(.is-parked):not([inert])";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const isMobile = () => test.info().project.name === "app-mobile";

/** the main routes (Following and Account also signed in, where they have their widest layouts) */
const ROUTES: { path: string; signedIn?: boolean }[] = [
  { path: "/" }, { path: "/nearby" }, { path: "/search" }, { path: "/search?q=harbor" }, { path: "/r/L-282342" }, { path: "/chains/1" },
  { path: "/insights" }, { path: "/following" }, { path: "/following", signedIn: true }, { path: "/account", signedIn: true }, { path: "/choose" },
];
const DESKTOP = [1280, 1440, 1680, 1920, 2560];
const PHONE = [390, 320];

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
  await expect(top.locator(".sp-scroll__content h1").first()).toBeAttached();
  await expect(top.locator(".sp-screen__skel")).toHaveCount(0);
  await expect(page.locator("#main .sp-layer:not(.is-parked)")).toHaveCount(1);
  await expect(top.locator("[aria-busy='true']")).toHaveCount(0);
  await calm(page);
  await page.waitForTimeout(250);
}

/** every layout measure the gate checks, from inside the page */
function measure(page: Page) {
  return page.evaluate((sel) => {
    const layer = document.querySelector(sel)!;
    const sc = layer.querySelector<HTMLElement>(".sp-scroll");
    const stage = document.querySelector("#main")!.getBoundingClientRect();
    const root = layer.querySelector(".sp-scroll__content") ?? layer;
    const shown = (el: Element) => { const cs = getComputedStyle(el); return cs.display !== "none" && cs.visibility !== "hidden" && !el.closest(".sr-only, [hidden]"); };
    const name = (el: Element) => (typeof el.className === "string" && el.className ? "." + el.className.split(" ").slice(0, 2).join(".") : el.tagName.toLowerCase());
    // inside a scroller / clipper of its own (a carousel, a table wrapper): judged by that box, not the stage
    const ownClip = (el: Element) => {
      for (let p = el.parentElement; p && p !== sc; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    const cut: string[] = [], narrow: string[] = [], hidden: string[] = [];
    for (const el of root.querySelectorAll("*")) {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || !shown(el)) continue;
      if (!ownClip(el) && (b.left < stage.left - 1 || b.right > stage.right + 1 || b.right > window.innerWidth + 1)) cut.push(`${name(el)} ${Math.round(b.left)}..${Math.round(b.right)}`);
      if (/^(P|H1|H2|H3|LI)$/.test(el.tagName) && !el.classList.contains("rr-tile") && (el.textContent ?? "").trim().length >= 25 && b.width < 120 && b.height > 80) narrow.push(name(el));
      if (window.innerWidth >= 768 && el instanceof HTMLElement && /(auto|scroll)/.test(getComputedStyle(el).overflowX) && getComputedStyle(el).scrollbarWidth === "none" && el.scrollWidth - el.clientWidth > 2) {
        const host = el.closest("section, .uk-row, .rx-tl") ?? el.parentElement;
        const ctl = host?.querySelector(".uk-arrows button, .rx-tl__nav button, .ha-cats__nav");
        if (!ctl || !ctl.getBoundingClientRect().width) hidden.push(`${name(el)} hides ${el.scrollWidth - el.clientWidth}px`);
      }
    }
    const out = {
      overflow: Math.max(document.documentElement.scrollWidth - window.innerWidth, sc ? sc.scrollWidth - sc.clientWidth : 0),
      cut: [...new Set(cut)].slice(0, 6), narrow: [...new Set(narrow)].slice(0, 6), hidden: hidden.slice(0, 6),
      stage: stage.width, gutL: null as number | null, gutR: null as number | null, topOffset: null as number | null,
      h1s: [...document.querySelectorAll("h1")].filter((h) => h.getBoundingClientRect().width > 0 || h.closest(".sr-only")).length,
    };
    const main = layer.querySelector(".uk-main");
    if (main && !layer.querySelector(".nb--desk, .rr")) {
      const m = main.getBoundingClientRect(), cs = getComputedStyle(main);
      const l = m.left + parseFloat(cs.paddingLeft), r = m.right - parseFloat(cs.paddingRight);
      out.gutL = l - stage.left;
      out.gutR = stage.right - (sc ? sc.offsetWidth - sc.clientWidth : 0) - r;
      const top = document.querySelector<HTMLElement>(".uk-top");
      if (top) out.topOffset = top.getBoundingClientRect().left + parseFloat(getComputedStyle(top).paddingLeft) - l;
    }
    return out;
  }, TOP);
}

async function check(page: Page, path: string, width: number, axe: boolean) {
  const m = await measure(page);
  const at = `${path} at ${width} px`;
  expect(m.overflow, `horizontal overflow, ${at}`).toBeLessThanOrEqual(1);
  expect(m.cut, `cut off at the edges, ${at}`).toEqual([]);
  expect(m.narrow, `text crushed into a sliver, ${at}`).toEqual([]);
  expect(m.hidden, `a row hides content with no scroll buttons, ${at}`).toEqual([]);
  expect(m.h1s, `one h1, ${at}`).toBe(1);
  if (m.gutL != null && m.gutR != null) {
    // the column fills the stage: 32–64 px gutters (more only once the column reaches its cap), centred
    const cap = Math.max(64, (m.stage - 2400) / 2);
    expect(m.gutL, `left gutter, ${at}`).toBeLessThanOrEqual(cap + 1);
    expect(Math.abs(m.gutL - m.gutR), `centred column, ${at}`).toBeLessThanOrEqual(16); // the page scrollbar sits in the right gutter
    if (m.topOffset != null) expect(Math.abs(m.topOffset), `the top bar lines up with the column, ${at}`).toBeLessThanOrEqual(1);
  }
  if (axe) {
    await calm(page);
    const violations = (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations
      .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !String(n.target).includes("leaflet-marker-icon")) } : v))
      .filter((v) => v.nodes.length);
    const report = violations.map((v) => `${v.id}: ${v.help}\n    ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join("\n    ")}`).join("\n");
    expect(violations, `axe, ${at}\n${report}`).toEqual([]);
  }
}

async function open(page: Page, r: { path: string; signedIn?: boolean }) {
  if (r.signedIn) {
    await page.goto("/login?latency=0");
    await settled(page);
    await page.evaluate(`import("/src/data/client.ts").then((m) => m.getMockControl().signInAs("sam@example.com"))`);
  }
  await page.goto(r.path + (r.path.includes("?") ? "&" : "?") + "latency=0");
  await settled(page);
}

for (const width of DESKTOP) {
  for (const r of ROUTES) {
    test(`wide ${width} px: ${r.path}${r.signedIn ? " (signed in)" : ""}`, async ({ page }) => {
      test.skip(isMobile(), "desktop widths");
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 1000 });
      await open(page, r);
      await check(page, r.path, width, true);
      expect(errors()).toEqual([]);
    });
  }
}

for (const width of PHONE) {
  test(`phone ${width} px: nothing cut off on any main route`, async ({ page }) => {
    test.skip(!isMobile(), "phone widths");
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 800 });
    for (const r of ROUTES) {
      await open(page, r);
      await check(page, r.path, width, false);
    }
  });
}

test("narrow desktop (rail open at 900 px): the Restaurant page stacks its side panel under the name, nothing crushed", async ({ page }) => {
  test.skip(isMobile(), "desktop");
  await page.setViewportSize({ width: 900, height: 1000 });
  await open(page, { path: "/r/L-282342" });
  await check(page, "/r/L-282342", 900, true);
  const [card, aside, tabs] = await Promise.all([".ra-card", ".ra-aside", ".ra-tabs"].map((s) => page.locator(`${TOP} ${s}`).boundingBox()));
  expect(aside!.y).toBeGreaterThan(card!.y + card!.height - 1); // under the name card
  expect(tabs!.y).toBeGreaterThan(aside!.y + aside!.height - 1); // before the sections
  expect(aside!.width).toBeGreaterThan(card!.width - 2); // full width
});

test("desktop: Home's 16 cuisines are one scrolling line, with Back / Forward buttons when it overflows", async ({ page }) => {
  test.skip(isMobile(), "desktop");
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, { path: "/" });
    const tops = await page.locator(`${TOP} .ha-cats .uk-cat`).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tops.length).toBe(16);
    expect(new Set(tops).size, `one line of cuisines at ${width} px`).toBe(1);
    const overflows = await page.locator(`${TOP} .ha-cats`).evaluate((el) => el.scrollWidth > el.clientWidth + 2);
    const forward = page.locator(`${TOP} .ha-cats__nav--on`);
    if (!overflows) {
      await expect(forward).toHaveCount(0);
      continue;
    }
    await expect(page.locator(`${TOP} .ha-cats__nav--back`)).toHaveCount(0); // at the start: nothing to go back to
    const last = page.locator(`${TOP} .ha-cats .uk-cat`).last();
    // Forward disappears once the row reaches its end, so click it only while it's there
    for (let i = 0; i < 10 && (await forward.isVisible()); i++) {
      await forward.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(500); // the smooth scroll settles
    }
    await expect(last).toBeInViewport();
    await expect(page.locator(`${TOP} .ha-cats__nav--back`)).toHaveCount(1);
  }
});
