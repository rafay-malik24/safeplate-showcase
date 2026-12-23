/**
 * Spend guard (the kill switch). Cloudflare has no hard spending cap on Workers Paid, only e-mail alerts, so a cron
 * runs this every 10 minutes:
 *
 *   1. read this billing cycle's usage for the whole account from the GraphQL Analytics API (Workers requests and
 *      CPU time, D1 rows read and written), one aliased field per day so no field spans more than a day;
 *   2. price what is above the plan's included amounts (constants below, from Cloudflare's pricing pages);
 *   3. at or above BUDGET_USD: set SETTING killed = 1 (the API then answers 503) and switch the Worker's
 *      workers.dev route off, which takes the whole site offline until Rafay turns it back on (docs/DEPLOY.md).
 *
 * A failed usage query is logged and never kills the site; Cloudflare's own budget alert e-mails stay on as the
 * backstop. Static files cost nothing and aren't counted. Needs CF_API_TOKEN (Account Analytics Read + Workers
 * Scripts Edit), CF_ACCOUNT_ID and WORKER_NAME; without them it only logs that it is off.
 */
import type { Bindings } from "./env";

/** Workers Paid, per month (developers.cloudflare.com/workers/platform/pricing, checked 2026-12). */
export const PLAN = {
  requests: { included: 10_000_000, usdPerMillion: 0.3 },
  cpuMs: { included: 30_000_000, usdPerMillion: 0.02 },
  d1RowsRead: { included: 25_000_000_000, usdPerMillion: 0.001 },
  d1RowsWritten: { included: 50_000_000, usdPerMillion: 1.0 },
} as const;

export interface Usage {
  requests: number;
  cpuMs: number;
  d1RowsRead: number;
  d1RowsWritten: number;
}

/** US dollars above the $5 base for a cycle's usage. */
export function overageUsd(u: Usage): number {
  let usd = 0;
  for (const k of Object.keys(PLAN) as (keyof Usage)[]) usd += (Math.max(0, u[k] - PLAN[k].included) / 1e6) * PLAN[k].usdPerMillion;
  return Math.round(usd * 100) / 100;
}

/** Start of the current billing cycle: the latest BILLING_DAY (1–28) at 00:00 UTC on or before now. */
export function cycleStart(now: Date, billingDay: number): Date {
  const day = Math.min(28, Math.max(1, Math.trunc(billingDay) || 1));
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day));
  if (start > now) start.setUTCMonth(start.getUTCMonth() - 1);
  return start;
}

/** One GraphQL request: an aliased Workers field and D1 field per day of the cycle so far. */
export function usageQuery(start: Date, now: Date): string {
  const parts: string[] = [];
  for (let i = 0, d = new Date(start); d < now && i < 32; i++, d = new Date(d.getTime() + 86_400_000)) {
    const from = d.toISOString();
    const to = new Date(Math.min(d.getTime() + 86_400_000, now.getTime())).toISOString();
    const date = from.slice(0, 10);
    parts.push(
      `w${i}: workersInvocationsAdaptive(limit: 1, filter: { datetime_geq: "${from}", datetime_lt: "${to}" }) { sum { requests cpuTimeUs } }`,
      `d${i}: d1AnalyticsAdaptiveGroups(limit: 1, filter: { date: "${date}" }) { sum { rowsRead rowsWritten } }`,
    );
  }
  return `query Usage($account: string!) { viewer { accounts(filter: { accountTag: $account }) { ${parts.join(" ")} } } }`;
}

type Sum = Record<string, number | undefined>;

export function sumUsage(account: Record<string, { sum?: Sum }[] | undefined>): Usage {
  const u: Usage = { requests: 0, cpuMs: 0, d1RowsRead: 0, d1RowsWritten: 0 };
  for (const [alias, rows] of Object.entries(account)) {
    for (const r of rows ?? []) {
      const s = r.sum ?? {};
      if (alias.startsWith("w")) {
        u.requests += s.requests ?? 0;
        u.cpuMs += (s.cpuTimeUs ?? 0) / 1000;
      } else if (alias.startsWith("d")) {
        u.d1RowsRead += s.rowsRead ?? 0;
        u.d1RowsWritten += s.rowsWritten ?? 0;
      }
    }
  }
  return u;
}

const API = "https://api.cloudflare.com/client/v4";

async function readUsage(env: Bindings, token: string, account: string): Promise<Usage> {
  const now = new Date();
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: usageQuery(cycleStart(now, Number(env.BILLING_DAY ?? "1")), now), variables: { account } }),
  });
  const body = (await res.json()) as { data?: { viewer?: { accounts?: Record<string, { sum?: Sum }[]>[] } }; errors?: { message?: string }[] | null };
  if (!res.ok || body.errors?.length) throw new Error(`usage query failed (${res.status}): ${(body.errors ?? []).map((e) => e.message).join("; ").slice(0, 300)}`);
  const acct = body.data?.viewer?.accounts?.[0];
  if (!acct) throw new Error("usage query returned no account");
  return sumUsage(acct);
}

async function takeOffline(env: Bindings, token: string, account: string, worker: string): Promise<boolean> {
  const res = await fetch(`${API}/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(worker)}/subdomain`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false, previews_enabled: false }),
  });
  return res.ok;
}

export async function guard(env: Bindings): Promise<void> {
  const token = env.CF_API_TOKEN;
  const account = env.CF_ACCOUNT_ID;
  const worker = env.WORKER_NAME;
  const budget = Number(env.BUDGET_USD ?? "10");
  if (!token || !account || !worker) {
    console.warn(JSON.stringify({ msg: "spend guard is off: CF_API_TOKEN, CF_ACCOUNT_ID or WORKER_NAME is not set" }));
    return;
  }
  let usage: Usage;
  try {
    usage = await readUsage(env, token, account);
  } catch (err) {
    console.error(JSON.stringify({ msg: "spend guard could not read usage", error: String(err).slice(0, 400) }));
    return;
  }
  const usd = overageUsd(usage);
  console.log(JSON.stringify({ msg: "spend guard", usage, overageUsd: usd, budgetUsd: budget }));
  if (!(usd >= budget)) return;

  await env.DB.prepare(
    "INSERT INTO SETTING (key, value) VALUES ('killed', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  )
    .bind(JSON.stringify({ at: new Date().toISOString(), overageUsd: usd, budgetUsd: budget }))
    .run();
  const off = await takeOffline(env, token, account, worker).catch(() => false);
  console.error(JSON.stringify({ msg: "SPEND GUARD TRIPPED: site taken offline", overageUsd: usd, budgetUsd: budget, workersDevOff: off }));
}
