/**
 * Registers a route straight from the shared route table (shared/src/api.ts): method, path, auth, and the zod
 * schemas that validate params / query / body and check the 200 response. Handler input and output types are
 * inferred from those schemas, so a response that drifts from the contract fails typecheck, and one that slips
 * through at runtime becomes a 500 instead of reaching the client.
 */
import type { Hono } from "hono";
import { routes, type ResponseOf, type RouteName } from "@safeplate/shared";
import type { z } from "zod";
import { AppError, badRequest, forbidden, unauthorized } from "./errors";
import { loadSession } from "./session";
import type { AppEnv, Ctx } from "./types";

type Defs = typeof routes;
type Part<R extends RouteName, K extends "params" | "query" | "body"> = Defs[R] extends { [P in K]: infer S extends z.ZodType } ? z.output<S> : undefined;

export interface Input<R extends RouteName> {
  c: Ctx;
  params: Part<R, "params">;
  query: Part<R, "query">;
  body: Part<R, "body">;
}

export type Handler<R extends RouteName> = (input: Input<R>) => Promise<ResponseOf<R>>;

interface LooseDef {
  method: "GET" | "POST" | "DELETE";
  path: string;
  auth: "public" | "user" | "admin";
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  response: z.ZodType;
}

export interface RouteOptions {
  /** look up the session on a public route (to mark the viewer's own rows) */
  session?: boolean;
  /** request body limit in bytes (default 32 KB) */
  bodyLimit?: number;
}

function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const message = r.error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
  throw badRequest(message.slice(0, 300));
}

async function readJson(c: Ctx, limit: number): Promise<unknown> {
  if (!/^application\/json\b/i.test(c.req.header("Content-Type") ?? "")) throw new AppError(415, "unsupported_media_type", "Send JSON (Content-Type: application/json).");
  const declared = Number(c.req.header("Content-Length") ?? "0");
  if (declared > limit) throw new AppError(413, "payload_too_large", "That request is too large.");
  const text = await c.req.text();
  if (text.length > limit) throw new AppError(413, "payload_too_large", "That request is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "bad_request", "The request couldn't be read.");
  }
}

export function addRoute<R extends RouteName>(app: Hono<AppEnv>, name: R, handler: Handler<R>, opts: RouteOptions = {}) {
  const def = routes[name] as LooseDef;
  app.on(def.method, def.path, async (c) => {
    if (def.auth !== "public" || opts.session) await loadSession(c);
    if (def.auth !== "public" && !c.var.user) throw unauthorized();
    if (def.auth === "admin" && c.var.user?.role !== "admin") throw forbidden();
    const input = {
      c,
      params: def.params ? parse(def.params, c.req.param()) : undefined,
      query: def.query ? parse(def.query, c.req.query()) : undefined,
      body: def.body ? parse(def.body, await readJson(c, opts.bodyLimit ?? 32 * 1024)) : undefined,
    } as Input<R>;
    const out = await handler(input);
    const checked = def.response.safeParse(out);
    if (!checked.success) {
      console.error(JSON.stringify({ msg: "response failed its schema", route: name, issues: checked.error.issues.slice(0, 5) }));
      throw new AppError(500, "server_error", "Something went wrong on our side. Try again.");
    }
    // Same answer for everyone: let the browser reuse it for a minute (never for session-aware routes).
    if (def.method === "GET" && def.auth === "public" && !opts.session) c.header("Cache-Control", "public, max-age=60");
    return c.json(checked.data as object);
  });
}
