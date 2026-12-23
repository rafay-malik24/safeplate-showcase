/**
 * Bindings, vars and secrets (wrangler.jsonc + `wrangler secret put`; .dev.vars locally), validated with zod on
 * the first request of each isolate. Errors name the setting, never its value.
 */
import { z } from "zod";

export interface Bindings {
  DB: D1Database;
  /** per IP: every /api request */
  API_LIMIT?: RateLimit;
  /** per IP: Google sign-in start + callback */
  AUTH_LIMIT?: RateLimit;
  /** per user: state-changing requests */
  WRITE_LIMIT?: RateLimit;
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** ≥ 32 random characters: signs the sign-in cookie and CSRF tokens */
  SESSION_SECRET: string;
  /** comma-separated Google emails that get the admin role */
  ADMIN_EMAILS?: string;
  /** "1" (local only, with an http://localhost APP_ORIGIN): /auth/dev signs in without Google, for tests */
  DEV_LOGIN?: string;
  /** spend guard (guard.ts): an API token with Account Analytics Read + Workers Scripts Edit */
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  WORKER_NAME?: string;
  /** estimated monthly overage in US dollars at which the guard takes the site offline */
  BUDGET_USD?: string;
  /** day of the month (1–28) your Cloudflare billing cycle starts; the guard counts usage from it */
  BILLING_DAY?: string;
}

const notPlaceholder = (s: string) => !/^change-me/.test(s);

const Schema = z.object({
  APP_ORIGIN: z
    .string()
    .url()
    .transform((u) => new URL(u).origin),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1).refine(notPlaceholder, "still a placeholder"),
  SESSION_SECRET: z.string().min(32, "use at least 32 random characters").refine(notPlaceholder, "still a placeholder"),
  ADMIN_EMAILS: z
    .string()
    .optional()
    .transform((s) => new Set((s ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))),
  DEV_LOGIN: z.string().optional(),
});

export type Config = z.infer<typeof Schema> & {
  /** HTTPS origin: Secure cookies with the __Host- prefix, HSTS */
  secure: boolean;
  devLogin: boolean;
};

let cached: { source: Bindings; config: Config } | null = null;

export class ConfigError extends Error {
  override name = "ConfigError";
}

export function config(env: Bindings): Config {
  if (cached?.source === env) return cached.config;
  const r = Schema.safeParse(env);
  if (!r.success) {
    throw new ConfigError("SafePlate settings are missing or invalid: " + r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  const secure = r.data.APP_ORIGIN.startsWith("https://");
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(r.data.APP_ORIGIN);
  const c: Config = { ...r.data, secure, devLogin: r.data.DEV_LOGIN === "1" && local };
  cached = { source: env, config: c };
  return c;
}
