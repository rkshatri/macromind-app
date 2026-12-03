/**
 * Web push reminders, with no third-party service.
 *
 * Design: pushes are EMPTY (no payload). The service worker wakes up and fetches /api/push/message
 * with the user's cookie, so no encryption code is needed and no notification content passes through
 * Google's/Apple's push servers. We only sign a VAPID JWT (ES256) per push.
 *
 * A cron trigger (every 15 min) finds users whose local reminder time just passed and sends a push.
 * Morning: "your day is planned". Evening: "check off your day", sent ONLY if meals are pending.
 */
import type { Env } from './env';
import type { PushMessage, PushSubscriptionJSON, ReminderSettings, ReminderState } from '../shared/types';
import { toMin } from '../core/util';

function b64urlToBytes(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
function bytesToB64url(bytes: ArrayBuffer | Uint8Array): string {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Push services we deliver to. Restricting hosts prevents the endpoint being used to make our Worker call arbitrary URLs. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function validEndpoint(endpoint: string, env: Env): boolean {
  try {
    const u = new URL(endpoint);
    if (env.PUSH_ALLOW_LOCAL === '1' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

let keyCache: { jwk: string; key: CryptoKey } | null = null;
async function signingKey(env: Env): Promise<CryptoKey> {
  const jwk = env.VAPID_PRIVATE_JWK!;
  if (keyCache?.jwk === jwk) return keyCache.key;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(jwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  keyCache = { jwk, key };
  return key;
}

export async function vapidJwt(env: Env, endpoint: string, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = bytesToB64url(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = bytesToB64url(new TextEncoder().encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: nowSec + 12 * 3600,
    sub: env.VAPID_SUBJECT ?? 'mailto:hello@macromind.app',
  })));
  const data = new TextEncoder().encode(`${header}.${claims}`);
  // WebCrypto ECDSA returns the raw r||s signature, which is exactly what JWS ES256 wants.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(env), data);
  return `${header}.${claims}.${bytesToB64url(sig)}`;
}

export function pushConfigured(env: Env): boolean {
  return !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK);
}

/** Returns false if the subscription is gone (404/410) and should be deleted. */
export async function sendPush(env: Env, endpoint: string): Promise<boolean> {
  const jwt = await vapidJwt(env, endpoint);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { TTL: '3600', Urgency: 'normal', Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`, 'Content-Length': '0' },
  });
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) console.warn('push failed', res.status, await res.text().catch(() => ''));
  return true;
}

// ---------- storage ----------

export async function saveSubscription(env: Env, userId: string, sub: PushSubscriptionJSON): Promise<void> {
  b64urlToBytes(sub.keys.p256dh); // throws on garbage
  await env.DB.prepare(
    `INSERT INTO push_subs (endpoint, user_id, p256dh, auth) VALUES (?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  ).bind(sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth).run();
}

export async function getReminders(env: Env, userId: string): Promise<ReminderState> {
  const [r, n] = await Promise.all([
    env.DB.prepare('SELECT tz, morning, evening FROM reminders WHERE user_id = ?').bind(userId).first<ReminderSettings>(),
    env.DB.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id = ?').bind(userId).first<{ n: number }>(),
  ]);
  return { tz: r?.tz ?? 'UTC', morning: r?.morning ?? null, evening: r?.evening ?? null, devices: n?.n ?? 0 };
}

export async function saveReminders(env: Env, userId: string, s: ReminderSettings): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO reminders (user_id, tz, morning, evening) VALUES (?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET tz = excluded.tz, morning = excluded.morning, evening = excluded.evening`,
  ).bind(userId, s.tz, s.morning, s.evening).run();
}

export function validTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** Local date + HH:MM in a timezone. */
export function localNow(tz: string, at = new Date()): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Is `time` within [target, target+window) minutes? Handles the window crossing midnight. */
export function due(time: string, target: string | null, windowMin = 45): boolean {
  if (!target) return false;
  const d = (toMin(time) - toMin(target) + 1440) % 1440;
  return d < windowMin;
}

interface ReminderRow { user_id: string; tz: string; morning: string | null; evening: string | null; last_morning: string | null; last_evening: string | null }

/** Cron: send due reminders. Cheap: no planning here; the message is built when the device asks for it. */
export async function runReminders(env: Env, at = new Date()): Promise<{ sent: number; removed: number }> {
  if (!pushConfigured(env)) return { sent: 0, removed: 0 };
  const rows = await env.DB.prepare(
    'SELECT r.* FROM reminders r WHERE EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id = r.user_id) AND (r.morning IS NOT NULL OR r.evening IS NOT NULL)',
  ).all<ReminderRow>();
  let sent = 0, removed = 0;
  for (const r of rows.results) {
    const { date, time } = localNow(r.tz, at);
    let kind: 'morning' | 'evening' | null = null;
    if (due(time, r.morning) && r.last_morning !== date) kind = 'morning';
    else if (due(time, r.evening) && r.last_evening !== date) {
      // Only nudge in the evening if there's something to check off.
      const pending = await env.DB.prepare(
        `SELECT COUNT(*) n FROM plan_meals pm JOIN plans p ON p.id = pm.plan_id
         WHERE p.user_id = ? AND p.date = ? AND pm.status = 'planned' AND pm.time <= ?`,
      ).bind(r.user_id, date, time).first<{ n: number }>();
      if (pending?.n) kind = 'evening';
      else await env.DB.prepare('UPDATE reminders SET last_evening = ? WHERE user_id = ?').bind(date, r.user_id).run();
    }
    if (!kind) continue;
    await env.DB.prepare(`UPDATE reminders SET last_${kind} = ?, last_kind = ? WHERE user_id = ?`).bind(date, kind, r.user_id).run();
    const subs = await env.DB.prepare('SELECT endpoint FROM push_subs WHERE user_id = ?').bind(r.user_id).all<{ endpoint: string }>();
    for (const s of subs.results) {
      try {
        if (await sendPush(env, s.endpoint)) sent++;
        else { await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(s.endpoint).run(); removed++; }
      } catch (e) { console.warn('push error', String(e)); }
    }
    await env.DB.prepare("INSERT INTO events (user_id, type, payload) VALUES (?, 'reminder_sent', ?)").bind(r.user_id, JSON.stringify({ kind })).run();
  }
  return { sent, removed };
}

export function morningMessage(meals: { label: string; time: string }[], protein: number, hideNumbers: boolean): PushMessage {
  const first = meals[0];
  const body = hideNumbers
    ? `${meals.length} meals planned around your day.${first ? ` First up: ${first.label.toLowerCase()} at ${first.time}.` : ''}`
    : `${meals.length} meals, ${Math.round(protein)} g protein.${first ? ` First up: ${first.label.toLowerCase()} at ${first.time}.` : ''}`;
  return { title: 'Your day is planned', body, url: '/today', tag: 'mm-morning' };
}

export function eveningMessage(pending: number): PushMessage {
  return {
    title: 'Finish your day in one tap',
    body: pending === 1 ? '1 meal not checked off. Ate it as planned?' : `${pending} meals not checked off. Ate them as planned?`,
    url: '/today?confirm=1',
    tag: 'mm-evening',
  };
}
