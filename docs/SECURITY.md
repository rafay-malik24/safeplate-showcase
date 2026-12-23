# SafePlate Boston: Security Controls

Baseline: OWASP Top 10 (2021/2025) and OWASP ASVS 4.0 Level 1. Each control lists the threat it
addresses, where it lives, and how it is verified. Stack since 2026-12-13: one Cloudflare Worker (Hono) on D1,
Google sign-in (docs/DEPLOY.md). The MySQL/Fastify controls of the course version are at tag `course-final`.

## Database access
| # | Control | Protects against | Where | Verified by |
|---|---|---|---|---|
| D1 | Bound parameters only (`?`); a list is ONE JSON parameter read with `json_each`; no SQL built from user text | SQL injection (A03) | worker/src/data/sql.ts, src/db.ts | Review; tests send hostile search text |
| D2 | Sort orders and filters are zod enums mapped to fixed code paths | Injection via identifiers | shared/src/schemas.ts, src/data/catalog.ts | Tests |
| D3 | Writes that belong together go in one D1 batch (a transaction) | Half-written state | src/routes/admin.ts, src/session.ts | Tests |
| D4 | Page sizes and list caps in the schemas (follows ≤ 500 per account, alerts ≤ 100 per read) | Resource exhaustion | shared/src/schemas.ts, src/routes/me.ts | Tests |

## Secrets and settings
| # | Control | Protects against | Where | Verified by |
|---|---|---|---|---|
| S1 | No secrets in code, tests or config: Worker secrets via `wrangler secret put`; local `worker/.dev.vars` gitignored; `.dev.vars.example` placeholders only | Credential leaks (A07) | wrangler.jsonc, .gitignore | git check |
| S2 | Settings validated with zod on first use; errors name the setting, never its value; placeholders refused | Misconfiguration (A05) | src/env.ts | Tests |
| S3 | The admin role comes only from ADMIN_EMAILS, re-applied at every sign-in (removing an e-mail demotes it) | Privilege escalation | src/routes/auth.ts | Tests |
| S4 | The Google Maps key is a browser key: referrer- and API-restricted, with a daily quota | Key theft → bill | docs/DEPLOY.md | Manual (Cloud Console) |

