import { defineConfig, devices } from "@playwright/test";

// Tests run on the mock data, on their own port, so `npm run dev` (real API on 5173) can keep running.
const PORT = 5199;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: "contrast", testMatch: /contrast\.spec\.ts/ },
    // the app (tests/app.spec.ts): every route at desktop 1440×900 and phone 390×844 (+ 320 reflow)
    {
      name: "app-desktop",
      testMatch: /app\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "app-mobile",
      testMatch: /app\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
    env: { VITE_API: "mock" },
    port: PORT,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
