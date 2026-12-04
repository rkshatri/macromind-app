import { useState } from 'react';
import type { Food, MealType } from '../../shared/types';
import { api } from '../api';
import { useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { fmt0 } from '../lib/format';
import { EatItForChips } from './EatItForChips';
import { FoodSearch } from './FoodSearch';
import { Icon } from './Icon';
import { Stepper } from './Stepper';

interface Row { food: Food; portion: number }

/** "Kodiak oatmeal cup + Chobani protein drink" from what they picked. */
function autoName(rows: Row[]): string {
  const short = (f: Food) => (f.brand ? `${f.brand} ${f.name.split(',')[0]}` : f.name.split(',')[0]).replace(/\s+/g, ' ').trim();
  return rows.map((r) => short(r.food)).join(' + ').slice(0, 80);
}

/**
 * A combo: a few things eaten together as one meal (oatmeal + a protein drink, a sandwich + fruit).
 * Saved as a one-serving recipe, so the planner treats it as one meal and scales it as a whole.
 */
export function ComboBuilder({ defaultTypes = ['breakfast'], onSaved }: { defaultTypes?: MealType[]; onSaved: (f: Food) => void }) {
  const toast = useToast();
  const hide = useHideNumbers();
  const [rows, setRows] = useState<Row[]>([]);
  const [name, setName] = useState('');
  const [types, setTypes] = useState<MealType[]>(defaultTypes);
  const [adding, setAdding] = useState(true);
  const [busy, setBusy] = useState(false);

  const add = (f: Food) => {
    setRows((r) => (r.some((x) => x.food.id === f.id) ? r : [...r, { food: f, portion: 1 }]));
    setAdding(false);
  };
  const total = rows.reduce(
    (a, r) => ({ kcal: a.kcal + r.food.kcal * r.portion, protein: a.protein + r.food.protein * r.portion }),
    { kcal: 0, protein: 0 },
  );
  const finalName = name.trim() || autoName(rows);

  async function save() {
    if (rows.length < 1 || !types.length) return;
    setBusy(true);
    try {
      const { food } = await api.createRecipe({
        name: finalName,
        servings: 1,
        ingredients: rows.map((r) => ({ foodId: r.food.id, portion: r.portion })),
        mealTypes: types,
      });
      toast.show(`${food.name} saved as one ${types.includes('snack') ? 'snack' : 'meal'}.`);
      onSaved(food);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack combo">
      <p className="hint">Things you eat together, like oatmeal and a protein drink. We’ll plan them as one meal.</p>
      {rows.length > 0 && (
        <ul className="combo-rows">
          {rows.map((r, i) => (
            <li key={r.food.id} className="combo-row">
              <div className="combo-text">
                <span className="fr-name">
                  {r.food.name}
                  {r.food.brand && <span className="muted"> · {r.food.brand}</span>}
                </span>
                <span className="muted small">
                  {r.food.serving}
                  {!hide && ` · ${fmt0(r.food.kcal * r.portion)} kcal`}
                </span>
              </div>
              <Stepper
                size="sm"
                label={`servings of ${r.food.name}`}
                value={r.portion}
                min={0.25}
                max={4}
                onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, portion: v } : x)))}
              />
              <button type="button" className="icon-btn" aria-label={`Remove ${r.food.name}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                <Icon name="x" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <FoodSearch
          autoFocus={rows.length === 0}
          placeholder={rows.length ? 'Add another item' : 'Add the first item, e.g. Kodiak oatmeal'}
          pickedIds={new Set(rows.map((r) => r.food.id))}
          // Recipes can't hold other recipes yet.
          filter={(f) => f.source !== 'recipe'}
          onPick={add}
        />
      ) : (
        <button type="button" className="link-btn" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> Add another item
        </button>
      )}
      {rows.length > 0 && (
        <>
          <label className="field">
            <span className="field-label">Name</span>
            <input className="input" value={name} maxLength={80} placeholder={autoName(rows)} onChange={(e) => setName(e.target.value)} />
          </label>
          <EatItForChips value={types} onChange={setTypes} />
          {!hide && (
            <p className="combo-total">
              Together: <strong>{fmt0(total.kcal)} kcal</strong> · {fmt0(total.protein)} g protein
            </p>
          )}
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !types.length}>
            {busy ? 'Saving…' : rows.length === 1 ? 'Save it' : `Save as one ${types.includes('snack') ? 'snack' : 'meal'}`}
          </button>
        </>
      )}
    </div>
  );
}
