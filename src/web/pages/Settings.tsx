import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Me, Profile, Targets } from '../../shared/types';
import { api } from '../api';
import { FeedbackForm } from '../components/FeedbackSheet';
import { Icon } from '../components/Icon';
import { LegalFooter } from '../components/LegalFooter';
import { PageHeader } from '../components/PageHeader';
import { draftFromProfile, defaultProfileDraft, ProfileFields, toProfileInput, validateProfile, type ProfileDraft } from '../components/ProfileForm';
import { RemindersSection } from '../components/RemindersSection';
import { RestoreForm } from '../components/RestoreForm';
import { draftFromSchedule, ScheduleFields, toSchedule, validateSchedule, type ScheduleDraft } from '../components/ScheduleForm';
import { ConfirmDialog, Sheet } from '../components/Sheet';
import { ManualTargetsForm, SafetyCallout, TargetsOrHidden } from '../components/TargetsEditor';
import { Segmented, Toggle } from '../components/Segmented';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { localDate } from '../lib/format';

export default function Settings() {
  useTitle('Settings');
  const { me } = useMe();
  if (!me) return null;
  return (
    <div className="page">
      <PageHeader title="Settings" sub={<span className="hand-sub">the kitchen drawer: targets, schedule, account</span>} />
      {me.profile && <TargetsSection profile={me.profile} me={me} />}
      {me.profile && <VarietySection profile={me.profile} me={me} />}
      {me.profile && <NumbersSection profile={me.profile} me={me} />}
      <ProfileSection me={me} />
      <ScheduleSection me={me} />
      <RemindersSection />
      <AccountSection me={me} />
      <section className="card stack" aria-labelledby="fb-title">
        <h2 id="fb-title" className="h3">
          Feedback
        </h2>
        <FeedbackForm compact />
      </section>
      <LegalFooter compact />
    </div>
  );
}

