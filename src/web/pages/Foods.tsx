import { useEffect, useMemo, useState } from 'react';
import type { Food, MyFood } from '../../shared/types';
import { api } from '../api';
import { BarcodeLookup } from '../components/BarcodeLookup';
import { ComboBuilder } from '../components/ComboBuilder';
import { CustomFoodForm } from '../components/CustomFoodForm';
import { DishDescriber } from '../components/DishDescriber';
import { RecipeForm } from '../components/RecipeForm';
import { FoodRow, FoodSearch } from '../components/FoodSearch';
import { EatItFor, needsEatItFor } from '../components/AddOwnFood';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { PageHeader } from '../components/PageHeader';
import { Sheet } from '../components/Sheet';
import { CardSkeleton } from '../components/Skeleton';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { localDate, nowHM } from '../lib/format';

type Shelf = 'breakfast' | 'main' | 'snack' | 'other';
const SHELF_LABEL: Record<Shelf, string> = { breakfast: 'Breakfast', main: 'Lunch & dinner', snack: 'Snacks', other: 'Ingredients' };
const SHELF_SHORT: Record<Shelf, string> = { breakfast: 'Breakfast', main: 'Lunch & dinner', snack: 'Snacks', other: 'Ingredients' };
const isMealFood = (f: Food) => f.role === 'meal' || (f.role === 'main' && f.category === 'meal');
function shelfOf(f: Food): Shelf {
  if (isMealFood(f)) return f.mealTypes.some((t) => t === 'lunch' || t === 'dinner') ? 'main' : 'breakfast';
  if (f.role === 'snack') return 'snack';
  return 'other';
}
function groupByShelf<T extends Food>(foods: T[]): [Shelf, T[]][] {
  const order: Shelf[] = ['breakfast', 'main', 'snack', 'other'];
  return order.map((k) => [k, foods.filter((f) => shelfOf(f) === k)] as [Shelf, T[]]).filter(([, l]) => l.length > 0);
}

type Tab = 'search' | 'combo' | 'barcode' | 'recipe' | 'custom';

