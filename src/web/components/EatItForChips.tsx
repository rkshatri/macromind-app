import type { MealType } from '../../shared/types';

const ALL: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "You eat it for": breakfast / lunch / dinner (as a meal), or a snack. Snack and meals don't mix. */
export function EatItForChips({ value, onChange, label = 'You eat it for' }: { value: MealType[]; onChange: (v: MealType[]) => void; label?: string }) {
  return (
    <fieldset className="field">
      <legend className="field-label">{label}</legend>
      <div className="chips">
        {ALL.map((m) => {
          const on = value.includes(m);
          const next = (): MealType[] => {
            if (m === 'snack') return on ? [] : ['snack'];
            const meals = value.filter((x) => x !== 'snack');
            return on ? meals.filter((x) => x !== m) : [...meals, m];
          };
          return (
            <button key={m} type="button" className={`chip ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => onChange(next())}>
              {cap(m)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
