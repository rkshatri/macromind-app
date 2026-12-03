import { useEffect, useState } from 'react';
import type { ReminderState } from '../../shared/types';
import { api } from '../api';
import { useToast } from '../hooks/useToast';
import { browserTz, currentSubscription, disableRemindersOnDevice, enableReminders, ENABLE_FAIL_MESSAGE, pushSupport } from '../lib/push';
import { Icon } from './Icon';
import { Toggle } from './Segmented';

const DEFAULT_MORNING = '07:30';
const DEFAULT_EVENING = '20:30';

export function RemindersSection() {
  const toast = useToast();
  const support = pushSupport();
  const [state, setState] = useState<ReminderState | null>(null);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [morningOn, setMorningOn] = useState(true);
  const [morning, setMorning] = useState(DEFAULT_MORNING);
  const [eveningOn, setEveningOn] = useState(true);
  const [evening, setEvening] = useState(DEFAULT_EVENING);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const applyState = (s: ReminderState) => {
    setState(s);
    if (s.devices > 0 || s.morning || s.evening) {
      setMorningOn(!!s.morning);
      setEveningOn(!!s.evening);
    }
    if (s.morning) setMorning(s.morning);
    if (s.evening) setEvening(s.evening);
  };

  useEffect(() => {
    api.reminders().then(applyState).catch(() => {});
    currentSubscription()
      .then((s) => setSubscribed(!!s))
      .catch(() => setSubscribed(false));
  }, []);

  const times = () => ({ morning: morningOn ? morning : null, evening: eveningOn ? evening : null });

  async function turnOn() {
    setProblem(null);
    setBusy(true);
    try {
      const r = await enableReminders(times());
      if (r.ok) {
        applyState(r.state);
        setSubscribed(true);
        toast.success('Reminders are on for this device');
      } else setProblem(ENABLE_FAIL_MESSAGE[r.reason]);
    } catch (e) {
      toast.error(e, 'Couldn’t turn on reminders. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await disableRemindersOnDevice();
      setSubscribed(false);
      const s = await api.reminders().catch(() => null);
      if (s) setState(s);
      toast.show('Reminders are off on this device');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  async function saveTimes() {
    setBusy(true);
    try {
      applyState(await api.putReminders({ tz: browserTz(), ...times() }));
      toast.success('Reminder times saved');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const devices = state?.devices ?? 0;

  return (
    <section className="card stack" aria-labelledby="rem-title">
      <div className="row between">
        <h2 id="rem-title" className="h3">
          Reminders
        </h2>
        {devices > 0 && (
          <span className="stat-tag is-learned">
            On for {devices} {devices === 1 ? 'device' : 'devices'}
          </span>
        )}
      </div>
      <p className="muted small">Two quiet nudges a day, at most. No marketing, ever.</p>

      <div className="subcard stack-sm">
        <Toggle label="Morning: your day is planned" checked={morningOn} onChange={setMorningOn} />
        {morningOn && (
          <label className="field">
            <span className="sr-only">Morning reminder time</span>
            <input type="time" className="input" value={morning} onChange={(e) => e.target.value && setMorning(e.target.value)} />
          </label>
        )}
        <Toggle label="Evening: check off your day in one tap" checked={eveningOn} onChange={setEveningOn} hint="Only sent if meals are left to check off." />
        {eveningOn && (
          <label className="field">
            <span className="sr-only">Evening reminder time</span>
            <input type="time" className="input" value={evening} onChange={(e) => e.target.value && setEvening(e.target.value)} />
          </label>
        )}
      </div>

      {support === 'ios-install' && (
        <p className="callout small">
          <Icon name="info" />
          <span>{ENABLE_FAIL_MESSAGE['ios-install']}</span>
        </p>
      )}
      {support === 'unsupported' && <p className="muted small">{ENABLE_FAIL_MESSAGE.unsupported}</p>}
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}

      {support === 'supported' &&
        (subscribed ? (
          <div className="row gap-sm wrap">
            <button type="button" className="btn btn-primary" onClick={saveTimes} disabled={busy}>
              {busy ? 'Saving…' : 'Save times'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={turnOff} disabled={busy}>
              Turn off on this device
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" onClick={turnOn} disabled={busy || subscribed === null || (!morningOn && !eveningOn)}>
            <Icon name="clock" size={18} /> {busy ? 'Turning on…' : 'Turn on reminders on this device'}
          </button>
        ))}
      {support !== 'supported' && devices > 0 && (
        <button type="button" className="btn btn-secondary" onClick={saveTimes} disabled={busy}>
          Save times for my other devices
        </button>
      )}
    </section>
  );
}
