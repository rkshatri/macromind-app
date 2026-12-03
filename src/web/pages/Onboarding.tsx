import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { Food, Profile } from '../../shared/types';
import { api } from '../api';
import { FoodSearch } from '../components/FoodSearch';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import {
  defaultProfileDraft,
  draftFromProfile,
  ProfileFields,
  toProfileInput,
  validateProfile,
  type ProfileDraft,
} from '../components/ProfileForm';
import { draftFromSchedule, ScheduleFields, toSchedule, validateSchedule, type ScheduleDraft } from '../components/ScheduleForm';
import { Skel } from '../components/Skeleton';
import { ManualTargetsForm, TargetsExplainer, TargetTiles } from '../components/TargetsEditor';
import { useSessionState } from '../hooks/misc';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { CATEGORY_LABEL, fitsDiet, groupByCategory } from '../lib/format';

const STEPS = ['Goal and body', 'Your day', 'Foods you keep', 'Your targets'];
const MIN_PICKS = 8;
const DRAFT_KEYS = ['mm_ob_step', 'mm_ob_profile', 'mm_ob_schedule', 'mm_ob_picks', 'mm_ob_extra'];

export default function Onboarding() {
  const { me, refresh, setMe } = useMe();
  const toast = useToast();
  const nav = useNavigate();
  // Already-onboarded users who land here go home (checked once, so finishing the wizard doesn't bounce).
  const [wasOnboarded] = useState(() => !!me?.onboarded);

  const [step, setStep] = useSessionState<number>('mm_ob_step', 0);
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
      const err = validateProfile(profileDraft);
      if (err) return setError(err);
      setBusy(true);
      try {
        const p = await api.putProfile(toProfileInput(profileDraft, null));
        setProfile(p);
        if (me) setMe({ ...me, profile: p });
        setStep(1);
      } catch (e) {
        toast.error(e);
      } finally {
        setBusy(false);
      }
    } else if (step === 1) {
      const err = validateSchedule(schedDraft);
      if (err) return setError(err);
      setBusy(true);
      try {
        await api.putSchedule(toSchedule(schedDraft, me?.schedule));
        setStep(2);
      } catch (e) {
        toast.error(e);
      } finally {
        setBusy(false);
      }
    } else if (step === 2) {
      if (picks.length < MIN_PICKS) return setError(`Pick at least ${MIN_PICKS} foods so we have enough to plan with.`);
      setBusy(true);
      try {
        await api.keepFoods(picks);
        setStep(3);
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

  const progress = ((step + 1) / STEPS.length) * 100;

  return (
    <div className="wizard">
      <header className="wizard-head">
        <div className="wizard-bar">
          {step > 0 ? (
            <button type="button" className="icon-btn" onClick={() => setStep(step - 1)} aria-label="Back">
              <Icon name="chevronLeft" />
            </button>
          ) : (
            <Logo />
          )}
          <span className="muted small" aria-hidden="true">
            {step + 1} of {STEPS.length}
          </span>
        </div>
        <div
          className="progress"
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={step + 1}
          aria-valuetext={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
      </header>

      <main className="wizard-main" id="main">
        <h1 className="page-title" tabIndex={-1} ref={topRef}>
          {step === 0 && 'What are you working toward?'}
          {step === 1 && 'What does your day look like?'}
          {step === 2 && 'Which foods do you usually keep?'}
          {step === 3 && 'Your daily targets'}
        </h1>
        <p className="page-sub">
          {step === 0 && 'We use this to set your calories and protein. Takes 30 seconds.'}
          {step === 1 && 'Meals get timed around your day. Sensible defaults are filled in.'}
          {step === 2 && 'Tap what’s usually in your kitchen. We only plan with foods you keep.'}
          {step === 3 && 'Your plan will hit these every day.'}
        </p>

        {step === 0 && <ProfileFields draft={profileDraft} onChange={setProfileDraft} />}
        {step === 1 && <ScheduleFields draft={schedDraft} onChange={setSchedDraft} />}
        {step === 2 && (
          <FoodPicker
            diet={profileDraft.diet}
            picks={picks}
            setPicks={setPicks}
            extraFoods={extraFoods}
            addExtra={(f) => setExtraFoods((x) => (x.some((y) => y.id === f.id) ? x : [...x, f]))}
          />
        )}
        {step === 3 && profile && <TargetsStep profile={profile} draft={profileDraft} onProfile={setProfile} />}
        {step === 3 && !profile && (
          <div className="card stack">
            <p>We lost your targets along the way.</p>
            <button type="button" className="btn btn-secondary" onClick={() => setStep(0)}>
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
        {step === 2 && (
          <p className={`pick-count ${picks.length >= MIN_PICKS ? 'is-ok' : ''}`} aria-live="polite">
            <strong>{picks.length}</strong> picked
            {picks.length < MIN_PICKS ? ` · ${MIN_PICKS - picks.length} more to go` : ' · nice'}
          </p>
        )}
        {step < 3 ? (
          <button type="button" className="btn btn-primary btn-lg grow" onClick={next} disabled={busy || (step === 2 && picks.length < MIN_PICKS)}>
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
  picks,
  setPicks,
  extraFoods,
  addExtra,
}: {
  diet: ProfileDraft['diet'];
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

  const visible = useMemo(() => (foods ?? []).filter((f) => fitsDiet(f, diet)), [foods, diet]);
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
      <TargetTiles t={profile.targets} />
      <TargetsExplainer profile={profile} />
      {editing ? (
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
