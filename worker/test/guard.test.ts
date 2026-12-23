import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bindings } from "../src/env";
import { cycleStart, guard, overageUsd, PLAN, sumUsage, usageQuery } from "../src/guard";

afterEach(() => vi.unstubAllGlobals());

describe("spend guard math", () => {
  it("nothing to pay inside the included amounts", () => {
    expect(overageUsd({ requests: PLAN.requests.included, cpuMs: PLAN.cpuMs.included, d1RowsRead: PLAN.d1RowsRead.included, d1RowsWritten: PLAN.d1RowsWritten.included })).toBe(0);
  });

  it("prices each overage at Cloudflare's rate", () => {
    // 20M extra requests = $6; 10M extra rows written = $10; 1B extra rows read = $1
    expect(overageUsd({ requests: 30_000_000, cpuMs: 0, d1RowsRead: 26_000_000_000, d1RowsWritten: 60_000_000 })).toBe(17);
  });

  it("the cycle starts on the billing day, last month if that day is still ahead", () => {
    expect(cycleStart(new Date("2026-12-13T10:00:00Z"), 1).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(cycleStart(new Date("2026-12-13T10:00:00Z"), 17).toISOString()).toBe("2026-11-17T00:00:00.000Z");
    expect(cycleStart(new Date("2026-03-05T10:00:00Z"), 31).toISOString()).toBe("2026-02-28T00:00:00.000Z");
  });

  it("asks for one Workers and one D1 field per day, no field wider than a day", () => {
    const q = usageQuery(new Date("2026-12-01T00:00:00Z"), new Date("2026-12-03T12:00:00Z"));
    expect(q.match(/workersInvocationsAdaptive/g)).toHaveLength(3);
    expect(q.match(/d1AnalyticsAdaptiveGroups/g)).toHaveLength(3);
    expect(q).toContain('datetime_geq: "2026-12-03T00:00:00.000Z", datetime_lt: "2026-12-03T12:00:00.000Z"');
  });

  it("adds the aliased fields up (CPU microseconds to milliseconds)", () => {
    expect(sumUsage({ w0: [{ sum: { requests: 5, cpuTimeUs: 3000 } }], w1: [{ sum: { requests: 1, cpuTimeUs: 500 } }], d0: [{ sum: { rowsRead: 7, rowsWritten: 2 } }], d1: [] }))
      .toEqual({ requests: 6, cpuMs: 3.5, d1RowsRead: 7, d1RowsWritten: 2 });
  });
});

describe("spend guard run", () => {
  function fakeEnv() {
    const runs: unknown[][] = [];
    const DB = { prepare: () => ({ bind: (...a: unknown[]) => ({ run: async () => { runs.push(a); return {}; } }) }) } as unknown as D1Database;
    const env = { DB, CF_API_TOKEN: "t", CF_ACCOUNT_ID: "acct", WORKER_NAME: "safeplate", BUDGET_USD: "10", BILLING_DAY: "1" } as unknown as Bindings;
    return { env, runs };
  }
  const graphql = (sum: Record<string, number>) =>
    new Response(JSON.stringify({ data: { viewer: { accounts: [{ w0: [{ sum: { requests: sum.requests ?? 0, cpuTimeUs: 0 } }], d0: [{ sum: { rowsRead: 0, rowsWritten: sum.rowsWritten ?? 0 } }] }] } } }), { status: 200 });

  it("under budget: logs and leaves the site alone", async () => {
    const { env, runs } = fakeEnv();
    const f = vi.fn(async () => graphql({ requests: 1000 }));
    vi.stubGlobal("fetch", f);
    await guard(env);
    expect(f).toHaveBeenCalledTimes(1);
    expect(runs).toEqual([]);
  });

  it("at the budget: sets the kill flag and switches workers.dev off", async () => {
    const { env, runs } = fakeEnv();
    const f = vi.fn(async (url: string, _init?: RequestInit) => (url.endsWith("/graphql") ? graphql({ rowsWritten: 70_000_000 }) : new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", f);
    await guard(env);
    expect(runs).toHaveLength(1);
    const off = f.mock.calls.find(([u]) => String(u).endsWith("/workers/scripts/safeplate/subdomain"));
    expect(off).toBeTruthy();
    expect(JSON.parse(String((off![1] as RequestInit).body))).toEqual({ enabled: false, previews_enabled: false });
  });

  it("a failed usage query never takes the site down", async () => {
    const { env, runs } = fakeEnv();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "nope" }] }), { status: 400 })));
    await guard(env);
    expect(runs).toEqual([]);
  });

  it("without its token it does nothing", async () => {
    const { env, runs } = fakeEnv();
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await guard({ ...env, CF_API_TOKEN: undefined });
    expect(f).not.toHaveBeenCalled();
    expect(runs).toEqual([]);
  });
});
