/**
 * README screenshots of the real app (npm run dev: API + loaded MySQL), light theme, into docs/images/screens/*.webp.
 *   node scripts/docs-images/screenshots.mjs              every shot
 *   node scripts/docs-images/screenshots.mjs home area    only these
 * Desktop 1440x900 at 1x, phone 390x844 at 2x. Reduced motion, so the preloader and entrance animations are skipped
 * and every frame is final. The Following shot registers a throwaway account through the API, follows two places,
 * and deletes the account afterwards (DELETE /me with the CSRF token; cascades follows and alerts). It never records
 * an inspection.
 */
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { OUT, launch, pngToWebp } from "./lib.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const DIR = resolve(OUT, "screens");
mkdirSync(DIR, { recursive: true });

const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// places used below (license numbers from the City data)
const PLACE = "560159"; // an independent dessert shop near Northeastern with a mixed history
const CHAIN_PLACE = "144417"; // a Starbucks in Fenway (chain comparison block)
const FOLLOW = ["560159", "159490"];

/** waits until the screen has data: no skeletons, visible images decoded, map tiles in, fonts ready, toasts gone */
async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  const ok = await page
    .waitForFunction(() => !document.querySelector(".uk-skel, .sp-screen__skel, [aria-busy='true']"), null, { timeout: 20_000 })
    .then(() => true, () => false);
  if (!ok) console.warn("  ! a loading skeleton is still showing");
  await page
    .waitForFunction(() => {
      const inView = (el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0;
      };
      const imgs = [...document.images].filter(inView);
      const tiles = [...document.querySelectorAll(".leaflet-tile")].filter(inView);
      return imgs.every((i) => i.complete && i.naturalWidth > 0) && tiles.every((t) => t.classList.contains("leaflet-tile-loaded"));
    }, null, { timeout: 20_000 })
    .catch(() => console.warn("  ! some images or tiles did not load"));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !document.querySelector(".ov-snack.is-in"), null, { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(800);
}

/**
 * Scrolls `selector` to the top of the app's scroll area (the shell scrolls div.sp-scroll, not the window), then
 * back by whatever sticky bar covers it plus `gap`.
 */
async function scrollToSection(page, selector, gap = 16) {
  await page.evaluate(
    ({ selector, gap }) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error("not found: " + selector);
      let scroller = el.parentElement;
      while (scroller && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
      scroller ??= document.scrollingElement;
      const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
      scroller.scrollTop += el.getBoundingClientRect().top - top;
      // sticky bars inside the scroller that now overlap the target's top edge
      const y = el.getBoundingClientRect().top;
      let cover = 0;
      for (const s of scroller.querySelectorAll("*")) {
        const p = getComputedStyle(s).position;
        if (p !== "sticky" && p !== "fixed") continue;
        const r = s.getBoundingClientRect();
        if (r.width > 200 && r.top <= y + 1 && r.bottom > y) cover = Math.max(cover, r.bottom - y);
      }
      scroller.scrollTop -= cover + gap;
    },
    { selector, gap },
  );
  await page.waitForTimeout(500);
}

const api = (page, method, path, body) =>
  page.evaluate(
    async ({ method, path, body }) => {
      const { token } = await (await fetch("/api/v1/auth/csrf")).json();
      const r = await fetch("/api/v1" + path, {
        method,
        headers: { "X-CSRF-Token": token, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return r.status;
    },
    { method, path, body },
  );

const SHOTS = [
  { name: "home", device: DESKTOP, url: "/" },
  { name: "nearby", device: DESKTOP, url: "/nearby" },
  { name: "search-pizza", device: DESKTOP, url: "/search?q=pizza" },
  {
    name: "search-suggest", device: DESKTOP, url: "/search",
    async act(page) {
      const box = page.locator("main input[type=search]").first();
      await box.click();
      await box.pressSequentially("burg", { delay: 140 });
      await page.locator("[role=listbox] [role=option]").first().waitFor({ timeout: 15_000 });
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(900);
    },
    keepFocus: true,
  },
  { name: "restaurant", device: DESKTOP, url: `/r/${PLACE}` },
  {
    name: "restaurant-inspections", device: DESKTOP, url: `/r/${PLACE}`,
    async act(page) {
      // the page's own section tab: scrolls the way the app does and marks the tab current
      await page.locator("a.ra-tab[data-sec=inspections]").click();
      await page.waitForTimeout(600);
    },
  },
  {
    name: "chain-compare", device: DESKTOP, url: `/r/${CHAIN_PLACE}`,
    async act(page) {
      await page.locator(".rcl-list").first().waitFor({ timeout: 15_000 });
      await scrollToSection(page, ".rd-card:has(.rcl-list)", 24);
    },
  },
  { name: "area", device: DESKTOP, url: "/area" },
  { name: "insights", device: DESKTOP, url: "/insights" },
  {
    name: "following", device: DESKTOP, url: "/",
    async act(page, ctx) {
      // shown on the page (Email alerts card), so short; the account is deleted right after the shot
      const email = `sam.${Date.now().toString(36).slice(-5)}@example.com`;
      const password = `Docs-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      const reg = await api(page, "POST", "/auth/register", { name: "Sam", email, password });
      if (reg !== 200) throw new Error("register failed: " + reg);
      ctx.cleanup = async () => {
        const del = await api(page, "DELETE", "/me");
        console.log(`  temporary account deleted (DELETE /me → ${del})`);
        if (del !== 200) throw new Error("account delete failed: " + del);
      };
      for (const licenseNo of FOLLOW) {
        const s = await api(page, "POST", "/me/follows", { licenseNo });
        if (s !== 200) throw new Error(`follow ${licenseNo} failed: ${s}`);
      }
      await page.goto(BASE + "/following");
      await settle(page);
    },
  },
  { name: "sign-in", device: DESKTOP, url: "/login" },

  { name: "phone-home", device: PHONE, url: "/" },
  { name: "phone-nearby", device: PHONE, url: "/nearby" },
  { name: "phone-restaurant", device: PHONE, url: `/r/${PLACE}` },
];

const only = process.argv.slice(2);
const todo = SHOTS.filter((s) => only.length === 0 || only.includes(s.name));
if (todo.length === 0) throw new Error("no shot named " + only.join(", "));

const ping = await fetch(BASE + "/api/v1/health").then((r) => r.json()).catch(() => null);
if (ping?.db !== "up") throw new Error(`The app at ${BASE} is not answering with the real database (npm run dev).`);

const browser = await launch();
const encoder = await browser.newPage();
for (const shot of todo) {
  const context = await browser.newContext({ ...shot.device, colorScheme: "light", reducedMotion: "reduce", locale: "en-US", timezoneId: "America/New_York" });
  const page = await context.newPage();
  const ctx = {};
  try {
    await page.goto(BASE + shot.url);
    await settle(page);
    if (shot.act) {
      await shot.act(page, ctx);
      await settle(page);
    }
    if (!shot.keepFocus) await page.evaluate(() => document.activeElement?.blur?.());
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    const webp = await pngToWebp(encoder, png, shot.device === PHONE ? 0.8 : 0.84);
    const file = resolve(DIR, shot.name + ".webp");
    writeFileSync(file, webp);
    console.log(`${shot.name}.webp ${Math.round(statSync(file).size / 1024)} KB`);
  } finally {
    if (ctx.cleanup) await ctx.cleanup();
    await context.close();
  }
}
await browser.close();
