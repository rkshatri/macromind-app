import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { DayPlan, GoalProjection, LogEntry, Macros, MealItem, MealOption, MealStatus, PlannedMeal } from '../../shared/types';
import { api, type LogItem } from '../api';
import { HandGuide, PortionPicks } from '../components/PortionPicks';
import { Icon } from '../components/Icon';
import { LogCard, MealCard, type MealActions } from '../components/MealCard';
import { MacroLine, MacroSummary } from '../components/MacroSummary';
import { Menu } from '../components/Menu';
import { PageHeader } from '../components/PageHeader';
import { PushAsk, noteEngagement } from '../components/PushAsk';
import { QuickLog } from '../components/QuickLog';
import { Sheet } from '../components/Sheet';
import { MoreMealsCard, ShortfallCard } from '../components/Shortfall';
import { CardSkeleton, Skel } from '../components/Skeleton';
import { Stepper } from '../components/Stepper';
import { prefersReducedMotion, useNow } from '../hooks/misc';
import { useHideNumbers, useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import {
  addDays,
  addMacros,
  fmt0,
  formatTime,
  hmToMinutes,
  isValidDate,
  localDate,
  longDate,
  nowHM,
  portionServing,
  relativeDayLabel,
  scaleMacros,
  fmtDate,
  fmtWeight,
} from '../lib/format';

/** A planned meal counts as "past" this long after its time. */
const PAST_GRACE_MIN = 60;

const sub = (a: Macros, b: Macros): Macros => addMacros(a, scaleMacros(b, -1));

/** Local, approximate state change so taps feel instant; the server's DayPlan replaces it moments later. */
function withStatus(plan: DayPlan, id: string, status: MealStatus): DayPlan {
  let { eaten, projected } = plan;
  const meals = plan.meals.map((m) => {
    if (m.id !== id || m.status === status) return m;
    const t = m.totals;
    if (m.status === 'eaten') eaten = sub(eaten, t);
    if (m.status !== 'skipped') projected = sub(projected, t);
    if (status === 'eaten') eaten = addMacros(eaten, t);
    if (status !== 'skipped') projected = addMacros(projected, t);
    return { ...m, status };
  });
  return { ...plan, meals, eaten, projected };
}

function withItems(plan: DayPlan, id: string, opt: MealOption): DayPlan {
  let { projected } = plan;
  const meals = plan.meals.map((m) => {
    if (m.id !== id) return m;
    projected = addMacros(sub(projected, m.totals), opt.totals);
    return { ...m, items: opt.items, totals: opt.totals, why: opt.why };
  });
  return { ...plan, meals, projected };
}

/** A small hello, like a note on the counter. */
function greeting(d: Date) {
  const h = d.getHours();
  if (h < 5) return 'Late-night kitchen.';
  if (h < 11) return 'Morning! Here’s what’s cooking.';
  if (h < 14) return 'Lunch time.';
  if (h < 17) return 'Snack time.';
  if (h < 21) return 'Dinner time.';
  return 'Kitchen’s closing up.';
}

/** "6.2 lb to go · around Mar 14" under the plate. */
function GoalLine({ goal, units }: { goal: GoalProjection; units: 'metric' | 'imperial' }) {
  if (goal.status === 'reached')
    return (
      <p className="goal-line">
        <Link to="/progress">You’ve reached your goal weight</Link>
      </p>
    );
  if (goal.status !== 'on_way' || !goal.date) return null;
  return (
    <p className="goal-line">
      <Link to="/progress">
        <strong>{fmtWeight(goal.toGoKg, units)}</strong> to go · around <strong>{fmtDate(goal.date)}</strong>
      </Link>
    </p>
  );
}

function noticeKey(plan: DayPlan) {
  return `mm_notice_${plan.date}_${plan.notice ?? ''}`.slice(0, 200);
}

type TimelineEntry = { kind: 'meal'; time: string; meal: PlannedMeal } | { kind: 'log'; time: string; log: LogEntry };

export default function Today() {
  const toast = useToast();
  const { me } = useMe();
  const now = useNow();
  const today = localDate(now);
  const [goal, setGoal] = useState<GoalProjection | null>(null);
  useEffect(() => {
    if (!me?.profile?.goalWeightKg) return setGoal(null);
    api.goal(today).then((r) => setGoal(r.goal)).catch(() => setGoal(null));
  }, [today, me?.profile?.goalWeightKg, me?.profile?.weightKg]);
  const nowStr = nowHM(now);
  const [params, setParams] = useSearchParams();
  const qd = params.get('date');
  const date = isValidDate(qd) ? qd : today;
  const isToday = date === today;

  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [caughtUp, setCaughtUp] = useState(false);
  const [engaged, setEngaged] = useState(0);
  const hide = useHideNumbers();
  const [adjust, setAdjust] = useState<{ meal: PlannedMeal; portions: Record<string, number>; estimated: Record<string, boolean> } | null>(null);
  const [swap, setSwap] = useState<{ meal: PlannedMeal; options: MealOption[] | null; failed?: boolean } | null>(null);
  const dateRef = useRef(date);
  dateRef.current = date;
  const planRef = useRef(plan);
  planRef.current = plan;

  useTitle(relativeDayLabel(date, today));

  const load = useCallback(async (d: string) => {
    setLoadError(null);
    try {
      const p = await api.plan(d, nowHM(), localDate());
      if (dateRef.current === d) setPlan(p);
    } catch (e) {
      if (dateRef.current === d) setLoadError(e);
    }
  }, []);

  useEffect(() => {
    setPlan(null);
    void load(date);
  }, [date, load]);

  const goto = (d: string) => {
    if (d === today) params.delete('date');
    else params.set('date', d);
    setParams(params, { replace: true });
  };

  const setBusyFor = (id: string, on: boolean) =>
    setBusy((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  /** Run an action that returns a fresh DayPlan, with optional optimistic update + rollback. */
  async function act(key: string, call: () => Promise<DayPlan>, optimistic?: (p: DayPlan) => DayPlan): Promise<boolean> {
    const before = planRef.current;
    if (optimistic && before) setPlan(optimistic(before));
    setBusyFor(key, true);
    try {
      const p = await call();
      if (p.date === dateRef.current || !p.date) setPlan(p);
      return true;
    } catch (e) {
      if (optimistic && before) setPlan(before);
      toast.error(e);
      return false;
    } finally {
      setBusyFor(key, false);
    }
  }

  /** Time to stamp an eaten meal: its planned time, or now if eaten early today. */
  const eatTime = (m: PlannedMeal) => (isToday && hmToMinutes(nowStr) < hmToMinutes(m.time) ? nowStr : m.time);

  const actions: MealActions = {
    eat: async (m) => {
      const ok = await act(m.id, () => api.eat(m.id, { time: eatTime(m), now: isToday ? nowStr : undefined }), (p) => withStatus(p, m.id, 'eaten'));
      if (ok) {
        noteEngagement('eat');
        setEngaged((n) => n + 1);
        toast.success(`${m.label} logged`, { label: 'Undo', onClick: () => actions.undo(m) });
      }
    },
    adjust: (m) => setAdjust({ meal: m, portions: Object.fromEntries(m.items.map((i) => [i.foodId, i.portion])), estimated: {} }),
    swap: (m) => {
      setSwap({ meal: m, options: null });
      api
        .alternatives(m.id)
        .then((r) => setSwap((s) => (s && s.meal.id === m.id ? { ...s, options: r.options } : s)))
        .catch((e) => {
          toast.error(e);
          setSwap((s) => (s && s.meal.id === m.id ? { ...s, options: [], failed: true } : s));
        });
    },
    skip: async (m) => {
      const ok = await act(m.id, () => api.skip(m.id, nowHM()), (p) => withStatus(p, m.id, 'skipped'));
      if (ok) toast.show(`Skipped ${m.label.toLowerCase()}. The rest of today is rebalanced.`, { action: { label: 'Undo', onClick: () => actions.undo(m) } });
    },
    undo: (m) => void act(m.id, () => api.undo(m.id, isToday ? nowStr : undefined), (p) => withStatus(p, m.id, 'planned')),
    pin: async (m: PlannedMeal, on: boolean) => {
      const ok = await act(
        m.id,
        () => (on ? api.pin(m.id, nowHM()) : api.unpin(m.id, nowHM())),
        (p) => ({ ...p, meals: p.meals.map((x) => (x.id === m.id ? { ...x, pinned: on } : x)) }),
      );
      if (ok)
        toast.show(
          on
            ? `${m.label} will repeat every day. Portions still adapt to your targets.`
            : `${m.label} will vary again from tomorrow.`,
        );
    },
    dislike: async (m: PlannedMeal, it: MealItem, never: boolean) => {
      const ok = await act(m.id, () => api.dislike(m.id, it.foodId, never, nowHM()));
      if (ok) toast.show(never ? `${it.name} won’t be suggested again. You can undo this in your pantry.` : `Swapped out ${it.name} for today.`);
    },
  };

  async function confirmAdjust() {
    if (!adjust) return;
    const { meal, portions } = adjust;
    const estimated = Object.values(adjust.estimated).some(Boolean);
    setAdjust(null);
    const ok = await act(meal.id, () => api.eat(meal.id, { portions, time: eatTime(meal), now: isToday ? nowStr : undefined, ...(estimated ? { estimated: true } : {}) }), (p) => withStatus(p, meal.id, 'eaten'));
    if (ok) {
      noteEngagement('eat');
      setEngaged((n) => n + 1);
      toast.success(`${meal.label} logged`, { label: 'Undo', onClick: () => actions.undo(meal) });
    }
  }

  async function pickOption(opt: MealOption) {
    if (!swap) return;
    const m = swap.meal;
    setSwap(null);
    const ok = await act(
      m.id,
      () => api.swap(m.id, opt.items.map((i) => ({ foodId: i.foodId, portion: i.portion })), nowHM()),
      (p) => withItems(p, m.id, opt),
    );
    if (ok) toast.show(`${m.label} swapped`);
  }

  /** Planned meals whose time has passed without a tap (what POST /plan/confirm will mark eaten). */
  const isPending = (m: PlannedMeal) => m.status === 'planned' && (date < today || (isToday && hmToMinutes(m.time) <= hmToMinutes(nowStr)));

  async function confirmAll() {
    const ok = await act(
      'confirm',
      () => api.confirmPlan(date, nowHM(), localDate()),
      (p) => p.meals.filter(isPending).reduce((acc, m) => withStatus(acc, m.id, 'eaten'), { ...p, pendingConfirm: 0 }),
    );
    if (ok) {
      noteEngagement('confirm');
      setEngaged((n) => n + 1);
      setCaughtUp(true);
      window.setTimeout(() => setCaughtUp(false), 5000);
    }
  }

  function reviewPending() {
    const m = plan?.meals.find(isPending);
    if (!m) return;
    const el = document.getElementById(`meal-${m.id}`);
    el?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('.btn-eat')?.focus({ preventScroll: true });
  }

  async function regenerate() {
    const ok = await act('regen', () => api.regenerate(date, nowHM()));
    if (ok) toast.success('Fresh plan ready');
  }

  async function quickLog(items: LogItem[], time: string) {
    const ok = await act('log', () => api.log({ date, time, items, now: nowHM() }));
    if (ok) toast.success(items.length === 1 ? 'Logged' : `Logged ${items.length} foods`);
    return ok;
  }

  const removeLog = (l: LogEntry) => void act(l.id, () => api.deleteLog(l.id, nowHM()));

  const timeline = useMemo<TimelineEntry[]>(() => {
    if (!plan) return [];
    const entries: TimelineEntry[] = [
      ...plan.meals.map((meal) => ({ kind: 'meal' as const, time: meal.time, meal })),
      ...plan.logs.filter((l) => l.source !== 'plan').map((log) => ({ kind: 'log' as const, time: log.time, log })),
    ];
    return entries.sort((a, b) => hmToMinutes(a.time) - hmToMinutes(b.time) || (a.kind === 'meal' ? -1 : 1));
  }, [plan]);

  const isPast = (m: PlannedMeal) => date < today || (isToday && hmToMinutes(m.time) + PAST_GRACE_MIN < hmToMinutes(nowStr));
  const nextId = plan?.meals.find((m) => m.status === 'planned' && !isPast(m))?.id;
  const showNotice = plan?.notice && dismissed !== noticeKey(plan) && !sessionStorage.getItem(noticeKey(plan));
  const plannedLeft = plan?.meals.filter((m) => m.status === 'planned').length ?? 0;

  const header = (
    <PageHeader
      title=""
      actions={
        <Menu
          label="Day options"
          trigger={<Icon name="more" />}
          items={[
            { label: 'Regenerate day', hint: 'New plan for meals not yet eaten', onSelect: regenerate },
            ...(isToday ? [] : [{ label: 'Jump to today', onSelect: () => goto(today) }]),
          ]}
        />
      }
    >
      <div className="day-nav">
        <button type="button" className="icon-btn" aria-label="Previous day" onClick={() => goto(addDays(date, -1))}>
          <Icon name="chevronLeft" />
        </button>
        <div className="day-nav-title">
          {isToday && <p className="hand-greet">{greeting(now)}</p>}
          <h1 className="page-title">{relativeDayLabel(date, today)}</h1>
          {relativeDayLabel(date, today) !== longDate(date) && <p className="page-sub">{longDate(date)}</p>}
        </div>
        <button type="button" className="icon-btn" aria-label="Next day" onClick={() => goto(addDays(date, 1))}>
          <Icon name="chevronRight" />
        </button>
      </div>
    </PageHeader>
  );

  if (loadError && !plan) {
    return (
      <div className="page">
        {header}
        <div className="card stack empty-state">
          <h2 className="h3">Couldn’t load your plan</h2>
          <p className="muted">Check your connection and try again.</p>
          <button type="button" className="btn btn-primary" onClick={() => load(date)}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="page" aria-busy="true">
        {header}
        <div className="card summary" aria-hidden="true">
          <Skel w={112} h={112} r={56} />
          <div className="summary-bars">
            <Skel h={30} />
            <Skel h={30} />
            <Skel h={30} />
          </div>
        </div>
        <CardSkeleton lines={3} />
        <CardSkeleton lines={2} />
        <CardSkeleton lines={3} />
      </div>
    );
  }

  return (
    <div className="page page-today">
      {header}

      {showNotice && (
        <div className="notice" role="status">
          <Icon name="info" />
          <p>{plan.notice}</p>
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss"
            onClick={() => {
              sessionStorage.setItem(noticeKey(plan), '1');
              setDismissed(noticeKey(plan));
            }}
          >
            <Icon name="x" size={18} />
          </button>
        </div>
      )}

      {plan.pendingConfirm > 0 && date <= today && (
        <section className="confirm-banner" aria-labelledby="pending-title">
          <p id="pending-title" className="confirm-text">
            <strong>
              {plan.pendingConfirm} earlier {plan.pendingConfirm === 1 ? 'meal' : 'meals'} not checked off.
            </strong>{' '}
            Ate {plan.pendingConfirm === 1 ? 'it' : 'them'} as planned?
          </p>
          <div className="confirm-actions">
            <button type="button" className="btn btn-primary" onClick={confirmAll} disabled={busy.has('confirm')}>
              <Icon name="check" size={18} /> {busy.has('confirm') ? 'Saving…' : 'Yes, all eaten'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={reviewPending}>
              Review
            </button>
          </div>
        </section>
      )}
      {isToday && hmToMinutes(nowStr) < 12 * 60 && (
        <button type="button" className="link-btn finish-yesterday" onClick={() => goto(addDays(today, -1))}>
          Finish yesterday →
        </button>
      )}
      {caughtUp && plan.pendingConfirm === 0 && (
        <p className="caught-up" role="status">
          <span className="done-badge is-eaten" aria-hidden="true">
            <Icon name="check" size={16} />
          </span>
          All caught up. Nice work.
        </p>
      )}

      <PushAsk tick={engaged} />

      <MacroSummary
        targets={plan.targets}
        eaten={plan.eaten}
        projected={plan.projected}
        mealsDone={plan.meals.filter((m) => m.status === 'eaten').length}
        mealsTotal={plan.meals.filter((m) => m.status !== 'skipped').length}
        burn={me?.profile && (me.profile.effectiveGoal ?? me.profile.goal) === 'lose' ? me.profile.adaptiveTdee ?? me.profile.formulaTdee : null}
        goalLine={isToday && goal ? <GoalLine goal={goal} units={me?.profile?.units ?? 'metric'} /> : null}
      />

      {plan.shortfall && date >= today && (
        <ShortfallCard
          shortfall={plan.shortfall}
          hideNumbers={hide}
          busy={[...busy].find((k) => k.startsWith('topup:'))?.slice(6) ?? null}
          onApply={(kind) => void act('topup:' + kind, () => api.topUp(date, isToday ? nowStr : '00:00', kind))}
        />
      )}
      {!plan.shortfall && plan.suggestMeals && isToday && me?.profile && <MoreMealsCard me={me} to={plan.suggestMeals} />}

      {timeline.length === 0 ? (
        <div className="card stack empty-state">
          <h2 className="h3">Nothing planned for this day</h2>
          <p className="muted">
            {me && me.myFoodCount < 8 ? (
              <>
                You have {me.myFoodCount} meals and snacks. <Link to="/foods">Add a few more</Link> so we have enough to plan with.
              </>
            ) : (
              'Build a plan from the meals you picked.'
            )}
          </p>
          <button type="button" className="btn btn-primary" onClick={regenerate} disabled={busy.has('regen')}>
            <Icon name="refresh" size={18} /> {busy.has('regen') ? 'Planning…' : 'Plan this day'}
          </button>
        </div>
      ) : (
        <ol className={`timeline ${busy.has('regen') ? 'is-busy' : ''}`} aria-label="Meals">
          {timeline.map((e) =>
            e.kind === 'meal' ? (
              <li key={e.meal.id} id={`meal-${e.meal.id}`} className={`tl-item tl-${e.meal.status} ${e.meal.id === nextId ? 'is-next' : ''}`}>
                <span className="tl-time">{formatTime(e.time)}</span>
                <span className="tl-dot" aria-hidden="true" />
                <MealCard
                  meal={e.meal}
                  past={isPast(e.meal)}
                  busy={busy.has(e.meal.id)}
                  actions={actions}
                  estimated={plan.logs.some((l) => l.mealId === e.meal.id && l.estimated)}
                />
              </li>
            ) : (
              <li key={e.log.id} className="tl-item tl-eaten">
                <span className="tl-time">{formatTime(e.time)}</span>
                <span className="tl-dot" aria-hidden="true" />
                <LogCard entry={e.log} onRemove={removeLog} busy={busy.has(e.log.id)} />
              </li>
            ),
          )}
        </ol>
      )}

      {timeline.length > 0 && plannedLeft === 0 && (
        <p className="day-done muted small">
          <Icon name="check" size={16} />{' '}
          {hide
            ? 'That’s the day. Nicely done.'
            : `That’s the day. Eaten ${fmt0(plan.eaten.kcal)} of ${fmt0(plan.targets.kcal)} kcal, ${fmt0(plan.eaten.protein)} g protein.`}
        </p>
      )}

      <div className="quicklog-dock">
        <QuickLog isToday={isToday} onLog={quickLog} />
      </div>

      <Sheet
        open={!!adjust}
        onClose={() => setAdjust(null)}
        title={adjust ? `How much ${adjust.meal.label.toLowerCase()}?` : ''}
        footer={
          adjust && (
            <button type="button" className="btn btn-primary grow" onClick={confirmAdjust}>
              <Icon name="check" size={18} /> Log
              {!hide &&
                ` ${fmt0(adjust.meal.items.reduce((s, i) => s + (i.portion ? (i.kcal / i.portion) * (adjust.portions[i.foodId] ?? i.portion) : 0), 0))} kcal`}
            </button>
          )
        }
      >
        {adjust && (
          <ul className="adjust-list">
            {adjust.meal.items.map((i) => {
              const p = adjust.portions[i.foodId] ?? i.portion;
              const perServing = i.portion ? i.kcal / i.portion : 0;
              return (
                <li key={i.foodId} className="adjust-item">
                  <div className="adjust-row">
                  <div>
                    <strong>{i.name}</strong>
                    <span className="muted small block">
                      {p === 0 ? 'Didn’t eat' : hide ? portionServing(p, i.serving) : `${portionServing(p, i.serving)} · ${fmt0(perServing * p)} kcal`}
                    </span>
                  </div>
                  <Stepper
                    label={`portion of ${i.name}`}
                    value={p}
                    min={0}
                    max={10}
                    step={0.25}
                    onChange={(v) => setAdjust((a) => a && { ...a, portions: { ...a.portions, [i.foodId]: v } })}
                  />
                  </div>
                  <PortionPicks
                    value={p}
                    base={i.portion || 1}
                    estimated={!!adjust.estimated[i.foodId]}
                    onPick={(v) => setAdjust((a) => a && { ...a, portions: { ...a.portions, [i.foodId]: v } })}
                    onEstimated={(on) => setAdjust((a) => a && { ...a, estimated: { ...a.estimated, [i.foodId]: on } })}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {adjust && <HandGuide />}
      </Sheet>

      <Sheet open={!!swap} onClose={() => setSwap(null)} title={swap ? `Swap ${swap.meal.label.toLowerCase()}` : ''}>
        {swap && swap.options === null && (
          <div className="stack" aria-busy="true" aria-label="Finding options">
            <CardSkeleton lines={2} />
            <CardSkeleton lines={2} />
            <CardSkeleton lines={2} />
          </div>
        )}
        {swap && swap.options && swap.options.length === 0 && (
          <p className="empty-inline">
            {swap.failed ? 'Couldn’t load options. Try again in a moment.' : 'Nothing else fits right now. Add more meals in your pantry for more variety.'}
          </p>
        )}
        {swap && swap.options && swap.options.length > 0 && (
          <ul className="options">
            {swap.options.map((o, k) => (
              <li key={k}>
                <button type="button" className="option" onClick={() => pickOption(o)}>
                  <span className="option-items">
                    {o.items.map((i) => (
                      <span key={i.foodId} className="option-item">
                        {i.name} <span className="muted">{portionServing(i.portion, i.serving)}</span>
                      </span>
                    ))}
                  </span>
                  <MacroLine m={o.totals} compact />
                  {o.why && <span className="meal-why">{o.why}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </div>
  );
}
