/**
 * Refreshes the live City data from new CSVs and keeps everything users made (accounts, follows, reviews, alerts).
 *
 *   1. In your browser, download both CSVs from Analyze Boston into data/raw/ (README, "Get the data").
 *   2. npm run d1:refresh                  ETL + derive + snapshots → plan → apply to the live database → verify
 *      npm run d1:refresh -- --dry-run     build and plan only: prints the summary, writes data/build/d1-refresh.sql
 *
 * Options:
 *   --skip-build         reuse data/build/safeplate.sqlite (from npm run d1:build -- --no-export)
 *   --local              the wrangler dev database instead of the live one (--persist-to DIR for a copy of it)
 *   --allow-large        go past the size guards, after reading the summary
 *   --window-days N      how far back inspections are re-checked against the new files (default 120)
 *
 * Why the download isn't automatic: Analyze Boston's robots.txt disallows /api/ and /datastore/, and its dataset
 * pages answer scripts with a Turnstile challenge (checked 2026-12-13). The download stays a person in a browser;
 * everything after it is this command. The planning and its guards are in refresh-core.ts.
 */
import { spawnSync } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Live, planRefresh, type RefreshSummary } from "./refresh-core";

const ROOT = resolve(import.meta.dirname, "../..");
const WORKER = resolve(ROOT, "worker");
const DB_FILE = resolve(ROOT, "data/build/safeplate.sqlite");
const OUT_FILE = resolve(ROOT, "data/build/d1-refresh.sql");
const RAW = { inspections: resolve(ROOT, "data/raw/food_inspections.csv"), licenses: resolve(ROOT, "data/raw/active_licenses.csv") };
const require = createRequire(import.meta.url);
const WRANGLER = resolve(ROOT, "node_modules/wrangler/bin/wrangler.js");

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const t0 = Date.now();
const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s] ${m}`);

const persistTo = value("--persist-to");
const target = flag("--local") ? ["--local", ...(persistTo ? ["--persist-to", resolve(persistTo)] : [])] : ["--remote"];
const where = flag("--local") ? `the local database${persistTo ? ` in ${persistTo}` : ""}` : "the LIVE database";

/** Reads through `wrangler d1 execute --json` (your wrangler login, or CLOUDFLARE_API_TOKEN in CI). */
function wranglerDb(): Live {
  return {
    async query<T>(sql: string): Promise<T[]> {
      const r = spawnSync(process.execPath, [WRANGLER, "d1", "execute", "safeplate", ...target, "--json", "--command", sql], {
        cwd: WORKER,
        encoding: "utf8",
        maxBuffer: 512 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const out = (r.stdout ?? "").trim();
      if (r.status !== 0 || !out.startsWith("[")) {
        let why = (r.stderr ?? "").trim().split("\n").slice(-3).join(" ");
        try {
          const e = JSON.parse(out) as { error?: { text?: string; notes?: { text: string }[] } };
          why = [e.error?.text, ...(e.error?.notes ?? []).map((n) => n.text)].filter(Boolean).join(" ");
        } catch {
          /* not JSON: keep stderr */
        }
        throw new Error(`wrangler d1 execute failed: ${why || `exit ${r.status}`}`);
      }
      return ((JSON.parse(out) as { results?: T[] }[])[0]?.results ?? []) as T[];
    },
  };
}

function printSummary(s: RefreshSummary) {
  const n = (x: number) => x.toLocaleString();
  console.log(
    [
      `  data runs to       ${s.liveAsOf} (live) → ${s.freshAsOf} (new files)`,
      `  places             ${n(s.placesAdded)} new, ${n(s.placesChanged)} changed, ${n(s.placesInactivated)} marked inactive`,
      `  inspections        ${n(s.inspectionsAdded)} new (${n(s.failsAdded)} fails or closures → follower alerts), ${n(s.inspectionsChanged)} corrected, since ${s.windowFrom}`,
      `  violations         ${n(s.violationSetsReplaced)} inspections' violations corrected`,
      `  left alone         ${n(s.inspectionsOnlyLive)} recent inspections in the live data but not in the new files`,
      `  chains             ${n(s.chainsAdded)} new, ${n(s.chainsRemoved)} gone · violation types ${n(s.violationTypes)} new or changed`,
      `  insights           ${n(s.snapshotsChanged)} snapshots updated, ${n(s.snapshotsRemoved)} removed`,
      `  SQL                ${n(s.statements)} statements, ${(s.bytes / 1024).toFixed(0)} KB`,
    ].join("\n"),
  );
}

/** Which files the build came from (size and modified time only; the files themselves are never read here). */
function sourceStamp(): string | null {
  if (!existsSync(RAW.inspections) || !existsSync(RAW.licenses)) return null;
  const st = (p: string) => {
    const s = statSync(p);
    return { bytes: s.size, modified: s.mtime.toISOString() };
  };
  return JSON.stringify({ inspections: st(RAW.inspections), licenses: st(RAW.licenses), refreshedAt: new Date().toISOString() });
}

async function main() {
  if (!flag("--skip-build")) {
    log("build: ETL → derive → snapshots (npm run d1:build -- --no-export)");
    const r = spawnSync(process.execPath, [require.resolve("tsx/cli"), resolve(WORKER, "scripts/d1-build.ts"), "--no-export"], { stdio: "inherit" });
    if (r.status !== 0) throw new Error("The build failed; nothing was changed.");
  } else if (!existsSync(DB_FILE)) {
    throw new Error(`${DB_FILE} doesn't exist. Run without --skip-build.`);
  }

  const fresh = new DatabaseSync(DB_FILE, { readOnly: true });
  const db = wranglerDb();
  const windowDays = Number(value("--window-days") ?? 120);
  if (!Number.isInteger(windowDays) || windowDays < 1) throw new Error("--window-days takes a whole number of days.");
  const opts = { windowDays, allowLarge: flag("--allow-large"), source: sourceStamp() };

  log(`plan: comparing the new build with ${where}`);
  const plan = await planRefresh(fresh, db, opts);
  printSummary(plan.summary);
  if (plan.problems.length) {
    console.error("\nNot applied:\n" + plan.problems.map((p) => `  - ${p}`).join("\n"));
    process.exit(1);
  }
  if (!plan.statements.length) {
    log("Already up to date. Nothing to change.");
    return;
  }
  writeFileSync(OUT_FILE, plan.statements.join(";\n") + ";\n", "utf8");
  log(`wrote ${OUT_FILE}`);
  if (flag("--dry-run")) {
    log("dry run: nothing applied");
    return;
  }

  log(`apply → ${where}`);
  const r = spawnSync(process.execPath, [WRANGLER, "d1", "execute", "safeplate", ...target, "--yes", `--file=${OUT_FILE}`], {
    cwd: WORKER,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const said = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split("\n").map((l) => l.trim());
  if (r.status !== 0) {
    console.error(said.filter(Boolean).slice(-15).join("\n"));
    throw new Error("wrangler d1 execute failed. Every statement is safe to run again: fix the cause and rerun.");
  }
  log(`  ${said.find((l) => /Executed \d+ (queries|commands)/i.test(l)) ?? `${plan.statements.length} statements applied`}`);

  log("verify: planning again (should find nothing left to change)");
  const again = await planRefresh(fresh, db, { ...opts, source: null });
  if (again.statements.length) {
    printSummary(again.summary);
    throw new Error("The live data still differs from the new build after applying. Rerun, and read the summary above.");
  }
  fresh.close();
  log("done. The site shows the new data within 10 minutes (its in-memory caches).");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
