import { useEffect, useMemo, useState } from 'react';
import type { Food, FoodCategory, FoodRole, MealType, MyFood } from '../../shared/types';
import { api } from '../api';
import { FoodRow, FoodSearch } from '../components/FoodSearch';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { PageHeader } from '../components/PageHeader';
import { Sheet } from '../components/Sheet';
import { CardSkeleton } from '../components/Skeleton';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { CATEGORY_LABEL, CATEGORY_ORDER, groupByCategory } from '../lib/format';

type Tab = 'search' | 'barcode' | 'custom';

export default function Foods() {
  useTitle('My foods');
  const toast = useToast();
  const { me, setMe } = useMe();
  const [foods, setFoods] = useState<MyFood[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('search');
  const [customName, setCustomName] = useState('');

  async function load() {
    setFailed(false);
    try {
      const r = await api.myFoods();
      setFoods(r.foods);
    } catch (e) {
      setFailed(true);
      toast.error(e);
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kept = useMemo(() => (foods ?? []).filter((f) => f.status === 'keep'), [foods]);
  const banned = useMemo(() => (foods ?? []).filter((f) => f.status === 'ban'), [foods]);
  const keptIds = useMemo(() => new Set(kept.map((f) => f.id)), [kept]);
  const needle = q.trim().toLowerCase();
  const filtered = needle ? kept.filter((f) => `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(needle)) : kept;
  const groups = groupByCategory(filtered);

  const syncCount = (list: MyFood[]) => {
    if (me) setMe({ ...me, myFoodCount: list.filter((f) => f.status === 'keep').length });
  };

  /** Optimistically change one food's status; `null` removes it from the list. */
  async function setStatus(food: Food, status: MyFood['status'] | null, msg?: string) {
    const before = foods ?? [];
    const without = before.filter((f) => f.id !== food.id);
    const next = status ? [...without, { ...food, status }] : without;
    setFoods(next);
    try {
      await api.setFoodStatus(food.id, status);
      syncCount(next);
      if (msg) toast.show(msg);
    } catch (e) {
      setFoods(before);
      toast.error(e);
    }
  }

  function openAdd(t: Tab) {
    setTab(t);
    setAddOpen(true);
  }

  return (
    <div className="page">
      <PageHeader
        title="My foods"
        sub={foods ? `${kept.length} foods you keep. We only plan with these.` : 'Foods you keep'}
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openAdd('search')}>
            <Icon name="plus" size={18} /> Add
          </button>
        }
      />

      {failed && !foods && (
        <div className="card stack empty-state">
          <p>Couldn’t load your foods.</p>
          <button type="button" className="btn btn-secondary" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {!foods && !failed && (
        <div className="stack" aria-busy="true" aria-label="Loading foods">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={3} />
        </div>
      )}

      {foods && (
        <>
          {kept.length > 6 && (
            <div className="search-box">
              <Icon name="search" size={18} />
              <input className="input" type="search" placeholder="Filter my foods" aria-label="Filter my foods" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}

          {kept.length === 0 && (
            <div className="card stack empty-state">
              <h2 className="h3">No foods yet</h2>
              <p className="muted">Add the foods you usually have at home. MacroMind plans only with these.</p>
              <button type="button" className="btn btn-primary" onClick={() => openAdd('search')}>
                Add foods
              </button>
            </div>
          )}

          {kept.length > 0 && groups.length === 0 && <p className="empty-inline">Nothing matches “{q}”.</p>}

          {groups.map(([cat, list]) => (
            <section key={cat} className="card card-list" aria-labelledby={`cat-${cat}`}>
              <h2 id={`cat-${cat}`} className="group-title">
                {CATEGORY_LABEL[cat]} <span className="muted">{list.length}</span>
              </h2>
              <ul className="food-list">
                {list
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((f) => (
                    <FoodRow
                      key={f.id}
                      food={f}
                      action={
                        <Menu
                          label={`Options for ${f.name}`}
                          trigger={<Icon name="more" size={18} />}
                          items={[
                            { label: 'Remove', hint: 'Stop planning with it', onSelect: () => setStatus(f, null, `Removed ${f.name}`) },
                            { label: 'Never suggest', hint: 'Ban it from plans', danger: true, onSelect: () => setStatus(f, 'ban', `${f.name} banned`) },
                          ]}
                        />
                      }
                    />
                  ))}
              </ul>
            </section>
          ))}

          <div className="row gap-sm wrap">
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('barcode')}>
              <Icon name="barcode" size={18} /> Barcode
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('custom')}>
              <Icon name="edit" size={18} /> Custom food
            </button>
          </div>

          {banned.length > 0 && (
            <section className="card card-list" aria-labelledby="banned-title">
              <h2 id="banned-title" className="group-title">
                Banned <span className="muted">{banned.length}</span>
              </h2>
              <p className="muted small">These never appear in your plans.</p>
              <ul className="food-list">
                {banned.map((f) => (
                  <FoodRow
                    key={f.id}
                    food={f}
                    action={
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStatus(f, null, `${f.name} unbanned`)}>
                        Unban
                      </button>
                    }
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add food" size="lg">
        <div className="tabs" role="tablist" aria-label="Ways to add a food">
          {(
            [
              ['search', 'Search'],
              ['barcode', 'Barcode'],
              ['custom', 'Custom'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab-btn ${tab === k ? 'is-on' : ''}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="tabpanel">
          {tab === 'search' && (
            <FoodSearch autoFocus pickedIds={keptIds} onPick={(f) => setStatus(f, 'keep', `Added ${f.name}`)} />
          )}
          {tab === 'barcode' && (
            <BarcodeTab
              keptIds={keptIds}
              onKeep={(f) => setStatus(f, 'keep', `Added ${f.name}`)}
              onNotFound={() => {
                setCustomName('');
                setTab('custom');
              }}
            />
          )}
          {tab === 'custom' && (
            <CustomFoodForm
              initialName={customName}
              onCreated={(f) => {
                const next = [...(foods ?? []).filter((x) => x.id !== f.id), { ...f, status: 'keep' as const }];
                setFoods(next);
                syncCount(next);
                toast.success(`Added ${f.name}`);
                setAddOpen(false);
              }}
            />
          )}
        </div>
      </Sheet>
    </div>
  );
}

function BarcodeTab({ keptIds, onKeep, onNotFound }: { keptIds: Set<string>; onKeep: (f: Food) => void; onNotFound: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Food | null | undefined>(undefined);
  const valid = /^\d{8,14}$/.test(code);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setResult(undefined);
    try {
      const r = await api.barcode(code);
      setResult(r.food);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <form className="row gap-sm" onSubmit={lookup}>
        <label className="sr-only" htmlFor="barcode">
          Barcode number
        </label>
        <input
          id="barcode"
          className="input mono grow"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          placeholder="Digits under the barcode"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 14))}
          autoFocus
        />
        <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
          {busy ? 'Looking…' : 'Look up'}
        </button>
      </form>
      <p className="hint">Type the 8–14 digit number printed under the barcode.</p>
      {result === null && (
        <div className="card stack">
          <p>We couldn’t find that barcode.</p>
          <button type="button" className="btn btn-secondary" onClick={onNotFound}>
            Add it as a custom food
          </button>
        </div>
      )}
      {result && (
        <ul className="food-list">
          <FoodRow
            food={result}
            action={
              keptIds.has(result.id) ? (
                <span className="added" aria-label="Added">
                  <Icon name="check" />
                </span>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onKeep(result)}>
                  Keep
                </button>
              )
            }
          />
        </ul>
      )}
    </div>
  );
}

const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function CustomFoodForm({ initialName, onCreated }: { initialName: string; onCreated: (f: Food) => void }) {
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
