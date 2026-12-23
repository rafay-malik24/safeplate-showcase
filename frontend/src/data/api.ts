/**
 * SafePlateApi: one method per route in shared/src/api.ts, typed from the shared zod schemas. The mock adapter
 * (mock/adapter.ts) and the fetch adapter (http.ts, Phase 4/5) both implement it, so screens never know which
 * one they talk to. Arguments are positional in route order: params, then query, then body (only the parts a
 * route has), e.g.
 *   api.search({ q: "pho", sort: "near", lat, lng })      api.establishment({ licenseNo })
 *   api.addReview({ licenseNo }, { rating: 4, body })      api.me()
 * Query and body fields with a default (sort, limit, radius, ...) may be omitted.
 */
import type { z } from "zod";
import type { ErrorResponse, ResponseOf, RouteName, routes } from "@safeplate/shared";

type Def<R extends RouteName> = (typeof routes)[R];
type Simplify<T> = { [K in keyof T]: T[K] } & {};
type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];

/** A schema's parsed (output) type, with every key the caller may leave out (optional or defaulted) optional. */
export type InputOf<S extends z.ZodType> = Simplify<
  Pick<z.output<S>, RequiredKeys<z.input<S>> & keyof z.output<S>> & Partial<Omit<z.output<S>, RequiredKeys<z.input<S>>>>
>;

type ParamsArg<R extends RouteName> = Def<R> extends { params: infer S extends z.ZodType } ? [params: z.output<S>] : [];
type QueryArg<R extends RouteName> = Def<R> extends { query: infer S extends z.ZodType }
  ? {} extends InputOf<S> ? [query?: InputOf<S>] : [query: InputOf<S>]
  : [];
type BodyArg<R extends RouteName> = Def<R> extends { body: infer S extends z.ZodType } ? [body: InputOf<S>] : [];

/** The arguments of a route's method: [params?, query?, body?] for the parts the route has. */
export type ArgsOf<R extends RouteName> = [...ParamsArg<R>, ...QueryArg<R>, ...BodyArg<R>];
/** Route parts by name, for hooks and query keys. */
export type ParamsOf<R extends RouteName> = Def<R> extends { params: infer S extends z.ZodType } ? z.output<S> : never;
export type QueryOf<R extends RouteName> = Def<R> extends { query: infer S extends z.ZodType } ? InputOf<S> : never;
export type BodyOf<R extends RouteName> = Def<R> extends { body: infer S extends z.ZodType } ? InputOf<S> : never;

/**
 * health · meta · nearby · search · establishment · inspections · reviews · addReview · chains · chainCompare ·
 * neighborhoods · violationCategories · violationTypes · recovery · reviewsVsInspections · neighborhoodInsights ·
 * logout · me · csrf · follows · follow · unfollow · alerts · readAlert · deleteMe · adminInspection ·
 * adminDeleteReview (exactly the keys of `routes`).
 */
export type SafePlateApi = { [R in RouteName]: (...args: ArgsOf<R>) => Promise<ResponseOf<R>> };

/** Error codes the adapters use (the backend's ErrorResponse codes). */
export type ApiErrorCode =
  | "validation_error" // 400
  | "unauthorized" // 401 signed out, or wrong email/password (one generic message)
  | "forbidden" // 403 signed in without the role
  | "not_found" // 404
  | "conflict" // 409 duplicate (email, inspection on that date)
  | "rate_limited" // 429
  | "mock_error" // 503 injected by ?mockError
  | "network_error" // fetch failed
  | "bad_response" // response failed its schema
  | (string & {});

/** An API failure: HTTP status + the ErrorResponse envelope's code and message (safe to show as plain text). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
  /** the wire shape (ErrorResponse) */
  toResponse(): ErrorResponse {
    return { error: { code: this.code, message: this.message } };
  }
  static from(status: number, body: unknown): ApiError {
    const e = (body as Partial<ErrorResponse> | null)?.error;
    return typeof e?.code === "string" && typeof e.message === "string"
      ? new ApiError(status, e.code, e.message)
      : new ApiError(status, status >= 500 ? "server_error" : "http_error", `Request failed (${status}).`);
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
/** 401: signed out (or the session expired). */
export const isUnauthorized = (e: unknown) => isApiError(e) && e.status === 401;
