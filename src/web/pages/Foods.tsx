import { useEffect, useMemo, useState } from 'react';
import type { Food, MyFood } from '../../shared/types';
import { api } from '../api';
import { BarcodeLookup } from '../components/BarcodeLookup';
import { CustomFoodForm } from '../components/CustomFoodForm';
import { RecipeForm } from '../components/RecipeForm';
import { FoodRow, FoodSearch } from '../components/FoodSearch';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { PageHeader } from '../components/PageHeader';
import { Sheet } from '../components/Sheet';
import { CardSkeleton } from '../components/Skeleton';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { useTitle } from '../hooks/useTitle';
import { CATEGORY_LABEL, groupByCategory, localDate, nowHM } from '../lib/format';

type Tab = 'search' | 'barcode' | 'recipe' | 'custom';

export default function Foods() {
  useTitle('My foods');
  const toast = useToast();
  const { me, setMe } = useMe();
  const [foods, setFoods] = useState<MyFood[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('search');
  const [editRecipe, setEditRecipe] = useState<Food | null>(null);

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
        sub={foods ? `${kept.length} foods on the shelves. We only cook with these.` : 'Foods you keep'}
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

          {!q && groups.length > 1 && <PantryShelves groups={groups} />}

          {groups.map(([cat, list]) => (
            <section key={cat} id={`shelf-${cat}`} className={`card card-list shelf shelf-${cat}`} aria-labelledby={`cat-${cat}`}>
              <h2 id={`cat-${cat}`} className="group-title jar-label">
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
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('barcode')}>
              <Icon name="barcode" size={18} /> Scan barcode
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('recipe')}>
              <Icon name="foods" size={18} /> Recipe
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => openAdd('custom')}>
              <Icon name="edit" size={18} /> Custom food
            </button>
          </div>

          {banned.length > 0 && (
            <section className="card card-list" aria-labelledby="banned-title">
              <h2 id="banned-title" className="group-title jar-label">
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

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add food" size="lg">
        <div className="tabs" role="tablist" aria-label="Ways to add a food">
          {(
            [
              ['search', 'Search'],
              ['barcode', 'Barcode'],
              ['recipe', 'Recipe'],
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
            <BarcodeLookup
              primary={{
                label: 'Keep in my foods',
                disabled: (f) => keptIds.has(f.id),
                onClick: (f) => void setStatus(f, 'keep', `Added ${f.name}`),
              }}
              secondary={{ label: 'Log it now', onClick: (f, portion) => void logNow(f, portion) }}
              onCreated={addCreated}
            />
          )}
          {tab === 'recipe' && <RecipeForm onSaved={addCreated} />}
          {tab === 'custom' && <CustomFoodForm onCreated={addCreated} />}
        </div>
      </Sheet>
    </div>
  );
}


/** A glance at the pantry: one jar per shelf, filled by how many foods it holds. Tap to jump. */
function PantryShelves({ groups }: { groups: [string, unknown[]][] }) {
  const max = Math.max(...groups.map(([, l]) => l.length), 1);
  const rows: [string, unknown[]][][] = [];
  const perRow = Math.ceil(groups.length / Math.ceil(groups.length / 5));
  for (let i = 0; i < groups.length; i += perRow) rows.push(groups.slice(i, i + perRow));
  return (
    <nav className="pantry" aria-label="Pantry shelves">
      {rows.map((row, r) => (
        <div className="pantry-shelf" key={r} style={{ ['--n' as string]: perRow }}>
          {row.map(([cat, list]) => (
            <a key={cat} href={`#shelf-${cat}`} className={`jar jar-${cat}`} style={{ ['--fill' as string]: `${25 + (70 * list.length) / max}%` }}>
              <span className="jar-lid" aria-hidden="true" />
              <span className="jar-body" aria-hidden="true">
                <span className="jar-contents" />
                <span className="jar-count">{list.length}</span>
              </span>
              <span className="jar-name">{CATEGORY_LABEL[cat as keyof typeof CATEGORY_LABEL].split(/[,&]/)[0].trim()}</span>
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}
