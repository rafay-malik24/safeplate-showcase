/**
 * The /api/v1 app. Static files (the React build) never reach this code: wrangler.jsonc serves them first and
 * sends only /api/* here.
 *
 * Every request: security headers, settings check, the kill-switch flag, a per-IP rate limit.
 * Every state change (POST/DELETE): Origin must equal APP_ORIGIN, then the session, the CSRF token and a per-user
 * write limit. Routes come straight from the shared route table, in its order (so /establishments/nearby is
 * registered before /establishments/:licenseNo).
 */
import { Hono } from "hono";
import { routePath } from "hono/route";
import { cache } from "./cache";
import { d1Sql } from "./db";
import { config, ConfigError } from "./env";
import { AppError, forbidden, rateLimited, toAppError } from "./errors";
import admin from "./routes/admin";
import auth from "./routes/auth";
import data from "./routes/data";
import establishments from "./routes/establishments";
import me from "./routes/me";
import { checkCsrf, loadSession, originAllowed } from "./session";
import type { AppEnv } from "./types";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const clientIp = (h: (name: string) => string | undefined) => h("CF-Connecting-IP") ?? "local";

const app = new Hono<AppEnv>().basePath("/api/v1");

app.use("*", async (c, next) => {
  await next();
  const h = c.res.headers;
  if (!h.has("Cache-Control")) h.set("Cache-Control", "no-store");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  h.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  h.set("X-Frame-Options", "DENY");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  if (new URL(c.req.url).protocol === "https:") h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
});

app.use("*", async (c, next) => {
  c.set("cfg", config(c.env));
  c.set("sql", d1Sql(c.env.DB));
  c.set("user", null);
  c.set("sessionHash", null);

  const killed = await cache.get("killed", () => c.var.sql.first<{ value: string }>("SELECT value FROM SETTING WHERE key = 'killed'"), 60_000);
  if (killed) throw new AppError(503, "unavailable", "SafePlate is paused for maintenance. Try again later.");

  const ip = clientIp((n) => c.req.header(n));
  if (c.env.API_LIMIT && !(await c.env.API_LIMIT.limit({ key: `ip:${ip}` })).success) throw rateLimited();

  if (!SAFE.has(c.req.method)) {
    if (!originAllowed(c.req.raw.headers, c.var.cfg.APP_ORIGIN)) throw forbidden("This request didn't come from SafePlate.");
    await loadSession(c);
    await checkCsrf(c);
    const who = c.var.user ? `user:${c.var.user.userId}` : `ip:${ip}`;
    if (c.env.WRITE_LIMIT && !(await c.env.WRITE_LIMIT.limit({ key: who })).success) throw rateLimited();
  }
  await next();
});

data(app); // health, meta first (route-table order), then lookups and insights
establishments(app);
auth(app);
me(app);
admin(app);

app.notFound((c) => c.json({ error: { code: "not_found", message: "We couldn't find that." } }, 404));

app.onError((err, c) => {
  if (err instanceof ConfigError) {
    console.error(JSON.stringify({ msg: err.message }));
    return c.json({ error: { code: "server_error", message: "SafePlate isn't set up correctly yet." } }, 500);
  }
  const e = toAppError(err);
  if (e.status >= 500 && !(err instanceof AppError)) {
    console.error(JSON.stringify({ msg: "unhandled error", method: c.req.method, route: routePath(c), error: err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500) }));
  }
  if (e.status === 429) c.header("Retry-After", "60");
  return c.json({ error: { code: e.code, message: e.message } }, e.status as 400);
});

export default app;
