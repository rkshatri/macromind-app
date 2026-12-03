import { useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../hooks/useToast';
import { currentSubscription, enableReminders, ENABLE_FAIL_MESSAGE, pushSupport } from '../lib/push';
import { Icon } from './Icon';

const DONE_KEY = 'mm_push_ask_done';
const EATS_KEY = 'mm_eat_count';
const CONFIRM_KEY = 'mm_confirmed_once';

/** Record engagement that makes the reminder ask relevant. */
export function noteEngagement(kind: 'eat' | 'confirm') {
  try {
    if (kind === 'confirm') localStorage.setItem(CONFIRM_KEY, '1');
    else localStorage.setItem(EATS_KEY, String(Number(localStorage.getItem(EATS_KEY) || 0) + 1));
  } catch {
    /* storage unavailable */
  }
}

function eligible(): boolean {
  try {
    if (localStorage.getItem(DONE_KEY)) return false;
    return localStorage.getItem(CONFIRM_KEY) === '1' || Number(localStorage.getItem(EATS_KEY) || 0) >= 2;
  } catch {
    return false;
  }
}

/** One-time, in-context ask for the evening reminder. Never requests permission until the user taps "Turn on". */
export function PushAsk({ tick }: { tick: number }) {
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!eligible() || pushSupport() === 'unsupported') return;
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') return;
    let alive = true;
    currentSubscription()
      .then((s) => alive && setShow(!s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tick]);

  const done = () => {
    try {
      localStorage.setItem(DONE_KEY, '1');
    } catch {
      /* ignore */
    }
    setShow(false);
  };

  async function turnOn() {
    setBusy(true);
    try {
      const existing = await api.reminders().catch(() => null);
      const r = await enableReminders({ morning: existing && existing.devices > 0 ? existing.morning : null, evening: '20:30' });
      if (r.ok) {
        toast.success('Done. We’ll nudge you at 8:30pm if anything is left to check off.');
        done();
      } else {
        toast.show(ENABLE_FAIL_MESSAGE[r.reason], { ms: 8000 });
        if (r.reason !== 'ios-install') done();
      }
    } catch (e) {
      toast.error(e, 'Couldn’t turn on reminders. You can try again in Settings.');
    } finally {
      setBusy(false);
    }
  }

  if (!show) return null;
  return (
    <section className="push-ask" aria-labelledby="push-ask-title">
      <Icon name="clock" />
      <div className="stack-sm grow">
        <p id="push-ask-title">Want a nudge at 8:30pm to check off your day in one tap?</p>
        <div className="row gap-sm">
          <button type="button" className="btn btn-primary btn-sm" onClick={turnOn} disabled={busy}>
            {busy ? 'Turning on…' : 'Turn on'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={done}>
            Not now
          </button>
        </div>
      </div>
    </section>
  );
}
