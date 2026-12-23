/**
 * Which SafePlateApi the app talks to. `VITE_API=http` → the fetch adapter against `VITE_API_BASE` (default same
 * origin); `VITE_API=mock` → the built-in sample data. Unset: production builds use the real API, the dev server uses
 * the mock (`npm run dev` sets http, `npm run dev:mock` and the Playwright tests set mock). Tests can swap in their
 * own with setApi().
 */
import type { SafePlateApi } from "./api";
import { createHttpApi } from "./http";
import { createMockApi, type MockApi, type MockControl } from "./mock/adapter";

let current: SafePlateApi | null = null;

const env = (): Record<string, string | boolean | undefined> => (import.meta as { env?: Record<string, string | boolean | undefined> }).env ?? {};

export function getApi(): SafePlateApi {
  if (!current) {
    const e = env();
    const mode = e.VITE_API ?? (e.PROD === true ? "http" : "mock");
    current = mode === "http" ? createHttpApi({ baseUrl: typeof e.VITE_API_BASE === "string" ? e.VITE_API_BASE : "" }) : createMockApi();
  }
  return current;
}

export function setApi(api: SafePlateApi | null) {
  current = api;
}

/** The mock's latency / error / reset controls, or null when the app talks to a real API. */
export function getMockControl(): MockControl | null {
  const api = getApi() as Partial<MockApi>;
  return api.control ?? null;
}
