import { useEffect, useMemo, useState } from 'react';
import type { Food, Macros, MealType } from '../../shared/types';
import { api } from '../api';
import { useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { addMacros, clamp, fmt0, scaleMacros, ZERO } from '../lib/format';
import { MEAL_TYPES } from './CustomFoodForm';
import { FoodBadges, FoodSearch } from './FoodSearch';
import { Icon } from './Icon';
import { MacroLine } from './MacroSummary';
import { Stepper } from './Stepper';

interface Row {
  key: number;
  foodId: string;
  name: string;
  serving: string;
  portion: number;
  /** Full food when known (needed for live totals). */
  food: Food | null;
}

const cfgOf = (f: Food | null) => f?.portion ?? { min: 0.25, max: 40, step: 0.25 };

/**
 * Home-cooked recipe builder. Ingredients are for the whole batch; the saved Food is one serving.
 * Pass `initial` (a source==='recipe' food) to edit.
 */
export function RecipeForm({ initial, onSaved }: { initial?: Food | null; onSaved: (food: Food) => void }) {
  const toast = useToast();
  const hide = useHideNumbers();
  const [name, setName] = useState(initial?.name ?? '');
  const [servings, setServings] = useState(initial?.recipe?.servings ?? 4);
  const [cooked, setCooked] = useState(initial?.recipe?.cookedGrams ? String(initial.recipe.cookedGrams) : '');
  const [mealTypes, setMealTypes] = useState<MealType[]>(initial?.mealTypes?.length ? initial.mealTypes : ['lunch', 'dinner']);
  const [rows, setRows] = useState<Row[]>(
    () =>
      initial?.recipe?.ingredients.map((i, k) => ({ key: k, foodId: i.foodId, name: i.name, serving: i.serving, portion: i.portion, food: null })) ?? [],
  );
  const [seq, setSeq] = useState(1000);
  const [paste, setPaste] = useState('');
  const [parsing, setParsing] = useState(false);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // When editing, resolve ingredient foods (for live totals) from My Foods, then by name search.
  useEffect(() => {
    if (!initial?.recipe?.ingredients.length) return;
    let alive = true;
    (async () => {
      const found = new Map<string, Food>();
      try {
        (await api.myFoods()).foods.forEach((f) => found.set(f.id, f));
      } catch {
        /* ignore */
      }
      for (const ing of initial.recipe!.ingredients) {
        if (found.has(ing.foodId)) continue;
        try {
          const r = await api.searchFoods(ing.name);
          r.foods.forEach((f) => found.set(f.id, f));
        } catch {
          /* ignore */
        }
      }
      if (alive) setRows((rs) => rs.map((r) => (r.food ? r : { ...r, food: found.get(r.foodId) ?? null })));
    })();
    return () => {
      alive = false;
    };
  }, [initial]);

  const addFood = (f: Food, portion = 1) => {
    const c = cfgOf(f);
    setRows((rs) => [...rs, { key: seq + rs.length, foodId: f.id, name: f.name, serving: f.serving, portion: clamp(portion, c.min, Math.max(c.max, 40)), food: f }]);
    setSeq((s) => s + 100);
  };

  async function parseList() {
    const t = paste.trim();
    if (!t) return;
    setParsing(true);
    try {
      const { items } = await api.parseLog(t);
      const miss: string[] = [];
      for (const it of items) {
        if (it.food) addFood(it.food, it.portion || 1);
        else miss.push(it.text);
      }
      setUnmatched(miss);
      if (items.some((i) => i.food)) setPaste('');
    } catch (e) {
      toast.error(e);
    } finally {
      setParsing(false);
    }
  }

  const batch: Macros = useMemo(() => rows.reduce((acc, r) => (r.food ? addMacros(acc, scaleMacros(r.food, r.portion)) : acc), ZERO), [rows]);
  const unknownRows = rows.filter((r) => !r.food).length;
  const perServing = scaleMacros(batch, 1 / Math.max(1, servings));
  const cookedN = parseFloat(cooked);
  const valid = name.trim().length > 0 && rows.length > 0 && servings >= 1;

  async function save() {
    if (!valid) return;
    setBusy(true);
    try {
      const input = {
        name: name.trim(),
        servings,
        cookedGrams: Number.isFinite(cookedN) && cookedN > 0 ? Math.round(cookedN) : null,
        ingredients: rows.map((r) => ({ foodId: r.foodId, portion: r.portion })),
        mealTypes,
      };
      const { food } = initial ? await api.updateRecipe(initial.id, input) : await api.createRecipe(input);
      onSaved(food);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <label className="field">
        <span className="field-label">Recipe name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sunday chicken and rice prep" required />
      </label>
      <div className="grid-2">
        <div className="field">
          <span className="field-label">This makes</span>
          <div className="row gap-sm">
            <Stepper label="servings" value={servings} min={1} max={40} step={1} format={(v) => String(v)} onChange={setServings} />
            <span className="muted small">{servings === 1 ? 'serving' : 'servings'}</span>
          </div>
        </div>
        <label className="field">
          <span className="field-label">
            Total cooked weight <span className="muted">(optional)</span>
          </span>
          <span className="input-suffix">
            <input className="input" type="number" inputMode="numeric" min={0} value={cooked} onChange={(e) => setCooked(e.target.value)} />
            <span className="suffix">g</span>
          </span>
        </label>
      </div>
      <p className="hint">Weigh the whole pot after cooking to log by grams later.</p>

      <section className="stack-sm" aria-label="Ingredients">
        <h3 className="h4">Ingredients for the whole batch</h3>
        {rows.length === 0 && <p className="muted small">Search below, or paste your ingredient list.</p>}
        <ul className="ql-items">
          {rows.map((r) => {
            const c = cfgOf(r.food);
            return (
              <li key={r.key} className="ql-item">
                <div className="ql-row">
                  <div className="ql-name">
                    <strong>{r.name}</strong>
                    <span className="muted small block">
                      {r.serving}
                      {!hide && r.food && ` · ${fmt0(r.food.kcal * r.portion)} kcal`}
                      {!r.food && ' · loading nutrition…'}
                    </span>
                    {r.food && <FoodBadges food={r.food} />}
                  </div>
                  <button type="button" className="icon-btn" aria-label={`Remove ${r.name}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Icon name="x" />
                  </button>
                </div>
                <Stepper
                  label={`amount of ${r.name}`}
                  value={r.portion}
                  min={c.min}
                  max={Math.max(c.max, 40)}
                  step={c.step}
                  size="sm"
                  onChange={(v) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, portion: v } : x)))}
                />
              </li>
            );
          })}
        </ul>
        <FoodSearch placeholder="Add an ingredient" pickedIds={new Set()} onPick={(f) => addFood(f)} />
        <details className="paste-list">
          <summary>Paste a list instead</summary>
          <div className="stack-sm">
            <label className="sr-only" htmlFor="recipe-paste">
              Ingredient list
            </label>
            <textarea
              id="recipe-paste"
              className="input"
              rows={3}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="2 lb chicken thighs, 2 cups rice, 1 tbsp olive oil"
            />
            <button type="button" className="btn btn-secondary" onClick={parseList} disabled={parsing || !paste.trim()}>
              {parsing ? 'Reading…' : 'Add these ingredients'}
            </button>
            {unmatched.length > 0 && <p className="small warn-text">Couldn’t match: {unmatched.join(', ')}. Search for them above.</p>}
          </div>
        </details>
      </section>

      <fieldset className="field">
        <legend className="field-label">Good for</legend>
        <div className="chips">
          {MEAL_TYPES.map((m) => {
            const on = mealTypes.includes(m);
            return (
              <button
                key={m}
                type="button"
                className={`chip ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                onClick={() => setMealTypes(on ? mealTypes.filter((x) => x !== m) : [...mealTypes, m])}
              >
                {m[0].toUpperCase() + m.slice(1)}
              </button>
            );
          })}
        </div>
      </fieldset>

      {rows.length > 0 && (
        <div className="subcard stack-sm" aria-live="polite">
          <span className="field-label">Per serving</span>
          {hide ? <span className="muted small">Numbers are hidden.</span> : <MacroLine m={perServing} />}
          {!hide && Number.isFinite(cookedN) && cookedN > 0 && <span className="muted small">One serving ≈ {fmt0(cookedN / servings)} g cooked</span>}
          {unknownRows > 0 && <span className="muted small">Still loading {unknownRows} ingredient(s); totals are partial.</span>}
        </div>
      )}

      <button type="button" className="btn btn-primary btn-lg" onClick={save} disabled={!valid || busy}>
        {busy ? 'Saving…' : initial ? 'Save recipe' : 'Save and keep'}
      </button>
      {!initial && <p className="hint center">Saved recipes are kept automatically, so MacroMind can plan your meal prep with them.</p>}
    </div>
  );
}
