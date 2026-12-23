/**
 * Sign-in with Google (OpenID Connect, authorization code flow with PKCE). No passwords are stored.
 *
 *   GET /auth/google/start?returnTo=/path  → 302 to Google. state, nonce and the PKCE verifier ride in a short-lived
 *        HttpOnly cookie signed with HMAC(SESSION_SECRET), so nothing is stored server-side before sign-in.
 *   GET /auth/google/callback?code&state   → checks state against the cookie, swaps the code (plus verifier and
 *        client secret) for an ID token at Google's token endpoint, checks its claims, upserts APP_USER by Google's
 *        `sub`, starts a session and redirects to returnTo. Every failure redirects to /login?error=<code>.
 *
 * The ID token comes straight from Google over TLS in the server-to-server token response, so per OIDC Core
 * 3.1.3.7 its signature needn't be checked again; iss, aud, exp, nonce and email_verified are.
 * The admin role comes only from ADMIN_EMAILS (re-applied at every sign-in); nobody can pick a role.
 */
import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { Role } from "@safeplate/shared";
import { b64url, fromB64url, randomToken, sha256, sign, verify } from "../crypto";
import { nowUtc } from "../data/dates";
import { addRoute } from "../route";
import { csrfToken, endSession, startSession, userOf } from "../session";
import type { AppEnv, Ctx } from "../types";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const FLOW_MAX_AGE_S = 10 * 60;

type LoginError = "cancelled" | "expired" | "failed" | "unverified" | "busy";

const oauthCookie = (c: Ctx) => (c.var.cfg.secure ? "__Host-sp_oauth" : "sp_oauth");
const callbackUrl = (c: Ctx) => `${c.var.cfg.APP_ORIGIN}/api/v1/auth/google/callback`;

/** A same-site path to go back to after sign-in: "/x…" only (no "//", "/\", scheme, control characters or /api). */
export function safeReturnTo(raw: string | undefined): string {
  if (!raw || raw.length > 300 || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(raw) || raw.startsWith("/api/") || raw.startsWith("/login")) return "/";
  return raw;
}

const Flow = z.object({ s: z.string(), n: z.string(), v: z.string(), r: z.string(), t: z.number() });
type Flow = z.infer<typeof Flow>;

async function writeFlow(c: Ctx, flow: Flow) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify(flow)));
  const value = `${payload}.${await sign(c.var.cfg.SESSION_SECRET, "oauth-flow", payload)}`;
  setCookie(c, oauthCookie(c), value, { path: "/", httpOnly: true, sameSite: "Lax", secure: c.var.cfg.secure, maxAge: FLOW_MAX_AGE_S });
}

async function readFlow(c: Ctx): Promise<Flow | null> {
  const raw = getCookie(c, oauthCookie(c));
  deleteCookie(c, oauthCookie(c), { path: "/", secure: c.var.cfg.secure });
  if (!raw || raw.length > 2000) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || !(await verify(c.var.cfg.SESSION_SECRET, "oauth-flow", payload, sig))) return null;
  try {
    const flow = Flow.parse(JSON.parse(new TextDecoder().decode(fromB64url(payload))));
    return Date.now() - flow.t <= FLOW_MAX_AGE_S * 1000 ? flow : null;
  } catch {
    return null;
  }
}

const fail = (c: Ctx, error: LoginError) => c.redirect(`/login?error=${error}`, 302);

async function allowed(c: Ctx): Promise<boolean> {
  const limit = c.env.AUTH_LIMIT;
  if (!limit) return true;
  return (await limit.limit({ key: `auth:${c.req.header("CF-Connecting-IP") ?? "local"}` })).success;
}

const Claims = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number(),
  sub: z.string().min(1).max(255),
  nonce: z.string().optional(),
  email: z.string().email().max(254),
  email_verified: z.union([z.boolean(), z.literal("true")]).optional(),
  name: z.string().optional(),
  given_name: z.string().optional(),
});
type Claims = z.infer<typeof Claims>;

function decodeIdToken(token: string): Claims | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const r = Claims.safeParse(JSON.parse(new TextDecoder().decode(fromB64url(part))));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

