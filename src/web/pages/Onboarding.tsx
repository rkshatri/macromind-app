import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { CONSENT_VERSION, type Food, type MealType, type Profile } from '../../shared/types';
import { api, ApiError } from '../api';
import { DishDescriber } from '../components/DishDescriber';
import { AddOwnSheet } from '../components/AddOwnFood';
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
import { Segmented } from '../components/Segmented';
import { Skel } from '../components/Skeleton';
import { ManualTargetsForm, SafetyCallout, TargetsOrHidden } from '../components/TargetsEditor';
import { useSessionState } from '../hooks/misc';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { allergenConflict, fitsDiet } from '../lib/format';

const STEPS = ['Before we start', 'Goal and body', 'Your day', 'Meals you like', 'Your targets'];

type PickCounts = { breakfast: number; lunch: number; dinner: number; snack: number };
const NEED = { breakfast: 3, lunch: 3, dinner: 3 };
const snackNeed = (mealsPerDay: number) => (mealsPerDay > 3 ? 2 : 0);
function missing(c: PickCounts, mealsPerDay: number): string | null {
  const parts: string[] = [];
  for (const k of ['breakfast', 'lunch', 'dinner'] as const) if (c[k] < NEED[k]) parts.push(`${NEED[k] - c[k]} ${k}`);
  if (c.snack < snackNeed(mealsPerDay)) parts.push(`${snackNeed(mealsPerDay) - c.snack} snack${snackNeed(mealsPerDay) - c.snack > 1 ? 's' : ''}`);
  return parts.length ? parts.join(', ') : null;
}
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
  const [counts, setCounts] = useState<PickCounts>({ breakfast: 0, lunch: 0, dinner: 0, snack: 0 });
  const stillNeed = missing(counts, profileDraft.mealsPerDay);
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
      if (stillNeed) return setError(`Pick a few more so we can plan a varied week: ${stillNeed}.`);
      setBusy(true);
      try {
        await api.keepFoods(picks);
        const p = await api.putProfile(toProfileInput(profileDraft, profile?.manualTargets ?? null));
        setProfile(p);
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
          {step === 3 && 'What do you like to eat?'}
          {step === 4 && 'Your daily targets'}
        </h1>
        <p className="page-sub">
          {step === 0 && 'Two quick things, then we’ll plan your day.'}
          {step === 1 && 'We use this to set your calories and protein. It takes 30 seconds.'}
          {step === 2 && 'Meals get timed around your day.'}
          {step === 3 && 'Tap meals you’d happily eat. Around four of each is perfect. We only plan with what you pick.'}
          {step === 4 && (profile?.safety?.hideNumbers ? 'Your plan is ready to build.' : 'Your plan will hit these every day.')}
        </p>

        {step === 0 && <ConsentStep age={agreeAge} terms={agreeTerms} setAge={setAgreeAge} setTerms={setAgreeTerms} />}
        {step === 1 && <ProfileFields draft={profileDraft} onChange={setProfileDraft} />}
        {step === 2 && <ScheduleFields draft={schedDraft} onChange={setSchedDraft} />}
        {step === 3 && (
          <MealPicker
            diet={profileDraft.diet}
            allergies={profileDraft.allergies}
            mealsPerDay={profileDraft.mealsPerDay}
            hideNumbers={!!profile?.safety?.hideNumbers}
            variety={profileDraft.variety}
            setVariety={(variety) => setProfileDraft({ ...profileDraft, variety })}
            onCounts={setCounts}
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
          <p className={`pick-count ${!stillNeed ? 'is-ok' : ''}`} aria-live="polite">
            <strong>{picks.length}</strong> picked
            {stillNeed ? (
              <>
                <br />
                still need {stillNeed}
              </>
            ) : (
              ' · nice'
            )}
          </p>
        )}
        {step < 4 ? (
          <button
            type="button"
            className="btn btn-primary btn-lg grow"
            onClick={next}
            disabled={busy || (step === 3 && !!stillNeed) || (step === 0 && (!agreeAge || !agreeTerms))}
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

const SECTIONS = [
  { key: 'breakfast', title: 'Breakfast', types: ['breakfast'] },
  { key: 'main', title: 'Lunch & dinner', types: ['lunch', 'dinner'] },
  { key: 'snack', title: 'Snacks', types: ['snack'] },
] as const;

function MealPicker({
  diet,
  allergies,
  mealsPerDay,
  hideNumbers,
  variety,
  setVariety,
  onCounts,
  picks,
  setPicks,
  extraFoods,
  addExtra,
}: {
  diet: ProfileDraft['diet'];
  allergies: ProfileDraft['allergies'];
  mealsPerDay: number;
  hideNumbers: boolean;
  variety: ProfileDraft['variety'];
  setVariety: (v: ProfileDraft['variety']) => void;
  onCounts: (c: PickCounts) => void;
  picks: string[];
  setPicks: (fn: (p: string[]) => string[]) => void;
  extraFoods: Food[];
  addExtra: (f: Food) => void;
}) {
  const toast = useToast();
  const [foods, setFoods] = useState<Food[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [describe, setDescribe] = useState<MealType[] | null>(null);
  const [adding, setAdding] = useState<MealType[] | null>(null);
  const addOwn = (f: Food) => {
    addExtra(f);
    setPicks((p) => (p.includes(f.id) ? p : [...p, f.id]));
  };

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

  // Starters that don't fit the diet or contain (or may contain) the user's allergens are left out.
  const all = useMemo(() => {
    const byId = new Map<string, Food>();
    for (const f of [...extraFoods, ...(foods ?? [])]) byId.set(f.id, f);
    return [...byId.values()];
  }, [foods, extraFoods]);
  const visible = useMemo(
    () => all.filter((f) => extraFoods.some((x) => x.id === f.id) || (fitsDiet(f, diet) && !allergenConflict(f, allergies))),
    [all, extraFoods, diet, allergies],
  );
  const picked = new Set(picks);
  const toggle = (id: string) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const isMealFood = (f: Food) => f.role === 'meal' || (f.role === 'main' && f.category === 'meal');

  useEffect(() => {
    const c: PickCounts = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 };
    for (const f of all) {
      if (!picked.has(f.id)) continue;
      if (isMealFood(f)) for (const t of f.mealTypes) if (t !== 'snack') c[t]++;
      if (f.role === 'snack') c.snack++;
    }
    onCounts(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, picks]);

  if (failed)
    return (
      <div className="card stack empty-state">
        <p>We couldn’t load the meals.</p>
        <button type="button" className="btn btn-secondary" onClick={() => setReload((r) => r + 1)}>
          Try again
        </button>
      </div>
    );

  if (!foods)
    return (
      <div className="meal-picks" aria-busy="true" aria-label="Loading meals">
        {Array.from({ length: 6 }, (_, i) => (
          <Skel key={i} h={84} r={14} />
        ))}
      </div>
    );

  return (
    <div className="stack-lg">
      {SECTIONS.map((sec) => {
        const list = visible.filter((f) =>
          sec.key === 'snack' ? f.role === 'snack' : isMealFood(f) && f.mealTypes.some((t) => (sec.types as readonly string[]).includes(t)) && (sec.key === 'main' ? !(f.mealTypes.length === 1 && f.mealTypes[0] === 'breakfast') : true),
        );
        if (sec.key === 'snack' && mealsPerDay <= 3 && !list.some((f) => picked.has(f.id))) {
          // Three meals a day: snacks are optional, keep them tucked away.
          return (
            <details key={sec.key} className="meal-section">
              <summary className="section-label">Snacks (optional)</summary>
              <SnackChips list={list} picked={picked} toggle={toggle} onAdd={() => setAdding(['snack'])} />
            </details>
          );
        }
        const n = list.filter((f) => picked.has(f.id)).length;
        return (
          <section key={sec.key} className="stack-sm meal-section" aria-labelledby={`sec-${sec.key}`}>
            <h2 id={`sec-${sec.key}`} className="group-title section-label">
              {sec.title} <span className="muted">· {n} picked</span>
            </h2>
            {sec.key === 'snack' ? (
              <SnackChips list={list} picked={picked} toggle={toggle} onAdd={() => setAdding(['snack'])} />
            ) : (
              <div className="meal-picks">
                {list.map((f) => (
                  <MealPickCard key={f.id} food={f} on={picked.has(f.id)} onToggle={() => toggle(f.id)} hideNumbers={hideNumbers} showTypes={sec.key === 'main'} />
                ))}
                <button type="button" className="meal-pick meal-pick-add" onClick={() => setAdding(sec.key === 'breakfast' ? ['breakfast'] : ['lunch', 'dinner'])}>
                  <Icon name="plus" size={20} />
                  <span className="meal-pick-name">Add your own</span>
                  <span className="meal-pick-meta">A brand you buy or a dish you make</span>
                </button>
              </div>
            )}
            {sec.key !== 'snack' && list.length === 0 && <p className="empty-inline">Nothing here fits your diet yet. Add your own.</p>}
          </section>
        );
      })}

      <section className="card stack-sm">
        <Segmented
          label="Eating the same thing two days running?"
          value={variety}
          options={[
            { value: 'varied', label: 'Mix it up' },
            { value: 'same', label: 'Repeats are fine' },
          ]}
          onChange={setVariety}
        />
        <p className="hint">
          {variety === 'varied'
            ? 'We won’t plan a meal you had yesterday, and never the same meal twice in a day.'
            : 'Great for meal prep: your favourites come back often (never twice in one day).'}
        </p>
      </section>

      <AddOwnSheet
        open={!!adding}
        defaultTypes={adding ?? ['lunch', 'dinner']}
        hideNumbers={hideNumbers}
        onClose={() => setAdding(null)}
        onAdded={addOwn}
        onDescribe={() => setDescribe(adding?.includes('snack') ? ['lunch', 'dinner'] : adding)}
      />

      <DishDescriber
        open={!!describe}
        defaultTypes={describe ?? undefined}
        hideNumbers={hideNumbers}
        onClose={() => setDescribe(null)}
        onCreated={(f) => {
          addExtra(f);
          setPicks((p) => (p.includes(f.id) ? p : [...p, f.id]));
          setDescribe(null);
        }}
        onUseExisting={(f) => {
          addExtra(f);
          setPicks((p) => (p.includes(f.id) ? p : [...p, f.id]));
        }}
      />
    </div>
  );
}

function MealPickCard({ food, on, onToggle, hideNumbers, showTypes }: { food: Food; on: boolean; onToggle: () => void; hideNumbers: boolean; showTypes: boolean }) {
  const meta = [
    hideNumbers ? null : `${Math.round(food.kcal)} kcal · ${Math.round(food.protein)} g protein`,
    food.prep ? `${food.prep} min` : 'no cooking',
  ].filter(Boolean);
  const only = showTypes && food.mealTypes.filter((t) => t !== 'breakfast' && t !== 'snack').length === 1 ? food.mealTypes.find((t) => t === 'lunch' || t === 'dinner') : null;
  return (
    <button type="button" className={`meal-pick ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={onToggle}>
      <span className="meal-pick-check" aria-hidden="true">{on && <Icon name="check" size={16} />}</span>
      <span className="meal-pick-name">{food.name}</span>
      <span className="meal-pick-meta">
        {meta.join(' · ')}
        {only ? ` · ${only} only` : ''}
      </span>
    </button>
  );
}

function SnackChips({ list, picked, toggle, onAdd }: { list: Food[]; picked: Set<string>; toggle: (id: string) => void; onAdd: () => void }) {
  return (
    <div className="chips">
      {list.map((f) => (
        <button key={f.id} type="button" className={`chip chip-food ${picked.has(f.id) ? 'is-on' : ''}`} aria-pressed={picked.has(f.id)} onClick={() => toggle(f.id)} title={f.serving}>
          {picked.has(f.id) && <Icon name="check" size={16} />}
          {f.name}
        </button>
      ))}
      <button type="button" className="chip chip-add" onClick={onAdd}>
        <Icon name="plus" size={16} /> Add your own
      </button>
    </div>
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
