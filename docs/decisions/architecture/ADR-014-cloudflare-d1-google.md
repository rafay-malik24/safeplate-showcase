# ADR-014: Cloudflare Workers + D1, Google sign-in, and guards against a surprise bill

- Status: Accepted (2026-12-13). Supersedes ADR-001 (Fastify), ADR-009 (mysql2 pool) and ADR-010's passwords.
- Deciders: Rafay

## Context
The CS 3200 submission is done (frozen at tag `course-final`). Rafay wants real users, Google sign-in instead of
passwords, the database on whatever Cloudflare uses, and no chance of "the infamous $10k charge".

## Decision
- **One Worker** (Hono 5) serves the React build as static assets (free, no code runs) and `/api/v1`
  (`run_worker_first: ["/api/*"]`, SPA fallback). Workers **Paid** ($5/month): the Free plan's 10 ms CPU and
  100k D1 writes a day can't hold a data load.
- **D1** (SQLite, `STRICT` tables) with the course schema carried over. D1 bills by rows read, so the values MySQL
  computed in views on every read (latest result, risk score, recent results, search keys) are computed once per
  data load (`worker/src/data/derive.ts`) and the data-wide answers are stored as JSON (`SNAPSHOT`). Search,
  suggest and nearby run on a 10-minute in-memory catalog of active places. Parity with MySQL was measured:
  0 differences in risk, latest result and counts; 113 of 119 API responses identical (the rest explained).
- **Google OpenID Connect only**: code flow + PKCE, signed state/nonce cookie, ID-token claims checked, accounts
  keyed by `sub`, admin role only from `ADMIN_EMAILS`. Sessions, CSRF and Origin checks stay as before.
- **Cost guards**: rate limits (per IP and per user), `cpu_ms: 200`, sampled logs, and a cron spend guard that
  estimates this cycle's overage from the GraphQL Analytics API and, at `BUDGET_USD`, sets a 503 flag and switches
  workers.dev off. Google Maps: key restricted by referrer and API, daily quota, one map kept per visit.

## Consequences
- Good: no server to run; costs fall to near zero at low traffic; the bill has a ceiling we control.
- Bad: derived values must be rebuilt on every data load (and after the admin demo), so the data refresh needs
  its own path that keeps users' rows (open TODO). Rate limits are per Cloudflare location, so a distributed
  flood is caught by the spend guard, not the limiter. workers.dev has no Cache API or WAF until a custom domain.
- The guard reads usage every 10 minutes, so a burst can overshoot the budget by up to ten minutes of traffic.
