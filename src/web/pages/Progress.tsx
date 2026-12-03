import { useCallback, useEffect, useState } from 'react';
import type { Progress } from '../../shared/types';
import { api } from '../api';
import { CaloriesChart, WeightChart } from '../components/Charts';
import { PageHeader } from '../components/PageHeader';
import { CardSkeleton, Skel } from '../components/Skeleton';
import { useHideNumbers, useMe, useUnits } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { fmt0, kgToLb, lbToKg, localDate, weightRateLabel } from '../lib/format';

const DAYS = 30;

export default function ProgressPage() {
  useTitle('Progress');
  const toast = useToast();
  const units = useUnits();
  const hide = useHideNumbers();
  const { me, setMe } = useMe();
  const [data, setData] = useState<Progress | null>(null);
  const [failed, setFailed] = useState(false);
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
        }}
      />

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
