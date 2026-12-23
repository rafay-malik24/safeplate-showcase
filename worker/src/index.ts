/** Worker entry: /api/* goes to the Hono app (static files are served before this); the cron runs the spend guard. */
import app from "./app";
import type { Bindings } from "./env";
import { guard } from "./guard";

export default {
  fetch: app.fetch,
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(guard(env));
  },
} satisfies ExportedHandler<Bindings>;