## Sign-in (Google OpenID Connect)
| # | Control | Protects against | Where | Verified by |
|---|---|---|---|---|
| O1 | Authorization code flow with PKCE (S256); client secret only server-side | Code interception | src/routes/auth.ts | Tests |
| O2 | `state` and `nonce` in a 10-minute HttpOnly cookie signed with HMAC (HKDF key from SESSION_SECRET); `state` must match; the cookie is cleared on use | Login CSRF, replay | src/routes/auth.ts, src/crypto.ts | Tests: wrong state, forged/missing cookie |
| O3 | ID token from Google's token endpoint over TLS; `iss`, `aud`, `exp`, `nonce`, `email_verified` checked | Token substitution, unverified e-mail | src/routes/auth.ts | Tests for each claim |
| O4 | Accounts keyed by Google's `sub`, never by e-mail | Account takeover via e-mail reuse | d1/schema.sql APP_USER | Tests |
| O5 | `returnTo` limited to same-site paths (no `//`, `\`, schemes, control characters, /api, /login) | Open redirect | safeReturnTo | Tests |
| O6 | No passwords anywhere (none stored, none sent to SafePlate) | Credential stuffing, hash leaks | — | design |
| O7 | `/auth/dev` (sign in without Google) exists only with DEV_LOGIN=1 on an `http://localhost` origin | Backdoor in production | src/env.ts | Test |

## Sessions
| # | Control | Protects against | Where | Verified by |
|---|---|---|---|---|
| A1 | Random 32-byte token cookie: HttpOnly, SameSite=Lax, Path=/, no Domain; `__Host-` prefix + Secure on HTTPS | Token theft via XSS; cross-site sends | src/session.ts | Tests (flags) |
| A2 | USER_SESSION stores only SHA-256(token) | DB leak → session hijack | d1/schema.sql | Review |
| A3 | A new session on every sign-in (the old one deleted); logout deletes it | Session fixation | src/session.ts | Tests |
| A4 | 7-day idle, 30-day absolute expiry, both checked in SQL | Long-lived stolen sessions | src/session.ts | Review |
| A5 | Every POST/DELETE: Origin (or Referer) must equal APP_ORIGIN, and X-CSRF-Token must be the HMAC of the session hash | CSRF (A01) | src/app.ts, src/session.ts | Tests: no token, anonymous token, foreign/missing Origin |
| A6 | Auth and role checks from the shared route table on every route | Broken access control (A01) | src/route.ts | 401/403 tests |
| A7 | Object-level checks: `WHERE alert_id = ? AND user_id = ?`, etc. | IDOR | src/routes/me.ts | User A vs B tests |

## Abuse, input and cost
| # | Control | Protects against | Where | Verified by |
|---|---|---|---|---|
| I1 | Rate limits (Workers binding, per Cloudflare location): 300/min per IP on the API, 10/min per IP on Google sign-in, 30/min per user on writes; 429 + Retry-After | Brute force, scraping, bill run-up | wrangler.jsonc, src/app.ts | Tests |
| I2 | zod on every input: types, lengths (review ≤ 2,000), lat/lng ranges, radius and page caps, enums; every response checked against its schema too | Injection, abuse, data leaks | shared/src/schemas.ts, src/route.ts | Tests |
| I3 | JSON only (415 otherwise); 32 KB body limit (256 KB on the admin route) | Memory exhaustion | src/route.ts | Tests |
| I4 | Plain-text rendering only; no dangerouslySetInnerHTML | Stored XSS (A03) | frontend | grep |
| C1 | CPU cap 200 ms per request; sampled logs (10%) | Runaway cost | wrangler.jsonc | config |
| C2 | Spend guard: cron every 10 min estimates this cycle's overage from the Analytics API and, at BUDGET_USD, answers 503 and switches workers.dev off | A surprise bill | src/guard.ts | Tests (math, trip, failed read never trips) |

## Headers and transport
| # | Control | Protects against | Where |
|---|---|---|---|
| H1 | Pages (`frontend/public/_headers`): CSP `default-src 'self'`; scripts only from self and Google Maps' hosts, never inline (`'unsafe-eval'` and inline styles only because Google Maps documents them as needed); images from self, OSM tiles and Google; `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`; Permissions-Policy allows geolocation for the site only | XSS, clickjacking, data exfiltration | _headers |
| H2 | API: CSP `default-src 'none'; frame-ancestors 'none'`, `Cache-Control: no-store` (public data: `public, max-age=60`), nosniff, Referrer-Policy no-referrer, X-Frame-Options DENY, CORP/COOP same-origin | Sniffing, framing, caching of private data | src/app.ts |
| H3 | HSTS; HTTPS only on workers.dev | Downgrade, eavesdropping | src/app.ts, _headers |
| H4 | No CORS (same origin) | Cross-origin data theft | design |

## Privacy and logging
| # | Control | Protects against |
|---|---|---|
| L1 | Location used only for its request; never stored or logged (logs carry route names, never query strings or bodies) | Location tracking |
| L2 | Logs never include cookies, tokens, secrets, request bodies or ID tokens | Secrets in logs (A09) |
| L3 | DELETE /me cascades to sessions, follows, alerts and reviews | Data retention |
| L4 | Google gets only the sign-in exchange and, with the Maps key, map requests (privacy page says so) | Undisclosed sharing |

## Dependencies
| # | Control |
|---|---|
| X1 | Lockfile committed; `npm audit --omit=dev` before each batch |
| X2 | Licenses MIT/ISC/BSD/Apache-2.0 (fonts OFL); THIRD_PARTY_LICENSES.md regenerated. Wrangler's local simulator pulls sharp's LGPL libvips binaries: dev-only, never shipped |

## Security tests (Vitest: `npm run test:api`, worker/test/)
1. 401 without a session, 403 for the wrong role; the admin role only from ADMIN_EMAILS.
2. CSRF: no token, a signed-out token, a foreign or missing Origin are all refused.
3. User A can't read, mark or remove user B's alerts or follows.
4. Google callback refuses a wrong state, a missing or forged flow cookie, a wrong nonce, audience, issuer or expiry, an unverified e-mail; `returnTo` never leaves the app.
5. Session cookie flags; DELETE /me removes the account and everything it owns.
6. Kill flag → 503; rate limit → 429; spend-guard math and trip.
