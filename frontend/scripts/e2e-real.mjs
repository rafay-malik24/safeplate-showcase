/**
 * End-to-end smoke test against the REAL stack (`npm run dev`: the Worker on local D1 + Vite), not the mock.
 *   node frontend/scripts/e2e-real.mjs            (from the repo root; needs the dev servers running)
 * Visits every route at phone and desktop width, fails on console errors, failed requests (except the expected
 * 401 from /auth/me while signed out) and axe violations, then walks the signed-in flow: sign in through the
 * local-only /auth/dev route (DEV_LOGIN=1 in worker/.dev.vars; production signs in with Google),
 * follow a place, write a review, check Following, and delete the account again (cascades its follows,
 * reviews and alerts, so nothing is left behind). It never records an inspection on a real restaurant.
 */
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const problems = [];
const note = (m) => { problems.push(m); console.log("  ✗ " + m); };

async function firstLicense() {
  const r = await fetch(`${BASE}/api/v1/establishments/nearby?lat=42.3398&lng=-71.0892&radius=800&limit=5`);
  const j = await r.json();
  return j.items.find((x) => x.latestResult)?.licenseNo ?? j.items[0].licenseNo;
}
async function chainId() {
  const j = await (await fetch(`${BASE}/api/v1/chains`)).json();
  return j.items.sort((a, b) => b.locationCount - a.locationCount)[0].chainId;
}

function watch(page, label) {
  page.on("console", (m) => { if (m.type() === "error" && !/401|Unauthorized/.test(m.text())) note(`${label} console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => note(`${label} pageerror: ${e.message.slice(0, 200)}`));
  page.on("response", (r) => {
    const u = r.url();
    if (!u.includes("/api/")) return;
    if (r.status() >= 400 && !(r.status() === 401 && /auth\/me|me\/(follows|alerts)/.test(u))) note(`${label} ${r.status()} ${u.replace(BASE, "").replace(/lat=[^&]+&lng=[^&]+/, "lat=…&lng=…")}`);
  });
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))).catch(() => {});
}

const lic = await firstLicense();
const chain = await chainId();
const routes = ["/", "/nearby", "/search", "/search?q=pizza", "/search?viol=pests&noviol=temperature", "/choose", `/r/${lic}`,
  `/chains/${chain}`, "/insights", "/area", "/following", "/account", "/login", "/register", "/about", "/privacy", "/terms", "/nope"];

const browser = await chromium.launch();
for (const vp of [{ name: "phone", width: 390, height: 844 }, { name: "desktop", width: 1440, height: 900 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  watch(page, vp.name);
  for (const r of routes) {
    await page.goto(BASE + r);
    await settle(page);
    const h1 = (await page.locator("h1").first().textContent().catch(() => null))?.trim();
    const errorState = await page.getByText(/didn't load|couldn't load|something went wrong/i).count();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const v = axe.violations.map((x) => `${x.id}(${x.nodes.length})`);
    console.log(`${vp.name.padEnd(7)} ${r.padEnd(40)} h1="${(h1 ?? "").slice(0, 40)}"${errorState ? " ERROR-STATE" : ""}${overflow > 1 ? ` overflow=${overflow}` : ""}${v.length ? " axe:" + v.join(",") : ""}`);
    if (errorState) note(`${vp.name} ${r} shows an error state`);
    if (overflow > 1) note(`${vp.name} ${r} overflows by ${overflow}px`);
    if (v.length) note(`${vp.name} ${r} axe ${v.join(",")}`);
  }
  await ctx.close();
}

// ---- signed-in flow (desktop)
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const page = await ctx.newPage();
watch(page, "flow");
const email = `e2e-${Date.now()}@example.com`;
await page.goto(`${BASE}/api/v1/auth/dev?email=${encodeURIComponent(email)}&name=E2E%20Tester&returnTo=%2Faccount`);
await settle(page);
const me = await page.evaluate(async () => (await fetch("/api/v1/auth/me")).status);
console.log("flow    dev sign-in → /auth/me", me);
if (me !== 200) note("dev sign-in did not sign in (is DEV_LOGIN=1 set in worker/.dev.vars?)");

await page.goto(`${BASE}/r/${lic}`);
await settle(page);
const placeName = (await page.locator("h1").first().textContent()).trim();
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const followBtn = page.locator("main").getByRole("button", { name: new RegExp(`^Follow ${esc(placeName)}$`, "i") }).first();
if (await followBtn.count()) { await followBtn.click(); await settle(page); } else note("no Follow button on the restaurant page");
const follows = await page.evaluate(async () => (await (await fetch("/api/v1/me/follows")).json()).items.length);
console.log("flow    follow → follows:", follows);
if (follows !== 1) note(`expected 1 follow, got ${follows}`);

const rating = page.getByRole("radiogroup", { name: /your rating/i }).getByRole("radio", { name: /4/ }).first();
if (await rating.count()) {
  await rating.check({ force: true });
  await page.getByLabel("Your review").fill("Quick lunch, clean counter, friendly staff.");
  await page.getByRole("button", { name: /^(post|update) review$/i }).click();
  await settle(page);
  const reviews = await page.evaluate(async (l) => (await (await fetch(`/api/v1/establishments/${l}/reviews`)).json()).items.filter((r) => r.mine).length, lic);
  console.log("flow    review → mine:", reviews);
  if (reviews !== 1) note("review not saved");
} else note("no rating input on the restaurant page");

await page.goto(BASE + "/following");
await settle(page);
const followingText = await page.locator("main").innerText();
console.log("flow    /following shows the place:", followingText.length > 50);

// delete the account (cascades follow + review), through the API with the page's CSRF token
const del = await page.evaluate(async () => {
  const { token } = await (await fetch("/api/v1/auth/csrf")).json();
  return (await fetch("/api/v1/me", { method: "DELETE", headers: { "X-CSRF-Token": token } })).status;
});
console.log("flow    delete account →", del);
if (del !== 200) note("account delete failed");
const after = await page.evaluate(async (l) => (await (await fetch(`/api/v1/establishments/${l}/reviews`)).json()).items.length, lic);
console.log("flow    reviews left on the place after delete:", after);

await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s)` : "\nALL CLEAN");
process.exit(problems.length ? 1 : 0);
