import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { CONSENT_VERSION, type Food, type Profile } from '../../shared/types';
import { api, ApiError } from '../api';
import { FoodSearch } from '../components/FoodSearch';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import {
  defaultProfileDraft,
  draftFromProfile,
  MINOR_MESSAGE,
  ProfileFields,
  toProfileInput,
  validateProfile,
  type ProfileDraft,
} from '../components/ProfileForm';
import { draftFromSchedule, ScheduleFields, toSchedule, validateSchedule, type ScheduleDraft } from '../components/ScheduleForm';
import { Skel } from '../components/Skeleton';
import { ManualTargetsForm, SafetyCallout, TargetsOrHidden } from '../components/TargetsEditor';
import { useSessionState } from '../hooks/misc';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { allergenConflict, CATEGORY_LABEL, fitsDiet, groupByCategory } from '../lib/format';

const STEPS = ['Before we start', 'Goal and body', 'Your day', 'Foods you keep', 'Your targets'];
const MIN_PICKS = 8;
const DRAFT_KEYS = ['mm_ob_step2', 'mm_ob_profile', 'mm_ob_schedule', 'mm_ob_picks', 'mm_ob_extra'];

export default function Onboarding() {
  const { me, refresh, setMe } = useMe();
  const toast = useToast();
  const nav = useNavigate();
  // Already-onboarded users who land here go home (checked once, so finishing the wizard doesn't bounce).
  const [wasOnboarded] = useState(() => !!me?.onboarded);

  // Consent is asked once per CONSENT_VERSION; skip that step if already given.
  const consented = me?.consent?.version === CONSENT_VERSION;
  const first = consented ? 1 : 0;
  const [storedStep, setStep] = useSessionState<number>('mm_ob_step2', 0);
  const step = Math.max(first, storedStep);
  const [agreeAge, setAgreeAge] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [profileDraft, setProfileDraft] = useSessionState<ProfileDraft>('mm_ob_profile', () =>
    me?.profile ? draftFromProfile(me.profile) : defaultProfileDraft(),
  );
  const [schedDraft, setSchedDraft] = useSessionState<ScheduleDraft>('mm_ob_schedule', () => draftFromSchedule(me?.schedule ?? null));
  const [picks, setPicks] = useSessionState<string[]>('mm_ob_picks', []);
  const [extraFoods, setExtraFoods] = useSessionState<Food[]>('mm_ob_extra', []);
  const [profile, setProfile] = useState<Profile | null>(me?.profile ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const topRef = useRef<HTMLHeadingElement>(null);

  useTitle(`Set up · ${STEPS[step]}`);

  useEffect(() => {
    setError(null);
    topRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);

  if (wasOnboarded) return <Navigate to="/today" replace />;

  async function next() {
    setError(null);
    if (step === 0) {
      if (!agreeAge || !agreeTerms) return setError('Please confirm both boxes to continue.');
      setBusy(true);
      try {
        const m = await api.consent(CONSENT_VERSION);
        setMe(m);
        setStep(1);
      } catch (e) {
        toast.error(e);
      } finally {
        setBusy(false);
      }
    } else if (step === 1) {
      const err = validateProfile(profileDraft);
      if (err) return setError(err);
      setBusy(true);
      try {
        const p = await api.putProfile(toProfileInput(profileDraft, null));
        setProfile(p);
        if (me) setMe({ ...me, profile: p });
        setStep(2);
      } catch (e) {
        if (e instanceof ApiError && e.status === 400 && /age|18|adult|birth/i.test(`${e.code} ${e.detail ?? ''}`)) setError(MINOR_MESSAGE);
        else toast.error(e);
      } finally {
        setBusy(false);
      }
    } else if (step === 2) {
      const err = validateSchedule(schedDraft);
      if (err) return setError(err);
      setBusy(true);
      try {
        await api.putSchedule(toSchedule(schedDraft, me?.schedule));
        setStep(3);
      } catch (e) {
        toast.error(e);
      } finally {
        setBusy(false);
      }
    } else if (step === 3) {
      if (picks.length < MIN_PICKS) return setError(`Pick at least ${MIN_PICKS} foods so we have enough to plan with.`);
      setBusy(true);
      try {
        await api.keepFoods(picks);
        setStep(4);
      } catch (e) {
        toast.error(e);
      } finally {
        setBusy(false);
      }
    }
  }

  async function finish() {
    setBusy(true);
    try {
      const m = await refresh();
      if (m && !m.onboarded) {
        toast.show('Almost there. Something in your setup didn’t save; please check each step.', { kind: 'error' });
        return;
      }
      for (const k of DRAFT_KEYS) sessionStorage.removeItem(k);
      nav('/today', { replace: true });
    } finally {
      setBusy(false);
    }
  }

  const total = STEPS.length - first;
  const shown = step - first + 1;
  const progress = (shown / total) * 100;

  return (
    <div className="wizard">
      <header className="wizard-head">
        <div className="wizard-bar">
          {step > first ? (
            <button type="button" className="icon-btn" onClick={() => setStep(step - 1)} aria-label="Back">
              <Icon name="chevronLeft" />
            </button>
          ) : (
            <Logo />
          )}
          <span className="muted small" aria-hidden="true">
            {shown} of {total}
          </span>
        </div>
        <div
          className="progress"
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={shown}
          aria-valuetext={`Step ${shown} of ${total}: ${STEPS[step]}`}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
      </header>

      <main className="wizard-main" id="main">
        <h1 className="page-title" tabIndex={-1} ref={topRef}>
          {step === 0 && 'Before we start'}
          {step === 1 && 'What are you working toward?'}
          {step === 2 && 'What does your day look like?'}
          {step === 3 && 'Which foods do you usually keep?'}
          {step === 4 && 'Your daily targets'}
        </h1>
        <p className="page-sub">
          {step === 0 && 'Two quick things, then we’ll plan your day.'}
          {step === 1 && 'We use this to set your calories and protein. Takes 30 seconds.'}
          {step === 2 && 'Meals get timed around your day. Sensible defaults are filled in.'}
          {step === 3 && 'Tap what’s usually in your kitchen. We only plan with foods you keep.'}
          {step === 4 && (profile?.safety?.hideNumbers ? 'Your plan is ready to build.' : 'Your plan will hit these every day.')}
        </p>

        {step === 0 && <ConsentStep age={agreeAge} terms={agreeTerms} setAge={setAgreeAge} setTerms={setAgreeTerms} />}
        {step === 1 && <ProfileFields draft={profileDraft} onChange={setProfileDraft} />}
        {step === 2 && <ScheduleFields draft={schedDraft} onChange={setSchedDraft} />}
        {step === 3 && (
          <FoodPicker
            diet={profileDraft.diet}
            allergies={profileDraft.allergies}
            picks={picks}
            setPicks={setPicks}
            extraFoods={extraFoods}
            addExtra={(f) => setExtraFoods((x) => (x.some((y) => y.id === f.id) ? x : [...x, f]))}
          />
        )}
        {step === 4 && profile && <TargetsStep profile={profile} draft={profileDraft} onProfile={setProfile} />}
        {step === 4 && !profile && (
          <div className="card stack">
            <p>We lost your targets along the way.</p>
            <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>
              Go back to step 1
            </button>
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </main>

      <footer className="wizard-foot">
        {step === 3 && (
          <p className={`pick-count ${picks.length >= MIN_PICKS ? 'is-ok' : ''}`} aria-live="polite">
            <strong>{picks.length}</strong> picked
            {picks.length < MIN_PICKS ? ` · ${MIN_PICKS - picks.length} more to go` : ' · nice'}
          </p>
        )}
        {step < 4 ? (
          <button
            type="button"
            className="btn btn-primary btn-lg grow"
            onClick={next}
            disabled={busy || (step === 3 && picks.length < MIN_PICKS) || (step === 0 && (!agreeAge || !agreeTerms))}
          >
            {busy ? 'Saving…' : 'Continue'}
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-lg grow" onClick={finish} disabled={busy || !profile}>
            {busy ? 'Building…' : 'Build my day'}
          </button>
        )}
      </footer>
    </div>
  );
}

function FoodPicker({
  diet,
  allergies,
  picks,
  setPicks,
  extraFoods,
  addExtra,
}: {
  diet: ProfileDraft['diet'];
  allergies: ProfileDraft['allergies'];
  picks: string[];
  setPicks: (fn: (p: string[]) => string[]) => void;
  extraFoods: Food[];
  addExtra: (f: Food) => void;
}) {
  const toast = useToast();
  const [foods, setFoods] = useState<Food[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setFailed(false);
    api
      .starterFoods()
      .then((r) => setFoods(r.foods))
      .catch((e) => {
        setFailed(true);
        toast.error(e);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  // Starter foods that contain (or may contain) the user's allergens are left out of the grid.
  const visible = useMemo(() => (foods ?? []).filter((f) => fitsDiet(f, diet) && !allergenConflict(f, allergies)), [foods, diet, allergies]);
  const groups = useMemo(() => groupByCategory(visible), [visible]);
  const picked = new Set(picks);
  const toggle = (id: string) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const fromSearch = extraFoods.filter((f) => !visible.some((v) => v.id === f.id));

  function staples() {
    const chosen: string[] = [];
    for (const [, list] of groups) chosen.push(...list.slice(0, 2).map((f) => f.id));
    setPicks((p) => Array.from(new Set([...p, ...chosen.slice(0, 14)])));
  }

  if (failed)
    return (
      <div className="card stack empty-state">
        <p>We couldn’t load the food list.</p>
        <button type="button" className="btn btn-secondary" onClick={() => setReload((r) => r + 1)}>
          Try again
        </button>
      </div>
    );

  if (!foods)
    return (
      <div className="stack" aria-busy="true" aria-label="Loading foods">
        {[0, 1, 2].map((g) => (
          <div key={g} className="stack-sm">
            <Skel w="30%" h={14} />
            <div className="chips">
              {Array.from({ length: 6 }, (_, i) => (
                <Skel key={i} w={70 + ((i * 37) % 60)} h={44} r={22} />
              ))}
            </div>
          </div>
        ))}
      </div>
    );

  return (
    <div className="stack-lg">
      <FoodSearch
        placeholder="Don’t see something? Search"
        pickedIds={picked}
        filter={(f) => fitsDiet(f, diet)}
        onPick={(f) => {
          addExtra(f);
          setPicks((p) => (p.includes(f.id) ? p : [...p, f.id]));
        }}
      />
      {picks.length === 0 && (
        <button type="button" className="link-btn" onClick={staples}>
          <Icon name="sparkle" size={16} /> Not sure? Start with common staples, then adjust
        </button>
      )}
      {fromSearch.length > 0 && (
        <section className="stack-sm">
          <h2 className="group-title">From your search</h2>
          <div className="chips">
            {fromSearch.map((f) => (
              <FoodChip key={f.id} food={f} on={picked.has(f.id)} onToggle={() => toggle(f.id)} />
            ))}
          </div>
        </section>
      )}
      {groups.length === 0 && <p className="empty-inline">No starter foods match your diet. Use search to add what you eat.</p>}
      {groups.map(([cat, list]) => (
        <section key={cat} className="stack-sm">
          <h2 className="group-title">{CATEGORY_LABEL[cat]}</h2>
          <div className="chips">
            {list.map((f) => (
              <FoodChip key={f.id} food={f} on={picked.has(f.id)} onToggle={() => toggle(f.id)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function FoodChip({ food, on, onToggle }: { food: Food; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`chip chip-food ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={onToggle} title={food.serving}>
      {on && <Icon name="check" size={16} />}
      {food.name}
    </button>
  );
}

function TargetsStep({ profile, draft, onProfile }: { profile: Profile; draft: ProfileDraft; onProfile: (p: Profile) => void }) {
  const toast = useToast();
  const { me, setMe } = useMe();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(manual: Profile['targets'] | null) {
    setBusy(true);
    try {
      const p = await api.putProfile(toProfileInput(draft, manual));
      onProfile(p);
      if (me) setMe({ ...me, profile: p });
      setEditing(false);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg">
      <SafetyCallout profile={profile} />
      <TargetsOrHidden profile={profile} />
      {profile.safety?.hideNumbers ? null : editing ? (
        <div className="card">
          <ManualTargetsForm initial={profile.targets} busy={busy} onSave={(t) => save(t)} onCancel={() => setEditing(false)} />
        </div>
      ) : (
        <div className="row gap-sm wrap">
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>
            <Icon name="edit" size={18} /> Set my own numbers
          </button>
          {profile.targetsMode === 'manual' && (
            <button type="button" className="btn btn-ghost" onClick={() => save(null)} disabled={busy}>
              Use automatic targets
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ConsentStep({ age, terms, setAge, setTerms }: { age: boolean; terms: boolean; setAge: (v: boolean) => void; setTerms: (v: boolean) => void }) {
  return (
    <div className="stack">
      <label className="check-row">
        <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
        <span>I’m 18 or older.</span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>
          I agree to the{' '}
          <Link to="/terms" target="_blank" rel="noopener">
            Terms
          </Link>{' '}
          and{' '}
          <Link to="/privacy" target="_blank" rel="noopener">
            Privacy Policy
          </Link>
          , and I consent to MacroMind processing my health data (weight, food intake and health answers) to personalize my plans.
        </span>
      </label>
      <p className="hint">
        MacroMind is a general wellness tool, not medical advice. We never sell your data or use it for ads. You can export or delete everything, and
        withdraw consent, at any time in Settings.
      </p>
    </div>
  );
}
