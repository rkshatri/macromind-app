export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** Workers AI binding (optional; enables LLM food parsing). */
  AI?: Ai;
  /** Bearer token for /api/admin/* (set with `wrangler secret put ADMIN_TOKEN`). */
  ADMIN_TOKEN?: string;
  /** Web push (see scripts/vapid.ts). Without these, reminders are simply unavailable. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_SUBJECT?: string;
  /** "1" only in local dev: allow push endpoints on localhost (for testing). */
  PUSH_ALLOW_LOCAL?: string;
}

export interface Vars { userId: string }
export type AppEnv = { Bindings: Env; Variables: Vars };

export class HttpError extends Error {
  constructor(public status: number, message: string, public detail?: string) { super(message); }
}
