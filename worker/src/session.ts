/**
 * Server-side sessions. The cookie holds a random 32-byte token; USER_SESSION stores only its SHA-256 (hex).
 * HttpOnly, SameSite=Lax, Path=/, no Domain; Secure with the __Host- prefix on HTTPS. 30-day absolute and 7-day
 * idle expiry, both checked in SQL. A new session is issued on every sign-in (the old one is deleted).
 *
 * CSRF: every state-changing request needs an Origin (or Referer) equal to APP_ORIGIN AND an X-CSRF-Token equal
 * to HMAC(SESSION_SECRET, session hash), fetched from GET /auth/csrf. SameSite=Lax already keeps the cookie off
 * cross-site POSTs; the token and Origin check are the second and third locks.
 */
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Role } from "@safeplate/shared";
import { hex, randomToken, sha256, sign, verify } from "./crypto";
import { nowUtc } from "./data/dates";
import { forbidden, unauthorized } from "./errors";
import type { Ctx, SessionUser } from "./types";

export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;
const IDLE_MS = 7 * 24 * 60 * 60 * 1000;
const TOUCH_MS = 5 * 60 * 1000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const utcAt = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace("T", " ");
export const sessionCookie = (c: Ctx) => (c.var.cfg.secure ? "__Host-sp_session" : "sp_session");
const cookieOpts = (c: Ctx) => ({ path: "/", httpOnly: true, sameSite: "Lax" as const, secure: c.var.cfg.secure });
const tokenHash = async (token: string) => hex(await sha256(token));

function cookieToken(c: Ctx): string | null {
  const raw = getCookie(c, sessionCookie(c));
  return raw && TOKEN_RE.test(raw) ? raw : null;
}

/** Sets c.var.user / sessionHash from a valid session cookie (one indexed lookup; a write at most every 5 min). */
export async function loadSession(c: Ctx): Promise<void> {
  if (c.var.user) return;
  const token = cookieToken(c);
  if (!token) return;
  const hash = await tokenHash(token);
  const row = await c.var.sql.first<{ user_id: number; name: string; email: string; role: Role; last_seen_at: string }>(
    `SELECT s.user_id, u.name, u.email, u.role, s.last_seen_at
     FROM USER_SESSION s JOIN APP_USER u ON u.user_id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND s.last_seen_at > ?`,
    [hash, nowUtc(), utcAt(-IDLE_MS)],
  );
  if (!row) return;
  c.set("user", { userId: row.user_id, name: row.name, email: row.email, role: row.role });
  c.set("sessionHash", hash);
  if (row.last_seen_at < utcAt(-TOUCH_MS)) await c.var.sql.run("UPDATE USER_SESSION SET last_seen_at = ? WHERE token_hash = ?", [nowUtc(), hash]);
}

/** Deletes the request's current session (if any) and issues a new one for userId (fixation-safe). */
export async function startSession(c: Ctx, userId: number): Promise<void> {
  const old = cookieToken(c);
  const token = randomToken();
  await c.var.sql.batch([
    ...(old ? [{ sql: "DELETE FROM USER_SESSION WHERE token_hash = ?", params: [await tokenHash(old)] }] : []),
    { sql: "DELETE FROM USER_SESSION WHERE expires_at <= ? OR last_seen_at <= ?", params: [nowUtc(), utcAt(-IDLE_MS)] },
    { sql: "INSERT INTO USER_SESSION (token_hash, user_id, expires_at) VALUES (?, ?, ?)", params: [await tokenHash(token), userId, utcAt(SESSION_MAX_AGE_S * 1000)] },
  ]);
  setCookie(c, sessionCookie(c), token, { ...cookieOpts(c), maxAge: SESSION_MAX_AGE_S });
}

export async function endSession(c: Ctx): Promise<void> {
  const token = cookieToken(c);
  if (token) await c.var.sql.run("DELETE FROM USER_SESSION WHERE token_hash = ?", [await tokenHash(token)]);
  deleteCookie(c, sessionCookie(c), { ...cookieOpts(c) });
}

export function userOf(c: Ctx): SessionUser {
  if (!c.var.user) throw unauthorized();
  return c.var.user;
}

// ---------- CSRF

const csrfSubject = (c: Ctx) => "csrf|" + (c.var.sessionHash ?? "anon");

export const csrfToken = (c: Ctx) => sign(c.var.cfg.SESSION_SECRET, "csrf", csrfSubject(c));

export async function checkCsrf(c: Ctx): Promise<void> {
  const t = c.req.header("X-CSRF-Token");
  if (!t || !(await verify(c.var.cfg.SESSION_SECRET, "csrf", csrfSubject(c), t)))
    throw forbidden("Your security token is missing or expired. Reload the page and try again.");
}

/** Origin (or, without one, Referer) must be exactly APP_ORIGIN on every state-changing request. */
export function originAllowed(headers: Headers, allowed: string): boolean {
  const origin = headers.get("Origin");
  if (origin) return origin === allowed;
  const referer = headers.get("Referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === allowed;
  } catch {
    return false;
  }
}
