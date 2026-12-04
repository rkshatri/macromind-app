import type { LogEntry, MealItem, PlannedMeal } from '../../shared/types';
import { useLongPress } from '../hooks/misc';
import { useHideNumbers } from '../hooks/useMe';
import { fmt0, formatTime, portionLabel, portionServing } from '../lib/format';
import { Icon } from './Icon';
import { MacroLine } from './MacroSummary';
import { Menu } from './Menu';

export interface MealActions {
  eat: (meal: PlannedMeal) => void;
  adjust: (meal: PlannedMeal) => void;
  swap: (meal: PlannedMeal) => void;
  skip: (meal: PlannedMeal) => void;
  undo: (meal: PlannedMeal) => void;
  dislike: (meal: PlannedMeal, item: MealItem, never: boolean) => void;
  pin: (meal: PlannedMeal, on: boolean) => void;
}

export function MealCard({
  meal,
  past,
  busy,
  actions,
  estimated,
}: {
  meal: PlannedMeal;
  past: boolean;
  busy: boolean;
  actions: MealActions;
  estimated?: boolean;
}) {
  const hide = useHideNumbers();
  const press = useLongPress(
    () => actions.adjust(meal),
    () => actions.eat(meal),
  );

  if (meal.status !== 'planned') {
    const eaten = meal.status === 'eaten';
    return (
      <article className={`card meal is-${meal.status}`} aria-label={`${meal.label}, ${eaten ? 'eaten' : 'skipped'}`}>
        <span className={`stamp ${eaten ? 'stamp-eaten' : 'stamp-skipped'}`} aria-hidden="true">
          {eaten ? 'Eaten' : 'Skipped'}
        </span>
        <div className="meal-done">
          <span className={`done-badge ${eaten ? 'is-eaten' : 'is-skipped'}`} aria-hidden="true">
            <Icon name={eaten ? 'check' : 'skip'} size={16} />
          </span>
          <div className="meal-done-text">
            <p className="meal-done-title">
              {meal.label}
              <span className="muted"> · {eaten ? (hide ? 'Eaten' : `${fmt0(meal.totals.kcal)} kcal`) : 'Skipped'}</span>
              {eaten && estimated && <Approx />}
            </p>
            <p className="meal-done-items muted">{meal.items.map((i) => i.name).join(', ')}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => actions.undo(meal)} disabled={busy}>
            <Icon name="undo" size={16} /> Undo
          </button>
        </div>
      </article>
    );
  }

  return (
    <article className={`card meal meal-${slotKind(meal.label)} ${past ? 'is-past' : ''}`} aria-label={`${meal.label} at ${formatTime(meal.time)}`} aria-busy={busy}>
      <span className="tape" aria-hidden="true" />
      <header className="meal-head">
        <div className="meal-head-row">
          <h3 className="meal-title">
            {meal.label}
            {meal.pinned && (
              <span className="badge badge-pin">
                <Icon name="pin" size={12} /> Meal prep
              </span>
            )}
            {meal.hasNewFood && <span className="badge badge-new">New</span>}
          </h3>
          <Menu
            label={`Options for ${meal.label}`}
            trigger={<Icon name="more" size={18} />}
            items={[
              meal.pinned
                ? { label: 'Stop repeating', hint: 'Let MacroMind vary this meal again', onSelect: () => actions.pin(meal, false) }
                : { label: 'Repeat this every day (meal prep)', hint: 'Same foods in this slot; portions still adapt', onSelect: () => actions.pin(meal, true) },
            ]}
          />
        </div>
        <MacroLine m={meal.totals} compact />
      </header>
      <ul className="meal-items">
        {meal.items.map((it) => (
          <li key={it.foodId} className="meal-item">
            <div className="mi-text">
              <span className="mi-name">
                {it.name}
                {it.portion >= 1.5 && <span className="portion-badge">{servingsBadge(it.portion)}</span>}
              </span>
              <span className={`mi-serving ${it.portion >= 1.5 ? 'is-big' : 'muted'}`}>{portionServing(it.portion, it.serving)}</span>
              {it.parts && (
                <span className="mi-parts muted">
                  {it.parts.map((p) => (p.portion === 1 ? p.name : `${portionLabel(p.portion)}× ${p.name}`)).join(' + ')}
                </span>
              )}
            </div>
            {!hide && <span className="mi-kcal muted">{fmt0(it.kcal)}</span>}
            <Menu
              label={`Options for ${it.name}`}
              trigger={<Icon name="more" size={18} />}
              items={[
                { label: 'Not today', hint: 'Swap it out this time', onSelect: () => actions.dislike(meal, it, false) },
                { label: 'Never suggest', hint: 'Stop planning this food', danger: true, onSelect: () => actions.dislike(meal, it, true) },
              ]}
            />
          </li>
        ))}
      </ul>
      {meal.why && <p className="meal-why">{meal.why}</p>}
      <div className="meal-actions">
        <button type="button" className="btn btn-primary btn-eat" disabled={busy} {...press} aria-describedby={`adj-${meal.id}`}>
          <Icon name="check" size={18} /> Ate it
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => actions.swap(meal)}>
          <Icon name="swap" size={18} /> Swap
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => actions.skip(meal)}>
          Skip
        </button>
      </div>
      <button type="button" id={`adj-${meal.id}`} className="link-btn meal-adjust" onClick={() => actions.adjust(meal)} disabled={busy}>
        Ate a different amount? Adjust portions
      </button>
    </article>
  );
}

export function LogCard({ entry, onRemove, busy }: { entry: LogEntry; onRemove: (e: LogEntry) => void; busy: boolean }) {
  const hide = useHideNumbers();
  return (
    <article className="card meal is-log" aria-label={`Logged ${entry.name}`}>
      <div className="meal-done">
        <span className="done-badge is-eaten" aria-hidden="true">
          <Icon name="plus" size={16} />
        </span>
        <div className="meal-done-text">
          <p className="meal-done-title">
            {entry.name}
            {!hide && <span className="muted"> · {fmt0(entry.kcal)} kcal</span>}
            {entry.estimated && <Approx />}
          </p>
          <p className="meal-done-items muted">{portionServing(entry.portion, entry.serving)} · quick log</p>
        </div>
        <button type="button" className="icon-btn" aria-label={`Remove ${entry.name}`} onClick={() => onRemove(entry)} disabled={busy}>
          <Icon name="trash" size={18} />
        </button>
      </div>
    </article>
  );
}

/** Kind of meal, as a CSS hook. */
function slotKind(label: string): string {
  const l = label.toLowerCase();
  if (l.includes('breakfast')) return 'breakfast';
  if (l.includes('lunch')) return 'lunch';
  if (l.includes('dinner')) return 'dinner';
  return 'snack';
}

/** Marks an eyeballed amount. */
function Approx() {
  return (
    <span className="approx" title="Estimated amount">
      ≈<span className="sr-only"> estimated amount</span>
    </span>
  );
}

/** "Double serving" / "1½ servings": make a bigger-than-usual portion impossible to miss. */
function servingsBadge(p: number): string {
  if (p === 2) return 'Double serving';
  if (p === 3) return 'Triple serving';
  return `${portionLabel(p)} servings`;
}
