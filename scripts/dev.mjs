#!/usr/bin/env node
/**
 * `npm run dev`: the API (the Cloudflare Worker under `wrangler dev`, :8787, on the local D1 copy) and the frontend
 * (Vite, :5173, VITE_API=http so it talks to the API through Vite's /api proxy; worker/.dev.vars sets
 * APP_ORIGIN=http://localhost:5173 to match). Cross-platform: plain child processes with the env set here, no shell syntax.
 * Ctrl+C stops both; if either exits, the other is stopped too. `npm run dev:mock` runs the frontend alone on
 * mock data.
 */
import { spawn, spawnSync } from "node:child_process";

const npmCli = process.env.npm_execpath; // set when run through npm
const npm = (args) =>
  npmCli ? [process.execPath, [npmCli, ...args]] : [process.platform === "win32" ? "npm.cmd" : "npm", args];

const children = [];
let stopping = false;

function run(label, args, extraEnv) {
  const [cmd, argv] = npm(args);
  const child = spawn(cmd, argv, {
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
    shell: !npmCli && process.platform === "win32",
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`\n[dev] ${label} exited (${signal ?? code}); stopping the other process.`);
    stop(code ?? 1);
  });
  children.push(child);
}

/** npm starts the real server as a grandchild; on Windows only taskkill /T reaches it. */
function killTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const c of children) killTree(c);
  setTimeout(() => process.exit(code), 500).unref();
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

run("API", ["run", "dev", "-w", "@safeplate/worker"], {});
run("frontend", ["run", "dev", "-w", "@safeplate/frontend"], { VITE_API: "http" });
