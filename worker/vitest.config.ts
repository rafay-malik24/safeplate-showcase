import { defineConfig } from "vitest/config";

// The API tests start a local D1 through wrangler (getPlatformProxy), so they run in Node, one file at a time.
export default defineConfig({
  test: { environment: "node", testTimeout: 30_000, hookTimeout: 60_000, fileParallelism: false },
});
