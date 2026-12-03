// Web push reminders: capability checks and the subscribe/unsubscribe flow.
import type { PushSubscriptionJSON as PushSubJSON, ReminderSettings, ReminderState } from '../../shared/types';
import { api } from '../api';

export type PushSupport = 'supported' | 'ios-install' | 'unsupported';

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function pushSupport(): PushSupport {
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (ok) return 'supported';
  // iOS Safari only exposes web push to sites added to the home screen.
  if (isIOS() && !isStandalone()) return 'ios-install';
  return 'unsupported';
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  return navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

export function browserTz(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export type EnableResult =
  | { ok: true; state: ReminderState }
  | { ok: false; reason: 'unsupported' | 'ios-install' | 'denied' | 'not-configured' };

/** Full opt-in flow. Must be called from a user gesture (it requests notification permission). */
export async function enableReminders(times: { morning: string | null; evening: string | null }): Promise<EnableResult> {
  const support = pushSupport();
  if (support !== 'supported') return { ok: false, reason: support };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, reason: 'denied' };
  const { publicKey } = await api.pushKey();
  if (!publicKey) return { ok: false, reason: 'not-configured' };
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  await api.putSubscription(sub.toJSON() as PushSubJSON);
  const settings: ReminderSettings = { tz: browserTz(), morning: times.morning, evening: times.evening };
  const state = await api.putReminders(settings);
  return { ok: true, state };
}

/** Unsubscribe this device. Returns true if there was a subscription. */
export async function disableRemindersOnDevice(): Promise<boolean> {
  const sub = await currentSubscription();
  if (!sub) return false;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => false);
  await api.deleteSubscription(endpoint);
  return true;
}

export const ENABLE_FAIL_MESSAGE: Record<Exclude<EnableResult, { ok: true }>['reason'], string> = {
  unsupported: 'This browser can’t show reminders. Try Chrome, Edge, Firefox or Safari.',
  'ios-install': 'On iPhone, tap Share → Add to Home Screen, then open MacroMind from your home screen to turn on reminders.',
  denied: 'Notifications are blocked for MacroMind. Allow them in your browser or system settings, then try again.',
  'not-configured': 'Reminders aren’t set up on this server yet.',
};
