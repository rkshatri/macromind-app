export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** Workers AI binding (optional; enables LLM food parsing). */
  AI?: Ai;
  /** Bearer token for /api/admin/* (set with `wrangler secret put ADMIN_TOKEN`). */
  ADMIN_TOKEN?: string;
}

export interface Vars { userId: string }
export type AppEnv = { Bindings: Env; Variables: Vars };

export class HttpError extends Error {
  constructor(public status: number, message: string, public detail?: string) { super(message); }
}