function TargetsSection({ profile, me }: { profile: Profile; me: Me }) {
  const { setMe } = useMe();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(manual: Targets | null) {
    setBusy(true);
    try {
      const p = await api.putProfile(toProfileInput(draftFromProfile(profile), manual));
      setMe({ ...me, profile: p });
      setEditing(false);
      toast.success(manual ? 'Targets saved. Today’s plan will follow them.' : 'Back to automatic targets');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="targets-title">
      <div className="row between">
        <h2 id="targets-title" className="h3">
          Daily targets
        </h2>
        <span className={`stat-tag ${profile.targetsMode === 'auto' ? 'is-learned' : ''}`}>{profile.targetsMode === 'auto' ? 'Automatic' : 'Manual'}</span>
      </div>
      <SafetyCallout profile={profile} />
      <TargetsOrHidden profile={profile} />
      {profile.safety?.hideNumbers ? null : editing ? (
        <ManualTargetsForm initial={profile.targets} busy={busy} onSave={save} onCancel={() => setEditing(false)} />
      ) : (
        <div className="row gap-sm wrap">
          <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
            <Icon name="edit" size={18} /> Edit manually
          </button>
          {profile.targetsMode === 'manual' && (
            <button type="button" className="btn btn-ghost" onClick={() => save(null)} disabled={busy}>
              Use automatic targets
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function ProfileSection({ me }: { me: Me }) {
  const { setMe } = useMe();
  const toast = useToast();
  const [draft, setDraft] = useState<ProfileDraft>(() => (me.profile ? draftFromProfile(me.profile) : defaultProfileDraft()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err = validateProfile(draft);
    setError(err);
    if (err) return;
    setBusy(true);
    try {
      const keepManual = me.profile?.targetsMode === 'manual' ? me.profile.targets : null;
      // hideNumbers is edited in its own toggle; always send the latest saved value.
      const p = await api.putProfile({ ...toProfileInput(draft, keepManual), hideNumbers: me.profile?.hideNumbers ?? null });
      setMe({ ...me, profile: p });
      toast.success('Profile saved');
    } catch (e2) {
      toast.error(e2);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={save} aria-labelledby="profile-title">
      <h2 id="profile-title" className="h3">
        Goal, body and units
      </h2>
      <ProfileFields draft={draft} onChange={setDraft} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save profile'}
      </button>
    </form>
  );
}

function ScheduleSection({ me }: { me: Me }) {
  const { setMe } = useMe();
  const toast = useToast();
  const [draft, setDraft] = useState<ScheduleDraft>(() => draftFromSchedule(me.schedule));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err = validateSchedule(draft);
    setError(err);
    if (err) return;
    setBusy(true);
    try {
      const s = await api.putSchedule(toSchedule(draft, me.schedule));
      setMe({ ...me, schedule: s });
      toast.success('Schedule saved. Future plans will follow it.');
    } catch (e2) {
      toast.error(e2);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={save} aria-labelledby="sched-title">
      <h2 id="sched-title" className="h3">
        Your day
      </h2>
      <ScheduleFields draft={draft} onChange={setDraft} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save schedule'}
      </button>
    </form>
  );
}

function AccountSection({ me }: { me: Me }) {
  const { setMe, restart } = useMe();
  const toast = useToast();
  const nav = useNavigate();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [confirm, setConfirm] = useState<'logout' | 'delete' | 'rotate' | null>(null);

  async function makeCode() {
    setConfirm(null);
    setBusy('code');
    try {
      const r = await api.recovery();
      setCode(r.code);
      setMe({ ...me, user: { ...me.user, hasRecovery: true } });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Copied. Keep it somewhere safe, like a password manager.');
    } catch {
      toast.show('Couldn’t copy automatically. Select the code and copy it.');
    }
  }

  async function exportData() {
    setBusy('export');
    try {
      const blob = await api.exportData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `macromind-export-${localDate()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  }

  async function logout() {
    setBusy('logout');
    try {
      await api.logout();
      setConfirm(null);
      sessionStorage.clear();
      nav('/', { replace: true });
      await restart();
      toast.show('Logged out on this device');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  }

  async function del() {
    setBusy('delete');
    try {
      await api.deleteAccount();
      setConfirm(null);
      sessionStorage.clear();
      nav('/', { replace: true });
      await restart();
      toast.show('Your account and all its data were deleted.');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card stack" aria-labelledby="acct-title">
      <h2 id="acct-title" className="h3">
        Account
      </h2>

      <div className="subcard stack">
        <h3 className="h4">Save your account</h3>
        <p className="muted small">
          You’re using MacroMind anonymously. A recovery code is your login: use it to open MacroMind on another device, or to get back in if this
          browser’s data is cleared.
        </p>
        {code ? (
          <div className="stack-sm">
            <div className="code-box">
              <code className="mono" aria-label="Your recovery code">
                {code}
              </code>
              <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
                <Icon name="copy" size={16} /> Copy
              </button>
            </div>
            <p className="warn-text small">We show this code only once. Store it in a password manager or take a screenshot.</p>
          </div>
        ) : me.user.hasRecovery ? (
          <div className="row between wrap gap-sm">
            <span className="small">
              <Icon name="check" size={16} /> Recovery code saved
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm('rotate')} disabled={busy === 'code'}>
              Make a new code
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" onClick={makeCode} disabled={busy === 'code'}>
            {busy === 'code' ? 'Creating…' : 'Create my recovery code'}
          </button>
        )}
      </div>

      <div className="subcard stack-sm">
        <h3 className="h4">Use on this device</h3>
        <p className="muted small">Have a code from another device? Enter it here to switch this device to that account.</p>
        <button type="button" className="btn btn-secondary" onClick={() => setRestoreOpen(true)}>
          Enter a recovery code
        </button>
      </div>

      <div className="list-actions">
        <button type="button" className="list-action" onClick={exportData} disabled={busy === 'export'}>
          <Icon name="download" />
          <span>{busy === 'export' ? 'Preparing…' : 'Export my data'}</span>
        </button>
        <button type="button" className="list-action" onClick={() => setConfirm('logout')}>
          <Icon name="logout" />
          <span>Log out</span>
        </button>
        <button type="button" className="list-action is-danger" onClick={() => setConfirm('delete')}>
          <Icon name="trash" />
          <span>Delete account</span>
        </button>
      </div>

      <Sheet open={restoreOpen} onClose={() => setRestoreOpen(false)} title="Use on this device">
        <RestoreForm onDone={() => setRestoreOpen(false)} />
      </Sheet>

      <ConfirmDialog
        open={confirm === 'rotate'}
        title="Make a new recovery code?"
        body={<p>Your old code will stop working. Devices already signed in stay signed in.</p>}
        confirmLabel="Make new code"
        busy={busy === 'code'}
        onConfirm={makeCode}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'logout'}
        title="Log out of this device?"
        body={
          me.user.hasRecovery ? (
            <p>You can get back in with your recovery code.</p>
          ) : (
            <p>
              <strong>You haven’t saved a recovery code.</strong> If you log out now, you won’t be able to get this account back. Create a code first.
            </p>
          )
        }
        confirmLabel="Log out"
        danger={!me.user.hasRecovery}
        busy={busy === 'logout'}
        onConfirm={logout}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title="Delete your account?"
        body={
          <p>
            This permanently deletes your profile, foods, plans, logs and weigh-ins. It can’t be undone. You may want to <strong>export your data</strong>{' '}
            first.
          </p>
        }
        confirmLabel="Delete everything"
        danger
        busy={busy === 'delete'}
        onConfirm={del}
        onClose={() => setConfirm(null)}
      />
    </section>
  );
}

function VarietySection({ profile, me }: { profile: Profile; me: Me }) {
  const { setMe } = useMe();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [value, setValue] = useState<'varied' | 'same'>(profile.variety ?? 'varied');

  async function set(v: 'varied' | 'same') {
    if (v === value) return;
    const before = value;
    setValue(v); // optimistic: the toggle moves on tap, even on a slow connection
    setBusy(true);
    try {
      const manual = profile.targetsMode === 'manual' ? profile.targets : null;
      const p = await api.putProfile({ ...toProfileInput(draftFromProfile(profile), manual), variety: v });
      setMe({ ...me, profile: p });
      toast.show(v === 'varied' ? 'Mixing it up from your next plan.' : 'Favourites can repeat from your next plan.');
    } catch (e) {
      setValue(before);
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack-sm" aria-labelledby="variety-title" aria-busy={busy}>
      <h2 id="variety-title" className="h3">
        Variety
      </h2>
      <Segmented
        label="Eating the same thing two days running?"
        value={value}
        options={[
          { value: 'varied', label: 'Mix it up' },
          { value: 'same', label: 'Repeats are fine' },
        ]}
        onChange={(v) => !busy && void set(v)}
      />
      <p className="hint">
        {value === 'varied'
          ? 'No meal from yesterday, and never the same meal twice in one day.'
          : 'Good for meal prep: favourites come back often, but never twice in one day.'}
      </p>
    </section>
  );
}

function NumbersSection({ profile, me }: { profile: Profile; me: Me }) {
  const { setMe } = useMe();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!profile.safety?.hideNumbers;

  async function set(v: boolean) {
    setBusy(true);
    try {
      const manual = profile.targetsMode === 'manual' ? profile.targets : null;
      const p = await api.putProfile({ ...toProfileInput(draftFromProfile(profile), manual), hideNumbers: v });
      setMe({ ...me, profile: p });
      toast.show(p.safety?.hideNumbers ? 'Numbers hidden. You’ll see foods and portions only.' : 'Numbers are visible again.');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack-sm" aria-labelledby="numbers-title" aria-busy={busy}>
      <h2 id="numbers-title" className="h3">
        Display
      </h2>
      <Toggle
        label="Hide calorie and macro numbers"
        checked={on}
        onChange={(v) => !busy && set(v)}
        hint="Show foods and portions only. MacroMind still balances your meals in the background."
      />
    </section>
  );
}
