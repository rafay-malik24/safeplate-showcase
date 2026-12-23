import type { Context } from "hono";
import type { Role } from "@safeplate/shared";
import type { Sql } from "./data/sql";
import type { Bindings, Config } from "./env";

export interface SessionUser {
  userId: number;
  name: string;
  email: string;
  role: Role;
}

export interface Vars {
  cfg: Config;
  sql: Sql;
  /** set by loadSession on routes that need a session, and on every state-changing request */
  user: SessionUser | null;
  sessionHash: string | null;
}

export type AppEnv = { Bindings: Bindings; Variables: Vars };
export type Ctx = Context<AppEnv>;