export default function Foods() {
  useTitle('Your pantry');
  const toast = useToast();
  const { me, setMe } = useMe();
  const [foods, setFoods] = useState<MyFood[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('search');
  const [shelf, setShelf] = useState<string>('all');
  const [editRecipe, setEditRecipe] = useState<Food | null>(null);
  const [describing, setDescribing] = useState(false);
  const [choosing, setChoosing] = useState<Food | null>(null);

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
  const groups = groupByShelf(filtered);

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

  /** Custom foods and recipes come back already kept. */
  function addCreated(f: Food) {
    const next = [...(foods ?? []).filter((x) => x.id !== f.id), { ...f, status: 'keep' as const }];
    setFoods(next);
    syncCount(next);
    toast.success(`Added ${f.name}`);
    setAddOpen(false);
    setEditRecipe(null);
  }

  async function logNow(f: Food, portion: number) {
    try {
      await api.log({ date: localDate(), time: nowHM(), items: [{ foodId: f.id, portion }], now: nowHM() });
      toast.success(`Logged ${f.name} for today`);
    } catch (e) {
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
        title="Your pantry"
        sub={foods ? `${kept.filter((f) => shelfOf(f) !== 'other').length} meals and snacks. We only plan with these.` : 'Meals you like'}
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
              <input className="input" type="search" placeholder="Filter your pantry" aria-label="Filter your pantry" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}

          {kept.length === 0 && (
            <div className="card stack empty-state">
              <h2 className="h3">Nothing on the shelves yet</h2>
              <p className="muted">Add meals you like and a few snacks. MacroMind only plans with these.</p>
              <button type="button" className="btn btn-primary" onClick={() => openAdd('search')}>
                Find meals
              </button>
            </div>
          )}

          {kept.length > 0 && groups.length === 0 && <p className="empty-inline">Nothing matches “{q}”.</p>}

          {!q && groups.length > 1 && (
            <div className="index-tabs" role="tablist" aria-label="Pantry sections">
              {[['all', 'All'] as const, ...groups.map(([cat]) => [cat, SHELF_SHORT[cat]] as const)].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={shelf === k}
                  className={`index-tab ${shelf === k ? 'is-on' : ''}`}
                  onClick={() => setShelf(k)}
                >
                  {label}
                  {k !== 'all' && <span className="index-n">{groups.find(([c]) => c === k)?.[1].length}</span>}
                </button>
              ))}
            </div>
          )}

          {groups.filter(([cat]) => q || shelf === 'all' || cat === shelf).map(([cat, list]) => (
            <section key={cat} id={`shelf-${cat}`} className="card card-list index-card" aria-labelledby={`cat-${cat}`}>
              <h2 id={`cat-${cat}`} className="group-title section-label">
                {SHELF_LABEL[cat]} <span className="muted">{list.length}</span>
              </h2>
              {cat === 'other' && <p className="muted small">Kept from before. The planner suggests whole meals and snacks, so these are only used when you log or build a recipe.</p>}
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
                            ...(f.source === 'recipe' ? [{ label: 'Edit recipe', hint: 'Ingredients and servings', onSelect: () => setEditRecipe(f) }] : []),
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
            <button type="button" className="btn btn-secondary" onClick={() => setDescribing(true)}>
              <Icon name="sparkle" size={18} /> Describe a dish you make
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('barcode')}>
              <Icon name="barcode" size={18} /> Scan barcode
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('recipe')}>
              <Icon name="foods" size={18} /> Build a recipe
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('custom')}>
              <Icon name="edit" size={18} /> Enter numbers
            </button>
          </div>

          {banned.length > 0 && (
            <section className="card card-list" aria-labelledby="banned-title">
              <h2 id="banned-title" className="group-title section-label">
                Not in this kitchen <span className="muted">{banned.length}</span>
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

      <Sheet open={!!editRecipe} onClose={() => setEditRecipe(null)} title="Edit recipe" size="lg">
        {editRecipe && <RecipeForm key={editRecipe.id} initial={editRecipe} onSaved={addCreated} />}
      </Sheet>

      <DishDescriber
        open={describing}
        hideNumbers={!!me?.profile?.safety?.hideNumbers}
        onClose={() => setDescribing(false)}
        onCreated={(f) => {
          addCreated(f);
          setDescribing(false);
        }}
        onUseExisting={(f) => void setStatus(f, 'keep', `Added ${f.name}`)}
        onAdvanced={() => openAdd('recipe')}
      />

      <Sheet open={addOpen} onClose={() => { setAddOpen(false); setChoosing(null); }} title={choosing ? 'How do you eat it?' : 'Add to your pantry'} size="lg">
        {!choosing && (
        <div className="tabs" role="tablist" aria-label="Ways to add">
          {(
            [
              ['search', 'Search'],
              ['combo', 'Combo'],
              ['barcode', 'Scan'],
              ['recipe', 'Recipe'],
              ['custom', 'Label'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab-btn ${tab === k ? 'is-on' : ''}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        )}
        {choosing ? (
          <EatItFor
            food={choosing}
            defaultTypes={choosing.role === 'snack' ? ['snack'] : ['lunch', 'dinner']}
            hideNumbers={!!me?.profile?.safety?.hideNumbers}
            onBack={() => setChoosing(null)}
            onDone={(f) => {
              setChoosing(null);
              addCreated(f);
            }}
          />
        ) : (
        <div role="tabpanel" className="tabpanel">
          {tab === 'search' && (
            <div className="stack">
              <FoodSearch
                autoFocus
                placeholder="Search meals and snacks, e.g. pad thai"
                kind="plannable"
                browse
                pickedIds={keptIds}
                filter={(f) => isMealFood(f) || f.role === 'snack'}
                onPick={(f) => (needsEatItFor(f) ? setChoosing(f) : setStatus(f, 'keep', `Added ${f.name}`))}
              />
              <button type="button" className="link-btn" onClick={() => { setAddOpen(false); setDescribing(true); }}>
                <Icon name="sparkle" size={16} /> Not here? Describe a dish you make
              </button>
            </div>
          )}
          {tab === 'barcode' && (
            <BarcodeLookup
              primary={{
                label: 'Keep in my pantry',
                disabled: (f) => keptIds.has(f.id),
                onClick: (f) => (needsEatItFor(f) ? setChoosing(f) : void setStatus(f, 'keep', `Added ${f.name}`)),
              }}
              secondary={{ label: 'Log it now', onClick: (f, portion) => void logNow(f, portion) }}
              onCreated={addCreated}
            />
          )}
          {tab === 'combo' && <ComboBuilder defaultTypes={['breakfast']} onSaved={addCreated} />}
          {tab === 'recipe' && <RecipeForm onSaved={addCreated} />}
          {tab === 'custom' && <CustomFoodForm onCreated={addCreated} />}
        </div>
        )}
      </Sheet>
    </div>
  );
}


