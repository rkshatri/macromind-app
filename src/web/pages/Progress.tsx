import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { GoalProjection, Me, Progress } from '../../shared/types';
import { api } from '../api';
import { CaloriesChart, WeightChart } from '../components/Charts';
import { PageHeader } from '../components/PageHeader';
import { CardSkeleton, Skel } from '../components/Skeleton';
import { useHideNumbers, useMe, useUnits } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { draftFromProfile, goalWeightProblem, toProfileInput } from '../components/ProfileForm';
import { fmt0, fmtDate, fmtWeight, kgToLb, lbToKg, localDate, weeksText, weightRateLabel } from '../lib/format';

const DAYS = 30;

export default function ProgressPage() {
  useTitle('Progress');
  const toast = useToast();
  const units = useUnits();
  const hide = useHideNumbers();
  const { me, setMe } = useMe();
  const [data, setData] = useState<Progress | null>(null);
  const [failed, setFailed] = useState(false);
  const [goalVersion, setGoalVersion] = useState(0);
  const today = localDate();

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setData(await api.progress(DAYS, localDate()));
    } catch (e) {
      setFailed(true);
      toast.error(e);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const todayEntry = data?.days.find((d) => d.date === today);
  const lastWeight = [...(data?.days ?? [])].reverse().find((d) => d.weightKg != null)?.weightKg ?? me?.profile?.weightKg ?? null;

  return (
    <div className="page page-fridge">
      <PageHeader title="Progress" sub={<span className="hand-sub">stuck to the fridge · last 30 days</span>} />
      <div className="fridge-door">
      <span className="fridge-handle" aria-hidden="true" />

      <WeightEntry
        units={units}
        loggedToday={todayEntry?.weightKg ?? null}
        last={lastWeight}
        onSaved={(kg) => {
          if (me?.profile) setMe({ ...me, profile: { ...me.profile, weightKg: kg } });
          void load();
          setGoalVersion((v) => v + 1);
        }}
      />

      {!hide && me?.profile && <GoalCard me={me} version={goalVersion} />}

      {failed && !data && (
        <div className="card stack empty-state">
          <p>Couldn’t load your progress.</p>
          <button type="button" className="btn btn-secondary" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {!data && !failed && (
        <div className="stack" aria-busy="true" aria-label="Loading progress">
          <div className="stat-grid">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="card stat">
                <Skel w="60%" h={12} />
                <Skel w="40%" h={26} />
              </div>
            ))}
          </div>
          <CardSkeleton lines={5} />
        </div>
      )}

      {data && (
        <>
          <div className="stat-grid">
            {!hide && (
            <div className="card stat stat-wide">
              <span className="stat-label">Daily burn (TDEE)</span>
              <span className="stat-value">
                {fmt0(data.adaptiveTdee ?? data.formulaTdee)}
                <span className="unit"> kcal</span>
              </span>
              <span className={`stat-tag ${data.adaptiveTdee ? 'is-learned' : ''}`}>{data.adaptiveTdee ? 'Learned from your data' : 'Formula estimate'}</span>
              <p className="stat-note muted small">{data.tdeeNote}</p>
            </div>
            )}
            <div className="card stat">
              <span className="stat-label">Weight trend</span>
              <span className="stat-value">{data.trendKgPerWeek != null ? weightRateLabel(data.trendKgPerWeek, units) : '–'}</span>
              {data.trendKgPerWeek == null && <span className="muted small">Needs about 2 weeks of weigh-ins</span>}
            </div>
            <div className="card stat">
              <span className="stat-label">Logging streak</span>
              <span className="stat-value">
                {data.streak}
                <span className="unit"> {data.streak === 1 ? 'day' : 'days'}</span>
              </span>
            </div>
            <div className="card stat">
              <span className="stat-label">Plan adherence</span>
              <span className="stat-value">{data.adherence != null ? `${Math.round(data.adherence * 100)}%` : '–'}</span>
              <span className="muted small">of planned meals eaten</span>
            </div>
          </div>

          {!hide && (
            <section className="card">
              <CaloriesChart days={data.days} target={data.targets.kcal} />
            </section>
          )}
          <section className="card">
            <WeightChart days={data.days} units={units} />
          </section>
        </>
      )}
      </div>
    </div>
  );
}