function displayName(claims: Pick<Claims, "name" | "given_name" | "email">): string {
  const n = (claims.name ?? claims.given_name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  const name = n || claims.email.split("@")[0] || "SafePlate user";
  return [...name].slice(0, 80).join("").trim();
}

/** Creates or updates the account for a Google identity; the role is re-derived from ADMIN_EMAILS every time. */
async function upsertUser(c: Ctx, sub: string, email: string, name: string): Promise<number> {
  const admin = c.var.cfg.ADMIN_EMAILS.has(email.toLowerCase());
  const role: Role = admin ? "admin" : "diner";
  const row = await c.var.sql.first<{ user_id: number }>(
    `INSERT INTO APP_USER (google_sub, name, email, role, last_login_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (google_sub) DO UPDATE SET
       name = excluded.name, email = excluded.email, last_login_at = excluded.last_login_at,
       role = CASE WHEN excluded.role = 'admin' THEN 'admin' WHEN APP_USER.role = 'admin' THEN 'diner' ELSE APP_USER.role END
     RETURNING user_id`,
    [sub, name, email.toLowerCase(), role, nowUtc()],
  );
  if (!row) throw new Error("user upsert returned no row");
  return row.user_id;
}

export default function auth(app: Hono<AppEnv>) {
  app.get("/auth/google/start", async (c) => {
    if (!(await allowed(c))) return fail(c, "busy");
    const verifier = randomToken();
    const flow: Flow = { s: randomToken(), n: randomToken(), v: verifier, r: safeReturnTo(c.req.query("returnTo")), t: Date.now() };
    await writeFlow(c, flow);
    const url = new URL(GOOGLE_AUTH);
    url.search = new URLSearchParams({
      client_id: c.var.cfg.GOOGLE_CLIENT_ID,
      redirect_uri: callbackUrl(c),
      response_type: "code",
      scope: "openid email profile",
      state: flow.s,
      nonce: flow.n,
      code_challenge: b64url(await sha256(verifier)),
      code_challenge_method: "S256",
      prompt: "select_account",
    }).toString();
    return c.redirect(url.toString(), 302);
  });

  app.get("/auth/google/callback", async (c) => {
    if (!(await allowed(c))) return fail(c, "busy");
    const flow = await readFlow(c);
    const q = c.req.query();
    if (q.error) return fail(c, q.error === "access_denied" ? "cancelled" : "failed");
    if (!flow) return fail(c, "expired");
    if (!q.state || q.state !== flow.s || !q.code || q.code.length > 2048) return fail(c, "failed");

    let idToken: string | undefined;
    try {
      const res = await fetch(GOOGLE_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          code: q.code,
          client_id: c.var.cfg.GOOGLE_CLIENT_ID,
          client_secret: c.var.cfg.GOOGLE_CLIENT_SECRET,
          redirect_uri: callbackUrl(c),
          grant_type: "authorization_code",
          code_verifier: flow.v,
        }),
      });
      if (!res.ok) {
        console.warn(JSON.stringify({ msg: "google token exchange failed", status: res.status }));
        return fail(c, "failed");
      }
      idToken = ((await res.json()) as { id_token?: unknown }).id_token as string | undefined;
    } catch (err) {
      console.warn(JSON.stringify({ msg: "google token exchange error", error: String(err).slice(0, 200) }));
      return fail(c, "failed");
    }
    const claims = typeof idToken === "string" ? decodeIdToken(idToken) : null;
    const aud = claims ? (Array.isArray(claims.aud) ? claims.aud : [claims.aud]) : [];
    if (!claims || !ISSUERS.has(claims.iss) || !aud.includes(c.var.cfg.GOOGLE_CLIENT_ID) || claims.exp * 1000 < Date.now() - 60_000 || claims.nonce !== flow.n)
      return fail(c, "failed");
    if (claims.email_verified !== true && claims.email_verified !== "true") return fail(c, "unverified");

    const userId = await upsertUser(c, claims.sub, claims.email, displayName(claims));
    await startSession(c, userId);
    return c.redirect(flow.r, 302);
  });

  /** Local testing only (DEV_LOGIN=1 with an http://localhost APP_ORIGIN): signs in as any email, no Google. */
  app.get("/auth/dev", async (c) => {
    if (!c.var.cfg.devLogin) return c.json({ error: { code: "not_found", message: "We couldn't find that." } }, 404);
    const email = z.string().email().max(254).safeParse(c.req.query("email"));
    if (!email.success) return c.json({ error: { code: "validation_error", message: "email: a valid email is required" } }, 400);
    const userId = await upsertUser(c, `dev:${email.data.toLowerCase()}`, email.data, displayName({ name: c.req.query("name"), email: email.data }));
    await startSession(c, userId);
    return c.redirect(safeReturnTo(c.req.query("returnTo")), 302);
  });

  addRoute(app, "me", async ({ c }) => userOf(c));

  addRoute(app, "csrf", async ({ c }) => ({ token: await csrfToken(c) }), { session: true });

  addRoute(app, "logout", async ({ c }) => {
    await endSession(c);
    return { ok: true as const };
  });
}
