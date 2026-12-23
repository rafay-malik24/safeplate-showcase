/**
 * createHttpApi(): the SafePlateApi over fetch, built generically from the route table (Phase 4/5; untested until
 * the Fastify API exists). Same-origin cookies (the server-side session), a CSRF token header on every state
 * change (fetched lazily, dropped when the session changes), errors from the ErrorResponse envelope as ApiError,
 * and every response parsed with its route's schema. Query arrays are sent comma-separated (SearchQuery parses
 * them back). Location in nearby / search queries goes in the URL of that request only; nothing here logs it.
 */
import { API_PREFIX, routes, type RouteName } from "@safeplate/shared";
import { ApiError, type SafePlateApi } from "./api";

export interface HttpOptions {
  /** origin in front of /api/v1 ("" = same origin, the Vite proxy in dev) */
  baseUrl?: string;
  fetch?: typeof fetch;
}

const AUTH_CHANGES: ReadonlySet<RouteName> = new Set<RouteName>(["logout", "deleteMe"]);

function toQuery(q: Record<string, unknown> | undefined): string {
  if (!q) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v == null || v === "") continue;
    sp.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = sp.toString();
  return s ? "?" + s : "";
}

export function createHttpApi(opts: HttpOptions = {}): SafePlateApi {
  const base = (opts.baseUrl ?? "") + API_PREFIX;
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let csrf: string | null = null;

  async function call(name: RouteName, args: unknown[]): Promise<unknown> {
    const def = routes[name] as (typeof routes)[RouteName] & { params?: unknown; query?: unknown; body?: unknown };
    let i = 0;
    const params = "params" in def ? (args[i++] as Record<string, unknown>) : undefined;
    const query = "query" in def ? (args[i++] as Record<string, unknown> | undefined) : undefined;
    const body = "body" in def ? args[i++] : undefined;
    const path = def.path.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(String(params?.[k] ?? "")));
    const headers: Record<string, string> = { Accept: "application/json" };
    if (def.method !== "GET") {
      csrf ??= ((await call("csrf", [])) as { token: string }).token;
      headers["X-CSRF-Token"] = csrf;
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res: Response;
    try {
      res = await doFetch(base + path + toQuery(query), {
        method: def.method,
        headers,
        credentials: "same-origin",
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, "network_error", "Couldn't reach SafePlate. Check your connection and try again.");
    }
    const json: unknown = res.status === 204 ? null : await res.json().catch(() => null);
    if (AUTH_CHANGES.has(name) && res.ok) csrf = null; // the session rotated
    if (!res.ok) {
      if (res.status === 403 && def.method !== "GET") csrf = null;
      throw ApiError.from(res.status, json);
    }
    const parsed = def.response.safeParse(json);
    if (!parsed.success) throw new ApiError(502, "bad_response", `Unexpected response from ${name}.`);
    return parsed.data;
  }

  return Object.fromEntries((Object.keys(routes) as RouteName[]).map((name) => [name, (...args: unknown[]) => call(name, args)])) as unknown as SafePlateApi;
}
