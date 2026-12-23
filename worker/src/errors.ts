/**
 * Every API error leaves as `{"error": {"code", "message"}}`. SQL text, driver messages and stacks never reach
 * the client; 5xx errors are logged without request bodies, query strings or locations.
 */

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (message = "We couldn't find that.") => new AppError(404, "not_found", message);
export const badRequest = (message: string) => new AppError(400, "validation_error", message);
export const unauthorized = () => new AppError(401, "unauthorized", "Sign in to continue.");
export const forbidden = (message = "You don't have access to that.") => new AppError(403, "forbidden", message);
export const rateLimited = (message = "Too many requests. Wait a minute and try again.") => new AppError(429, "rate_limited", message);

/** SQLite constraint failures that mean "you sent something wrong", not "we broke". */
export function fromDbError(err: unknown): AppError | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (/UNIQUE constraint failed/i.test(msg)) return new AppError(409, "conflict", "That already exists.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) return badRequest("That refers to something that doesn't exist.");
  if (/CHECK constraint failed/i.test(msg)) return badRequest("A value is out of range.");
  return null;
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  return fromDbError(err) ?? new AppError(500, "server_error", "Something went wrong on our side. Try again.");
}
