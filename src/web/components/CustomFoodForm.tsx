import { useState } from 'react';
import type { Food, FoodCategory, FoodRole, MealType } from '../../shared/types';
import { api } from '../api';
import { useToast } from '../hooks/useToast';
import { CATEGORY_LABEL, CATEGORY_ORDER } from '../lib/format';

export const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export function CustomFoodForm({ initialName = '', barcode, onCreated }: { initialName?: string; barcode?: string | null; onCreated: (f: Food) => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: initialName,
    brand: '',
    serving: '',
    kcal: '',
    protein: '',
    carbs: '',
    fat: '',
    category: 'other' as FoodCategory,
    role: 'main' as FoodRole,
    mealTypes: ['breakfast', 'lunch', 'dinner'] as MealType[],
  });
  const [busy, setBusy] = useState(false);
  const num = (s: string) => parseFloat(s);
  const macrosOk = [f.kcal, f.protein, f.carbs, f.fat].every((s) => s !== '' && num(s) >= 0);
  const ok = f.name.trim() && f.serving.trim() && macrosOk && f.mealTypes.length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    try {
      const { food } = await api.createFood({
        name: f.name.trim(),
        brand: f.brand.trim() || null,
        serving: f.serving.trim(),
        kcal: num(f.kcal),
        protein: num(f.protein),
        carbs: num(f.carbs),
        fat: num(f.fat),
        category: f.category,
        role: f.role,
        mealTypes: f.mealTypes,
        barcode: barcode || null,
        quality: 'user',
      });
      onCreated(food);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const text = (key: 'name' | 'brand' | 'serving', label: string, placeholder: string, required = true) => (
    <label className="field">
      <span className="field-label">
        {label}
        {!required && <span className="muted"> (optional)</span>}
      </span>
      <input className="input" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} placeholder={placeholder} required={required} />
    </label>
  );
  const macro = (key: 'kcal' | 'protein' | 'carbs' | 'fat', label: string, suffix: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="input-suffix">
        <input className="input" type="number" inputMode="decimal" min={0} step="any" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} required />
        <span className="suffix">{suffix}</span>
      </span>
    </label>
  );

  return (
    <form className="stack" onSubmit={submit}>
      {text('name', 'Name', 'e.g. Mum’s lentil soup')}
      {barcode && (
        <p className="hint">
          Barcode <span className="mono">{barcode}</span> will be saved, so the next scan finds it.
        </p>
      )}
      <div className="grid-2">
        {text('serving', 'One serving is', 'e.g. 1 bowl (350 g)')}
        {text('brand', 'Brand', 'e.g. Fage', false)}
      </div>
      <p className="hint">Nutrition for one serving, from the label.</p>
      <div className="grid-2">
        {macro('kcal', 'Calories', 'kcal')}
        {macro('protein', 'Protein', 'g')}
        {macro('carbs', 'Carbs', 'g')}
        {macro('fat', 'Fat', 'g')}
      </div>
      <fieldset className="field">
        <legend className="field-label">Good for</legend>
        <div className="chips">
          {MEAL_TYPES.map((m) => {
            const on = f.mealTypes.includes(m);
            return (
              <button
                key={m}
                type="button"
                className={`chip ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                onClick={() => setF({ ...f, mealTypes: on ? f.mealTypes.filter((x) => x !== m) : [...f.mealTypes, m] })}
              >
                {m[0].toUpperCase() + m.slice(1)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="grid-2">
        <label className="field">
          <span className="field-label">Type</span>
          <select className="input select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as FoodCategory })}>
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Role in a meal</span>
          <select className="input select" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as FoodRole })}>
            <option value="main">Main (the core of a meal)</option>
            <option value="side">Side (goes with a main)</option>
            <option value="snack">Snack (on its own)</option>
          </select>
        </label>
      </div>
      <button type="submit" className="btn btn-primary" disabled={!ok || busy}>
        {busy ? 'Saving…' : 'Save and keep'}
      </button>
    </form>
  );
}
