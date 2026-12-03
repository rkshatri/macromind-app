/**
 * End-to-end web push test with a fake push service.
 * Requires `wrangler dev --test-scheduled` with .dev.vars containing VAPID keys and PUSH_ALLOW_LOCAL=1.
 *   npx tsx scripts/push-test.ts
 * Verifies: subscription, cron picks the user at their local reminder time, the push carries a valid
 * ES256 VAPID JWT, no double-send in the same day, and the SW message endpoint returns the right copy.
 */
import http from 'node:http';
import fs from 'node:fs';
import { CONSENT_VERSION } from '../src/shared/types';

const BASE = 'http://127.0.0.1:8787';
const pub = fs.readFileSync('.dev.vars', 'utf8').match(/VAPID_PUBLIC_KEY=(\S+)/)![1];
let cookie = '';
let fails = 0;
const check = (ok: unknown, m: string) => { console.log(`${ok ? '✓' : '✗'} ${m}`); if (!ok) fails++; };

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const j = await r.json(); if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(j)}`);
  return j as T;
}

const received: { auth: string; ttl: string }[] = [];
const server = http.createServer((req, res) => {
  received.push({ auth: String(req.headers.authorization ?? ''), ttl: String(req.headers.ttl ?? '') });
  res.statusCode = req.url === '/gone' ? 410 : 201; res.end();
}).listen(9999);

async function verifyJwt(header: string): Promise<boolean> {
  const m = header.match(/^vapid t=([^,]+), k=(\S+)$/);
  if (!m || m[2] !== pub) return false;
  const [h, c, s] = m[1].split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  if (claims.aud !== 'http://127.0.0.1:9999' || claims.exp < Date.now() / 1000) return false;
  const key = await crypto.subtle.importKey('raw', Buffer.from(pub, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(s, 'base64url'), new TextEncoder().encode(`${h}.${c}`));
}
// Wrangler's local explorer API invokes the scheduled() handler.
const cron = () => fetch(BASE + '/cdn-cgi/local/explorer/api/local/scheduled?worker=macromind', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cron: '*/15 * * * *' }),
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

try {
  await api('POST', '/session');
  await api('POST', '/consent', { version: CONSENT_VERSION });
  await api('PUT', '/profile', { sex: 'male', birthYear: 1994, heightCm: 180, weightKg: 82, activity: 'moderate', goal: 'lose', rate: 0.005, diet: [], units: 'metric', mealsPerDay: 4, allergies: [], health: { pregnant: false, kidney: false, diabetes: false, eatingDisorder: false } });
  await api('PUT', '/schedule', { default: { wake: '07:00', sleep: '23:00', blocks: [] }, weekdays: {} });
  const s = await api<{ foods: { id: string }[] }>('GET', '/foods/starter');
  await api('PUT', '/my-foods', { keep: s.foods.slice(0, 25).map((f) => f.id) });

  const key = await api<{ publicKey: string | null }>('GET', '/push/key');
  check(key.publicKey === pub, 'public key served');
  let rejected = false;
  try { await api('PUT', '/push/subscription', { subscription: { endpoint: 'https://evil.example.com/x', keys: { p256dh: 'AAAA', auth: 'BBBB' } } }); } catch { rejected = true; }
  check(rejected, 'non-push-service endpoint rejected (no SSRF)');
  await api('PUT', '/push/subscription', { subscription: { endpoint: 'http://127.0.0.1:9999/sub1', keys: { p256dh: 'BPx', auth: 'abc' } } });
  await api('PUT', '/push/subscription', { subscription: { endpoint: 'http://127.0.0.1:9999/gone', keys: { p256dh: 'BPx', auth: 'abc' } } });

  // Reminder set to "now" in Tokyo; evening off.
  const tz = 'Asia/Tokyo';
  const nowTokyo = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const st = await api<{ devices: number }>('PUT', '/reminders', { tz, morning: nowTokyo, evening: null });
  check(st.devices === 2, '2 devices subscribed');

  await cron(); await wait(1500);
  check(received.length === 2, `cron sent ${received.length} push(es) at local ${nowTokyo} ${tz}`);
  check(received[0] && (await verifyJwt(received[0].auth)), 'VAPID JWT signature verifies (ES256)');
  check(received[0]?.ttl === '3600', 'TTL header set');
  const after = await api<{ devices: number }>('GET', '/reminders');
  check(after.devices === 1, 'expired (410) subscription removed');

  await cron(); await wait(1000);
  check(received.length === 2, 'no duplicate reminder the same day');

  const msg = await api<{ title: string; body: string; url: string }>('GET', '/push/message');
  check(msg.title === 'Your day is planned' && /meals/.test(msg.body), `SW message: "${msg.title}: ${msg.body}"`);
} catch (e) {
  console.error(e); fails++;
} finally {
  server.close();
  console.log(fails ? `\n${fails} failed` : '\nAll push checks passed');
  process.exit(fails ? 1 : 0);
}
