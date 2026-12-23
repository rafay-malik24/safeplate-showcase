import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { b64url } from "../src/crypto";
import { safeReturnTo } from "../src/routes/auth";
import { ADMIN, harness, Jar, ORIGIN, send, signIn, type Harness } from "./setup";

let h: Harness;
beforeAll(async () => {
  h = await harness();
}, 60_000);
afterAll(() => h?.dispose());
afterEach(() => vi.unstubAllGlobals());

const json = async <T = any>(r: Response) => (await r.json()) as T;

describe("public data", () => {
  it("health, meta and lookups answer from D1 and the snapshots", async () => {
    expect(await json(await h.req("/health"))).toEqual({ status: "ok", db: "up" });
    const meta = await json(await h.req("/meta"));
    expect(meta.asOf).toBe("2026-11-02");
    expect((await json(await h.req("/chains"))).items).toEqual([{ chainId: 1, chainName: "Test Chain", locationCount: 2 }]);
    expect((await json(await h.req("/neighborhoods"))).items.length).toBeGreaterThan(0);
  });

  it("nearby, search and suggest run on the cached catalog", async () => {
    const near = await json(await h.req("/establishments/nearby?lat=42.3601&lng=-71.0589&radius=800&limit=5"));
    expect(near.items.map((x: any) => x.licenseNo)).toEqual(["L-1", "L-2"]);
    const search = await json(await h.req("/establishments/search?q=noodle&limit=5"));
    expect(search.items[0].licenseNo).toBe("L-3");
    const sug = await json(await h.req("/establishments/suggest?q=harb"));
    expect(sug.places[0].latestResult).not.toBeNull();
  });

  it("hostile search text is just text: normal answers, never errors or extra rows", async () => {
    for (const q of ["' OR 1=1 --", "\"); DROP TABLE ESTABLISHMENT; --", "%", "_", "*", "\\", "harbor' UNION SELECT * FROM APP_USER --"]) {
      const r = await h.req(`/establishments/search?q=${encodeURIComponent(q)}&limit=50`);
      expect(r.status, q).toBe(200);
      expect((await json(r)).items.length, q).toBeLessThanOrEqual(3);
      const s = await h.req(`/establishments/suggest?q=${encodeURIComponent(q)}`);
      expect([200, 400], q).toContain(s.status);
    }
    expect((await h.env.DB.prepare("SELECT COUNT(*) AS n FROM ESTABLISHMENT").first<{ n: number }>())?.n).toBe(3);
  });

  it("detail carries the derived latest result and risk", async () => {
    const d = await json(await h.req("/establishments/L-1"));
    expect(d.latestResult).toMatchObject({ code: "HE_Fail", category: "fail", violationCount: 2 });
    expect(typeof d.riskScore).toBe("number");
  });

  it("security headers on every answer; public GETs cache for a minute, everything else no-store", async () => {
    const r = await h.req("/meta");
    expect(r.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect((await h.req("/auth/csrf")).headers.get("Cache-Control")).toBe("no-store");
    expect((await h.req("/auth/me")).headers.get("Cache-Control")).toBe("no-store");
  });

  it("bad input is a 400 with the field named; unknown paths a JSON 404", async () => {
    const bad = await h.req("/establishments/nearby?lat=10&lng=-71&radius=800");
    expect(bad.status).toBe(400);
    expect((await json(bad)).error.message).toMatch(/^lat:/);
    const nf = await h.req("/nope");
    expect(nf.status).toBe(404);
    expect(await json(nf)).toEqual({ error: { code: "not_found", message: "We couldn't find that." } });
  });
});

describe("sessions, CSRF and access control", () => {
  it("signed out: 401 on user routes", async () => {
    expect((await h.req("/auth/me")).status).toBe(401);
    expect((await h.req("/me/follows")).status).toBe(401);
  });

  it("the admin role comes only from ADMIN_EMAILS", async () => {
    const a = await signIn(h, ADMIN, "Ada");
    expect((await json(await h.req("/auth/me", { jar: a.jar }))).role).toBe("admin");
    const d = await signIn(h, "diner@example.test");
    expect((await json(await h.req("/auth/me", { jar: d.jar }))).role).toBe("diner");
    const r = await send(h, "POST", "/admin/inspections", d, { licenseNo: "L-3", date: "2026-11-01", resultCode: "HE_Pass", violations: [] });
    expect(r.status).toBe(403);
  });

  it("the session cookie is HttpOnly, SameSite=Lax and holds only an opaque token", async () => {
    const jar = new Jar();
    const r = await h.req(`/auth/dev?email=cookie@example.test`, { jar });
    const cookie = r.headers.getSetCookie().find((c) => c.startsWith("sp_session="))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/^sp_session=[A-Za-z0-9_-]{43};/);
  });

  it("a state change needs the same Origin and a CSRF token bound to the session", async () => {
    const s = await signIn(h, "csrf@example.test");
    const body = JSON.stringify({ licenseNo: "L-1" });
    const ct = { "Content-Type": "application/json" };
    expect((await h.req("/me/follows", { method: "POST", jar: s.jar, headers: { ...ct, Origin: ORIGIN }, body })).status).toBe(403);
    expect((await h.req("/me/follows", { method: "POST", jar: s.jar, headers: { ...ct, Origin: "https://evil.example", "X-CSRF-Token": s.token }, body })).status).toBe(403);
    expect((await h.req("/me/follows", { method: "POST", jar: s.jar, headers: { ...ct, "X-CSRF-Token": s.token }, body })).status).toBe(403); // no Origin, no Referer
    const anon = (await json(await h.req("/auth/csrf"))).token as string; // a signed-out token doesn't work for a session
    expect((await send(h, "POST", "/me/follows", { jar: s.jar, token: anon }, { licenseNo: "L-1" })).status).toBe(403);
    expect((await send(h, "POST", "/me/follows", s, { licenseNo: "L-1" })).status).toBe(200);
  });

  it("JSON only, 32 KB at most", async () => {
    const s = await signIn(h, "body@example.test");
    const r415 = await h.req("/me/follows", { method: "POST", jar: s.jar, headers: { Origin: ORIGIN, "X-CSRF-Token": s.token, "Content-Type": "text/plain" }, body: "{}" });
    expect(r415.status).toBe(415);
    const r413 = await send(h, "POST", "/establishments/L-1/reviews", s, { rating: 5, body: "x".repeat(40_000) });
    expect(r413.status).toBe(413);
  });

  it("one person can't read, mark or remove another's rows", async () => {
    const admin = await signIn(h, ADMIN);
    const sam = await signIn(h, "sam@example.test", "Sam");
    const eve = await signIn(h, "eve@example.test", "Eve");
    await send(h, "POST", "/me/follows", sam, { licenseNo: "L-2" });
    const made = await json(await send(h, "POST", "/admin/inspections", admin, { licenseNo: "L-2", date: "2026-11-01", resultCode: "HE_Fail", violations: [{ code: "V-PEST", status: "Fail" }] }));
    expect(made.alertsCreated).toBeGreaterThanOrEqual(1);
    const alerts = await json(await h.req("/me/alerts", { jar: sam.jar }));
    const mine = alerts.items.find((a: any) => a.inspectionId === made.inspectionId);
    expect(mine).toMatchObject({ licenseNo: "L-2", isRead: false, previousResult: { code: "HE_Pass" } });
    expect((await json(await h.req("/me/alerts", { jar: eve.jar }))).items).toEqual([]);
    expect((await send(h, "POST", `/me/alerts/${mine.alertId}/read`, eve)).status).toBe(404);
    expect((await send(h, "POST", `/me/alerts/${mine.alertId}/read`, sam)).status).toBe(200);
    await send(h, "DELETE", "/me/follows/L-2", eve); // Eve's unfollow can't touch Sam's follow
    expect((await json(await h.req("/me/follows", { jar: sam.jar }))).items.map((f: any) => f.licenseNo)).toContain("L-2");
    // the place's stored values were derived again
    expect((await json(await h.req("/establishments/L-2"))).latestResult).toMatchObject({ code: "HE_Fail", date: "2026-11-01" });
  });

  it("reviews: one per person (posting again replaces it); admins can remove one", async () => {
    const s = await signIn(h, "reviewer@example.test", "Rev");
    await send(h, "POST", "/establishments/L-3/reviews", s, { rating: 2, body: "Slow." });
    const r2 = await json(await send(h, "POST", "/establishments/L-3/reviews", s, { rating: 4, body: "Better now." }));
    const list = await json(await h.req("/establishments/L-3/reviews", { jar: s.jar }));
    expect(list.items.filter((x: any) => x.mine)).toEqual([expect.objectContaining({ rating: 4, body: "Better now." })]);
    const admin = await signIn(h, ADMIN);
    expect((await send(h, "DELETE", `/admin/reviews/${r2.reviewId}`, s)).status).toBe(403);
    expect((await send(h, "DELETE", `/admin/reviews/${r2.reviewId}`, admin)).status).toBe(200);
  });

  it("logout ends the session; DELETE /me removes the account and everything it owns", async () => {
    const s = await signIn(h, "leaver@example.test", "Leaver");
    await send(h, "POST", "/me/follows", s, { licenseNo: "L-1" });
    await send(h, "POST", "/establishments/L-1/reviews", s, { rating: 5, body: "Great." });
    expect((await send(h, "DELETE", "/me", s)).status).toBe(200);
    expect((await h.req("/auth/me", { jar: s.jar })).status).toBe(401);
    const left = await h.env.DB.prepare("SELECT (SELECT COUNT(*) FROM APP_USER WHERE email = 'leaver@example.test') + (SELECT COUNT(*) FROM REVIEW WHERE body = 'Great.') AS n").first<{ n: number }>();
    expect(left?.n).toBe(0);

    const t = await signIn(h, "out@example.test");
    expect((await send(h, "POST", "/auth/logout", t)).status).toBe(200);
    expect((await h.req("/auth/me", { jar: t.jar })).status).toBe(401);
  });
});

