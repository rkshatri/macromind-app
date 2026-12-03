import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv, Env } from './env';
import { HttpError } from './env';

/**
 * Anonymous-first auth: the first visit creates a user and a long-lived session cookie (no signup friction).
 * A recovery code (shown once, stored hashed) lets the user log in on other devices / after clearing cookies.
 * Email magic links can be added later without changing this model (users.email is reserved).
 */
export const COOKIE = 'mm_session';
const SESSION_DAYS = 400;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomId(bytes = 16): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
export function recoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]);
  return `MM-${chars.slice(0, 5).join('')}-${chars.slice(5, 10).join('')}-${chars.slice(10, 15).join('')}-${chars.slice(15, 20).join('')}`;
}
export function normalizeCode(code: string): string {
  const raw = code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^MM/, '');
  if (raw.length !== 20) return '';
  return `MM-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}

export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomId(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
    .bind(await sha256(token), userId, expires.toISOString())
    .run();
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    expires,
  });
}

export async function userFromCookie(c: Context<AppEnv>): Promise<string | null> {
  const token = getCookie(c, COOKIE);
  if (!token || token.length > 100) return null;
  const row = await c.env.DB.prepare(
    "SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
  ).bind(await sha256(token), new Date().toISOString()).first<{ user_id: string }>();
  return row?.user_id ?? null;
}

export async function createUser(env: Env): Promise<string> {
  const id = 'u_' + randomId(12);
  await env.DB.prepare("INSERT INTO users (id, last_seen) VALUES (?, datetime('now'))").bind(id).run();
  return id;
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: '/' });
}

/** Requires a valid session; sets c.var.userId. Touches last_seen at most once per hour. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const userId = await userFromCookie(c);
  if (!userId) throw new HttpError(401, 'Not signed in', 'Call POST /api/session first.');
  c.set('userId', userId);
  c.executionCtx.waitUntil(
    c.env.DB.prepare("UPDATE users SET last_seen = datetime('now') WHERE id = ? AND (last_seen IS NULL OR last_seen < datetime('now','-1 hour'))")
      .bind(userId).run().then(() => undefined, () => undefined),
  );
  await next();
};