function WeightEntry({
  units,
  loggedToday,
  last,
  onSaved,
}: {
  units: 'metric' | 'imperial';
  loggedToday: number | null;
  last: number | null;
  onSaved: (kg: number) => void;
}) {
  const toast = useToast();
  const unit = units === 'imperial' ? 'lb' : 'kg';
  const show = (kg: number | null) => (kg == null ? '' : (units === 'imperial' ? kgToLb(kg) : kg).toFixed(1));
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const n = parseFloat(value);
  const kg = units === 'imperial' ? lbToKg(n) : n;
  const valid = Number.isFinite(kg) && kg >= 25 && kg <= 400;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      const rounded = Math.round(kg * 100) / 100;
      await api.putWeight(localDate(), rounded);
      toast.success('Weight saved');
      setValue('');
      onSaved(rounded);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card weigh" onSubmit={save}>
      <label className="weigh-label" htmlFor="weight">
        {loggedToday != null ? (
          <>
            Today: <strong>{show(loggedToday)} {unit}</strong>. Update?
          </>
        ) : (
          'Log today’s weight'
        )}
        <span className="muted small block">Morning, after the bathroom, before eating is most consistent.</span>
      </label>
      <div className="weigh-row">
        <span className="input-suffix weigh-input">
          <input
            id="weight"
            className="input input-xl"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0}
            placeholder={show(last) || (units === 'imperial' ? '170.0' : '75.0')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <span className="suffix">{unit}</span>
        </span>
        <button type="submit" className="btn btn-primary btn-lg" disabled={!valid || busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

/** "Your goal": where you are, how much is left, and roughly when you'll get there. */
function GoalCard({ me, version }: { me: Me; version: number }) {
  const profile = me.profile!;
  const units = profile.units;
  const [goal, setGoal] = useState<GoalProjection | null | undefined>(undefined);
  const today = localDate();
  useEffect(() => {
    if (!profile.goalWeightKg) return setGoal(null);
    api.goal(today).then((r) => setGoal(r.goal)).catch(() => setGoal(null));
  }, [today, version, profile.goalWeightKg, profile.goal, profile.rate]);

  if ((profile.effectiveGoal ?? profile.goal) === 'maintain' && !profile.goalWeightKg) return null;
  if (!profile.goalWeightKg) return <SetGoalWeight me={me} />;
  if (goal === undefined) return <CardSkeleton lines={3} />;
  if (!goal) return null;

  const kg = (n: number) => fmtWeight(n, units);
  const pace = goal.paceKgPerWeek != null ? kg(goal.paceKgPerWeek) : '';
  return (
    <section className="card goal-card stack-sm" aria-labelledby="goal-title">
      <div className="row between">
        <h2 id="goal-title" className="h3">
          Your goal
        </h2>
        <Link to="/settings" className="small">
          Change
        </Link>
      </div>
      <p className="goal-weights">
        {kg(goal.currentKg)} <span aria-hidden="true">→</span>
        <span className="sr-only">to</span> <strong>{kg(goal.goalKg)}</strong>
      </p>
      <div className="goal-bar" role="progressbar" aria-label="Progress toward your goal weight" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(goal.progress * 100)}>
        <span style={{ width: `${Math.max(3, goal.progress * 100)}%` }} />
      </div>

      {goal.status === 'reached' && (
        <p>
          <strong>You’ve reached your goal weight.</strong> Want to hold it here? Switch your goal to Maintain in <Link to="/settings">Settings</Link>.
        </p>
      )}
      {goal.status === 'paused' && <p className="muted">Your plan is holding your weight steady right now, so there’s no finish date yet.</p>}
      {goal.status === 'mismatch' && (
        <p className="muted">
          Your goal weight is {goal.direction === 'lose' ? 'below' : 'above'} where you are, but your plan is set to {goal.direction === 'lose' ? 'build muscle' : 'lose fat'}. Update it in{' '}
          <Link to="/settings">Settings</Link>.
        </p>
      )}
      {goal.status === 'on_way' && goal.date && goal.weeks != null && (
        <>
          <p className="goal-eta">
            <strong>{kg(goal.toGoKg)}</strong> to go · about <strong>{weeksText(goal.weeks)}</strong> · around <strong>{fmtDate(goal.date)}</strong>
          </p>
          <p className="muted small">
            {goal.basis === 'trend'
              ? `Based on your weigh-ins over the last few weeks: ${goal.direction === 'lose' ? 'losing' : 'gaining'} about ${pace} a week.`
              : goal.stalled
                ? `Your weigh-ins haven’t moved toward your goal lately, so this uses the pace you picked (about ${pace} a week). Weight jumps around day to day, so give it a couple of weeks.`
                : `Based on the pace you picked (about ${pace} a week). After about two weeks of weigh-ins, this switches to your real trend.`}
          </p>
        </>
      )}
    </section>
  );
}

function SetGoalWeight({ me }: { me: Me }) {
  const { setMe } = useMe();
  const toast = useToast();
  const profile = me.profile!;
  const imperial = profile.units === 'imperial';
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const n = parseFloat(text);
  const kg = Number.isFinite(n) ? (imperial ? lbToKg(n) : n) : null;
  const draft = { ...draftFromProfile(profile), goalWeightKg: kg };
  const problem = kg != null ? goalWeightProblem(draft) : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (kg == null || problem) return;
    setBusy(true);
    try {
      const manual = profile.targetsMode === 'manual' ? profile.targets : null;
      const p = await api.putProfile(toProfileInput(draft, manual));
      setMe({ ...me, profile: p });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack-sm" onSubmit={save} aria-labelledby="set-goal-title">
      <h2 id="set-goal-title" className="h3">
        Your goal
      </h2>
      <p className="muted small">Add a goal weight to see roughly when you’ll get there.</p>
      <div className="row gap-sm">
        <span className="input-suffix grow">
          <input
            className="input"
            type="number"
            inputMode="decimal"
            aria-label="Goal weight"
            placeholder={imperial ? 'e.g. 165' : 'e.g. 75'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="suffix">{imperial ? 'lb' : 'kg'}</span>
        </span>
        <button type="submit" className="btn btn-primary" disabled={busy || kg == null || !!problem}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {problem && <p className="hint form-error">{problem}</p>}
    </form>
  );
}
