import { useState } from 'react';
import type { DishEstimate, Food, MealType } from '../../shared/types';
import { api } from '../api';
import { useToast } from '../hooks/useToast';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

const TYPES: MealType[] = ['breakfast', 'lunch', 'dinner'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
type Totals = { kcal: string; protein: string; carbs: string; fat: string };

/**
 * "Describe your dish": for home-cooked meals people can't put numbers on. They describe one plate in
 * words; we split it into ingredients, price each one from the catalog, and let them correct anything
 * before saving it as one of their meals.
 */
export function DishDescriber({
  open,
  onClose,
  onCreated,
  onUseExisting,
  onAdvanced,
  defaultTypes = ['lunch', 'dinner'],
  hideNumbers = false,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (f: Food) => void;
  /** The description matched a library meal and the user chose it. */
  onUseExisting?: (f: Food) => void;
  /** Open the ingredient-by-ingredient recipe builder instead. */
  onAdvanced?: () => void;
  defaultTypes?: MealType[];
  hideNumbers?: boolean;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [types, setTypes] = useState<MealType[]>(defaultTypes);
  const [est, setEst] = useState<DishEstimate | null>(null);
  const [name, setName] = useState('');
  const [totals, setTotals] = useState<Totals>({ kcal: '', protein: '', carbs: '', fat: '' });
  const [busy, setBusy] = useState(false);

  function reset() {
    setText('');
    setEst(null);
    setName('');
    setTypes(defaultTypes);
  }
  function close() {
    reset();
    onClose();
  }

  async function estimate(e: React.FormEvent) {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setBusy(true);
    try {
      const r = await api.estimateDish(text.trim());
      setEst(r);
      setName(r.name);
      setTotals({ kcal: String(r.totals.kcal), protein: String(r.totals.protein), carbs: String(r.totals.carbs), fat: String(r.totals.fat) });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const edited =
    !!est &&
    (Number(totals.kcal) !== est.totals.kcal ||
      Number(totals.protein) !== est.totals.protein ||
      Number(totals.carbs) !== est.totals.carbs ||
      Number(totals.fat) !== est.totals.fat);
  const numsOk = Object.values(totals).every((v) => v !== '' && Number(v) >= 0) && Number(totals.kcal) > 0;

  async function save() {
    if (!est || !name.trim() || !types.length) return;
    setBusy(true);
    try {
      let food: Food;
      if (est.grounded && !edited) {
        // Every part is a known food: save as a one-plate recipe so allergens and diet are tracked too.
        ({ food } = await api.createRecipe({
          name: name.trim(),
          servings: 1,
          ingredients: est.parts.map((p) => ({ foodId: p.foodId!, portion: p.portion })),
          mealTypes: types,
        }));
      } else {
        ({ food } = await api.createFood({
          name: name.trim(),
          serving: '1 plate (estimated)',
          kcal: Number(totals.kcal),
          protein: Number(totals.protein),
          carbs: Number(totals.carbs),
          fat: Number(totals.fat),
          role: 'meal',
          mealTypes: types,
          estimated: !edited,
        } as Partial<Food> & { estimated: boolean }));
      }
      toast.show(`${food.name} saved to your meals.`);
      onCreated(food);
      reset();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const typeChips = (
    <fieldset className="field">
      <legend className="field-label">You eat it for</legend>
      <div className="chips">
        {TYPES.map((m) => {
          const on = types.includes(m);
          return (
            <button key={m} type="button" className={`chip ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => setTypes(on ? types.filter((x) => x !== m) : [...types, m])}>
              {cap(m)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );

  return (
    <Sheet
      open={open}
      onClose={close}
      title={est ? 'Does this look right?' : 'Describe a dish you make'}
      footer={
        est ? (
          <div className="row gap">
            <button type="button" className="btn btn-ghost" onClick={() => setEst(null)} disabled={busy}>
              Back
            </button>
            <button type="button" className="btn btn-primary grow" onClick={save} disabled={busy || !name.trim() || !types.length || !numsOk}>
              {busy ? 'Saving…' : 'Save to my meals'}
            </button>
          </div>
        ) : (
          <button type="submit" form="dish-form" style={{ width: "100%" }} className="btn btn-primary btn-lg grow" disabled={busy || text.trim().length < 2}>
            {busy ? 'Estimating…' : 'Estimate it'}
          </button>
        )
      }
    >
      {!est ? (
        <form id="dish-form" className="stack" onSubmit={estimate}>
          <p className="hint">No need to know the numbers. Say what’s on one plate, roughly how much, and we’ll work it out.</p>
          <label className="field">
            <span className="field-label">What’s in it?</span>
            <textarea
              className="input textarea"
              rows={3}
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. chicken stir fry: a chicken breast, a cup of rice, broccoli, a splash of soy sauce"
              autoFocus
            />
          </label>
          {typeChips}
          {onAdvanced && (
            <button type="button" className="link-btn" onClick={() => { close(); onAdvanced(); }}>
              <Icon name="edit" size={16} /> Know the exact amounts? Build it ingredient by ingredient
            </button>
          )}
        </form>
      ) : (
        <div className="stack">
          {est.similar && onUseExisting && (
            <div className="callout">
              <p>
                That sounds like our <strong>{est.similar.name}</strong>.
              </p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { onUseExisting(est.similar!); close(); }}>
                Use that instead
              </button>
            </div>
          )}
          <label className="field">
            <span className="field-label">Name</span>
            <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          {est.parts.length === 0 ? (
            <p className="form-error">We couldn’t pick out any ingredients. Try listing them, e.g. “2 eggs, 1 slice toast, butter”, or enter the numbers below.</p>
          ) : (
            <ul className="dish-parts">
              {est.parts.map((p, i) => (
                <li key={i}>
                  <span>
                    {p.name}
                    {p.foodId ? <span className="muted"> × {p.portion}</span> : <span className="badge badge-warn">guess</span>}
                  </span>
                  {!hideNumbers && <span className="muted">{Math.round(p.kcal)} kcal</span>}
                </li>
              ))}
            </ul>
          )}
          {!hideNumbers && (
            <>
              <p className="hint">
                {est.grounded
                  ? 'Worked out from foods we know. Change the numbers if you know better.'
                  : 'Parts marked “guess” are rough estimates. Change the numbers if you know better.'}
              </p>
              <div className="grid-2">
                {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
                  <label key={k} className="field">
                    <span className="field-label">{k === 'kcal' ? 'Calories' : cap(k)}</span>
                    <span className="input-suffix">
                      <input className="input" type="number" inputMode="decimal" min={0} step="any" value={totals[k]} onChange={(e) => setTotals({ ...totals, [k]: e.target.value })} />
                      <span className="suffix">{k === 'kcal' ? 'kcal' : 'g'}</span>
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
          {typeChips}
          <p className="hint">The planner scales it to fit your day: anywhere from half a plate to a double helping.</p>
        </div>
      )}
    </Sheet>
  );
}