describe("Google sign-in", () => {
  const decodeFlow = (jar: Jar) => JSON.parse(Buffer.from(jar.cookies.get("sp_oauth")!.split(".")[0]!, "base64url").toString("utf8"));
  const idToken = (claims: Record<string, unknown>) => `${b64url(new TextEncoder().encode('{"alg":"RS256"}'))}.${b64url(new TextEncoder().encode(JSON.stringify(claims)))}.sig`;
  const googleSays = (claims: Record<string, unknown>) => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ id_token: idToken(claims), access_token: "x" }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  async function start(returnTo = "/me/follows") {
    const jar = new Jar();
    const r = await h.req(`/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`, { jar });
    return { jar, r, flow: decodeFlow(jar) };
  }
  const good = (flow: any, extra: Record<string, unknown> = {}) => ({
    iss: "https://accounts.google.com", aud: h.env.GOOGLE_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600, sub: "google-sub-123",
    nonce: flow.n, email: "Grace@Example.test", email_verified: true, name: "Grace Hopper", ...extra,
  });

  it("start: redirects to Google with PKCE S256, state and nonce; the flow cookie is HttpOnly and short-lived", async () => {
    const { r, flow } = await start();
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.get("Location")!);
    expect(loc.origin + loc.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    expect(loc.searchParams.get("state")).toBe(flow.s);
    expect(loc.searchParams.get("nonce")).toBe(flow.n);
    expect(loc.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/v1/auth/google/callback`);
    expect(loc.searchParams.get("code_challenge")).not.toContain(flow.v);
    const cookie = r.headers.getSetCookie().find((c) => c.startsWith("sp_oauth="))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Max-Age=600/);
  });

  it("callback: signs in, upserts by Google's sub, returns to the saved path", async () => {
    const { jar, flow } = await start("/r/L-1");
    const fetchMock = googleSays(good(flow));
    const r = await h.req(`/auth/google/callback?state=${flow.s}&code=abc`, { jar });
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("/r/L-1");
    const sent = new URLSearchParams(String(fetchMock.mock.calls[0]![1]!.body));
    expect(sent.get("code_verifier")).toBe(flow.v);
    expect(sent.get("grant_type")).toBe("authorization_code");
    vi.unstubAllGlobals();
    const me = await json(await h.req("/auth/me", { jar }));
    expect(me).toMatchObject({ name: "Grace Hopper", email: "grace@example.test", role: "diner" });
    // a second sign-in with the same sub is the same account, even with a new name
    const again = await start();
    googleSays(good(again.flow, { name: "Rear Admiral Hopper" }));
    await h.req(`/auth/google/callback?state=${again.flow.s}&code=def`, { jar: again.jar });
    vi.unstubAllGlobals();
    expect(await json(await h.req("/auth/me", { jar: again.jar }))).toMatchObject({ userId: me.userId, name: "Rear Admiral Hopper" });
  });

  it("callback refuses a wrong state, a missing or forged cookie, a wrong nonce, audience or issuer, an unverified email", async () => {
    const fail = async (mutate: (s: Awaited<ReturnType<typeof start>>) => { path?: string; claims?: Record<string, unknown> }) => {
      const s = await start();
      const { path, claims } = mutate(s);
      if (claims) googleSays(claims);
      const r = await h.req(path ?? `/auth/google/callback?state=${s.flow.s}&code=abc`, { jar: s.jar });
      vi.unstubAllGlobals();
      expect((await h.req("/auth/me", { jar: s.jar })).status).toBe(401);
      return r.headers.get("Location");
    };
    expect(await fail((s) => ({ path: `/auth/google/callback?state=nope&code=abc`, claims: good(s.flow) }))).toBe("/login?error=failed");
    expect(await fail((s) => { s.jar.cookies.clear(); return { claims: good(s.flow) }; })).toBe("/login?error=expired");
    expect(await fail((s) => { const [p] = s.jar.cookies.get("sp_oauth")!.split("."); s.jar.cookies.set("sp_oauth", `${p}.forged`); return { claims: good(s.flow) }; })).toBe("/login?error=expired");
    expect(await fail((s) => ({ claims: good(s.flow, { nonce: "other" }) }))).toBe("/login?error=failed");
    expect(await fail((s) => ({ claims: good(s.flow, { aud: "someone-else" }) }))).toBe("/login?error=failed");
    expect(await fail((s) => ({ claims: good(s.flow, { iss: "https://evil.example" }) }))).toBe("/login?error=failed");
    expect(await fail((s) => ({ claims: good(s.flow, { exp: 1000 }) }))).toBe("/login?error=failed");
    expect(await fail((s) => ({ claims: good(s.flow, { email_verified: false }) }))).toBe("/login?error=unverified");
    expect(await fail(() => ({ path: `/auth/google/callback?error=access_denied` }))).toBe("/login?error=cancelled");
  });

  it("returnTo only ever points inside the app", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)", "/api/v1/me", "/login?x", "/x\u0000y", "", undefined, "/" + "a".repeat(400)])
      expect(safeReturnTo(bad)).toBe("/");
    expect(safeReturnTo("/r/L-1?tab=reviews#top")).toBe("/r/L-1?tab=reviews#top");
  });

  it("/auth/dev exists only with DEV_LOGIN=1 on an http://localhost origin", async () => {
    const prod = await harness({ APP_ORIGIN: "https://safeplate.example.workers.dev", DEV_LOGIN: "1" });
    try {
      expect((await prod.req("/auth/dev?email=x@example.test")).status).toBe(404);
    } finally {
      await prod.dispose();
    }
  }, 60_000);
});

describe("cost guards", () => {
  it("the kill-switch flag answers 503 for everything", async () => {
    await h.env.DB.prepare("INSERT INTO SETTING (key, value) VALUES ('killed', '{}')").run();
    try {
      const r = await h.req("/meta");
      expect(r.status).toBe(503);
      expect((await json(r)).error.code).toBe("unavailable");
    } finally {
      await h.env.DB.prepare("DELETE FROM SETTING WHERE key = 'killed'").run();
    }
    expect((await h.req("/meta")).status).toBe(200);
  });

  it("over the per-IP limit: 429 with Retry-After; sign-in attempts have their own limit", async () => {
    const limited = { limit: async () => ({ success: false }) } as unknown as RateLimit;
    const saved = { api: h.env.API_LIMIT, auth: h.env.AUTH_LIMIT };
    h.env.API_LIMIT = limited;
    try {
      const r = await h.req("/meta");
      expect(r.status).toBe(429);
      expect(r.headers.get("Retry-After")).toBe("60");
    } finally {
      h.env.API_LIMIT = saved.api;
    }
    h.env.AUTH_LIMIT = limited;
    try {
      const r = await h.req("/auth/google/start");
      expect(r.headers.get("Location")).toBe("/login?error=busy");
    } finally {
      h.env.AUTH_LIMIT = saved.auth;
    }
  });
});
