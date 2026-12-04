import { useEffect, useId, useState } from 'react';
import type { DataQuality, Food } from '../../shared/types';
import { api, isAbort } from '../api';
import { useDebounced } from '../hooks/misc';
import { useAllergies, useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { ALLERGEN_SHORT, allergenConflict, fmt0, nutrientRows, portionServing, QUALITY_HINT, QUALITY_LABEL } from '../lib/format';
import { Icon } from './Icon';
import { Skel } from './Skeleton';

type ShelfKey = 'breakfast' | 'main' | 'snack';
const SHELVES: [ShelfKey, string][] = [['breakfast', 'Breakfast'], ['main', 'Lunch & dinner'], ['snack', 'Snacks']];
const FILTER_LABEL: Record<string, string> = {
  quick: 'Quick (10 min or less)', american: 'American', mexican: 'Mexican', italian: 'Italian', asian: 'Asian', indian: 'Indian',
  mediterranean: 'Mediterranean', 'middle-eastern': 'Middle Eastern', 'breakfast-classic': 'Classics', other: 'Something different',
  protein: 'High protein', fruit: 'Fruit & veggies', drink: 'Drinks', baked: 'Bars & baked', nuts: 'Nuts & seeds',
};
const isMealOrSnack = (f: Food) => f.role === 'meal' || f.role === 'snack' || (f.role === 'main' && f.category === 'meal');

/**
 * Find a food: browse by shelf and cuisine before typing, see recent foods first, and search forgivingly.
 * Results are grouped: your foods, meals & snacks, other foods, and packaged foods (brands).
 */
export function FoodSearch({
  onPick,
  pickedIds,
  placeholder = 'Search foods, e.g. greek yogurt',
  autoFocus,
  filter,
  kind,
  browse = false,
}: {
  onPick: (food: Food) => void | Promise<void>;
  pickedIds?: Set<string>;
  placeholder?: string;
  autoFocus?: boolean;
  filter?: (f: Food) => boolean;
  /** 'plannable': only whole meals and snacks (what the planner can suggest). */
  kind?: 'plannable';
  /** Show recent foods and browse shelves while the search box is empty. */
  browse?: boolean;
}) {
  const toast = useToast();
  const id = useId();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 250);
  const [results, setResults] = useState<Food[] | null>(null);
  const [packaged, setPackaged] = useState<Food[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [packagedLoading, setPackagedLoading] = useState(false);
  const keep = (list: Food[]) => (filter ? list.filter(filter) : list);

  useEffect(() => {
    setPackaged(null);
    if (dq.length < 2) {
      setResults(null);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    api
      .searchFoods(dq, ctl.signal, kind)
      .then((r) => setResults(keep(r.foods)))
      .catch((e) => {
        if (!isAbort(e)) toast.error(e);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    if (dq.length >= 3) {
      setPackagedLoading(true);
      api
        .packagedFoods(dq, ctl.signal)
        .then((r) => setPackaged(keep(r.foods)))
        .catch(() => setPackaged([]))
        .finally(() => {
          if (!ctl.signal.aborted) setPackagedLoading(false);
        });
    }
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);

  const action = (f: Food) =>
    pickedIds?.has(f.id) ? (
      <span className="added" aria-label="Added">
        <Icon name="check" size={18} />
      </span>
    ) : (
      <button type="button" className="icon-btn icon-btn-accent" aria-label={`Add ${f.name}`} onClick={() => onPick(f)}>
        <Icon name="plus" />
      </button>
    );
  const list = (foods: Food[], label: string) => (
    <ul className="food-list" aria-label={label}>
      {foods.map((f) => (
        <FoodRow key={f.id} food={f} action={action(f)} />
      ))}
    </ul>
  );

  // Group results so it's obvious where each one comes from.
  const local = results ?? [];
  const mine = local.filter((f) => f.source === 'user' || f.source === 'recipe' || f.source === 'ai');
  const meals = local.filter((f) => f.source === 'catalog' && isMealOrSnack(f));
  const other = local.filter((f) => f.source === 'catalog' && !isMealOrSnack(f));
  const seen = new Set(local.map((f) => f.id));
  const brands = [...local.filter((f) => f.source === 'openfoodfacts'), ...(packaged ?? []).filter((f) => !seen.has(f.id))].slice(0, 10);
  const searching = dq.length >= 2;
  // Typed a brand name ("kodiak oatmeal")? Then packaged foods are what they want: show them first.
  const qWords = dq.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  const brandFirst = brands.some((f) => f.brand && qWords.some((w) => f.brand!.toLowerCase().includes(w)));
  const brandSection = (brands.length > 0 || packagedLoading) && (
    <section>
      <h3 className="search-group-title">Packaged foods</h3>
      {brands.length > 0 && list(brands, 'Packaged foods')}
      {packagedLoading && <p className="empty-inline">Looking up brands…</p>}
    </section>
  );
  const nothing = searching && !loading && results && !local.length && !packagedLoading && !brands.length;

  return (
    <div className="food-search">
      <label htmlFor={id} className="sr-only">
        Search foods
      </label>
      <div className="search-box">
        <Icon name="search" size={18} />
        <input
          id={id}
          className="input"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint="search"
        />
      </div>
      {!searching && browse && <Browse kind={kind} keep={keep} list={list} />}
      {searching && loading && !results && (
        <div className="stack-sm" aria-hidden="true">
          <Skel h={44} />
          <Skel h={44} />
          <Skel h={44} />
        </div>
      )}
      {searching && results && (
        <div className={`search-groups ${loading ? 'is-stale' : ''}`} aria-busy={loading}>
          {brandFirst && brandSection}
          {mine.length > 0 && (
            <section>
              <h3 className="search-group-title">Your foods</h3>
              {list(mine, 'Your foods')}
            </section>
          )}
          {meals.length > 0 && (
            <section>
              <h3 className="search-group-title">Meals &amp; snacks</h3>
              {list(meals, 'Meals and snacks')}
            </section>
          )}
          {other.length > 0 && (
            <section>
              <h3 className="search-group-title">Foods</h3>
              {list(other, 'Foods')}
            </section>
          )}
          {!brandFirst && brandSection}
          {nothing && <p className="empty-inline">No matches for “{dq}”. Try a simpler word, or add it as your own food.</p>}
        </div>
      )}
    </div>
  );
}

/** Before typing: what you had recently, then shelves to browse. */
function Browse({ kind, keep, list }: { kind?: 'plannable'; keep: (l: Food[]) => Food[]; list: (foods: Food[], label: string) => React.ReactNode }) {
  const [recent, setRecent] = useState<Food[] | null>(null);
  const [shelf, setShelf] = useState<ShelfKey>(() => {
    const h = new Date().getHours();
    return h < 11 ? 'breakfast' : h >= 14 && h < 17 ? 'snack' : 'main';
  });
  const [chip, setChip] = useState<string | null>(null);
  const [page, setPage] = useState<{ foods: Food[]; total: number; filters: string[] } | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.recentFoods(kind).then((r) => setRecent(keep(r.foods).slice(0, 6))).catch(() => setRecent([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let live = true;
    // Keep the old list on screen while the next one loads, so the sheet doesn't jump.
    setBusy(true);
    api
      .browseFoods(shelf, chip)
      .then((r) => live && setPage({ ...r, foods: keep(r.foods) }))
      .catch(() => live && setPage({ foods: [], total: 0, filters: [] }))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelf, chip]);

  async function loadMore() {
    if (!page) return;
    setMore(true);
    try {
      const r = await api.browseFoods(shelf, chip, page.foods.length);
      setPage({ ...page, foods: [...page.foods, ...keep(r.foods)] });
    } finally {
      setMore(false);
    }
  }

  return (
    <div className="browse stack-sm">
      {recent && recent.length > 0 && (
        <section>
          <h3 className="search-group-title">Recent</h3>
          {list(recent, 'Recent foods')}
        </section>
      )}
      <div className="tabs browse-tabs" role="tablist" aria-label="Browse">
        {SHELVES.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={shelf === k} className={`tab-btn ${shelf === k ? 'is-on' : ''}`} onClick={() => { setShelf(k); setChip(null); }}>
            {label}
          </button>
        ))}
      </div>
      {page && page.filters.length > 0 && (
        <div className="chips browse-chips" role="group" aria-label="Narrow it down">
          {page.filters.map((f) => (
            <button key={f} type="button" className={`chip ${chip === f ? 'is-on' : ''}`} aria-pressed={chip === f} onClick={() => setChip(chip === f ? null : f)}>
              {FILTER_LABEL[f] ?? f}
            </button>
          ))}
        </div>
      )}
      {!page ? (
        <div className="stack-sm" aria-hidden="true">
          <Skel h={44} />
          <Skel h={44} />
        </div>
      ) : (
        <div className={`stack-sm ${busy ? 'is-stale' : ''}`} aria-busy={busy}>
          {list(page.foods, SHELVES.find(([k]) => k === shelf)![1])}
          {page.foods.length < page.total && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore} disabled={more}>
              {more ? 'Loading…' : `Show more (${page.total - page.foods.length})`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Only rough numbers get a label; everything else is good enough for everyday planning (details in the info sheet). */
export function QualityChip({ quality }: { quality: DataQuality; standardMeal?: boolean }) {
  if (quality !== 'ai_estimate') return null;
  return (
    <span className={`q-chip q-${quality}`} title={QUALITY_HINT[quality]}>
      {QUALITY_LABEL[quality]}
    </span>
  );
}

/** Allergy warnings, plus a note when the numbers are only a rough estimate. */
export function FoodBadges({ food }: { food: Pick<Food, 'source' | 'allergens' | 'quality'> & { role?: Food['role'] } }) {
  const allergies = useAllergies();
  const conflict = allergenConflict(food, allergies);
  const rough = food.quality === 'ai_estimate' || food.source === 'ai';
  if (!conflict && !rough) return null;
  return (
    <span className="food-badges">
      {conflict === 'unknown' && <span className="badge badge-warn">Allergens unknown</span>}
      {Array.isArray(conflict) && <span className="badge badge-danger">Contains: {conflict.map((a) => ALLERGEN_SHORT[a]).join(', ')}</span>}
      {rough && <QualityChip quality="ai_estimate" />}
    </span>
  );
}

/** Expanded detail: extra nutrients, allergens, recipe and data source. */
export function FoodDetail({ food }: { food: Food }) {
  const hide = useHideNumbers();
  const rows = hide ? [] : nutrientRows(food);
  return (
    <div className="food-detail">
      {rows.length > 0 && (
        <dl className="nutrients">
          {rows.map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {food.recipe && (
        <p className="small">
          <strong>Makes {food.recipe.servings} {food.recipe.servings === 1 ? 'serving' : 'servings'}</strong>
          {food.recipe.cookedGrams ? ` · ${fmt0(food.recipe.cookedGrams)} g cooked` : ''}:{' '}
          <span className="muted">{food.recipe.ingredients.map((i) => `${portionServing(i.portion, i.serving)} ${i.name}`).join(', ')}</span>
        </p>
      )}
      <p className="small muted">
        {food.allergens == null
          ? 'Allergens: unknown. Check the label.'
          : food.allergens.length
            ? `Contains: ${food.allergens.map((a) => ALLERGEN_SHORT[a]).join(', ')}.`
            : 'No major allergens listed.'}
      </p>
      {food.quality && <p className="small muted">{QUALITY_HINT[food.quality]}{food.usda ? ` (${food.usda})` : ''}</p>}
    </div>
  );
}

const hasDetail = (f: Food) => !!(f.nutrients || f.fiber != null || f.recipe || f.quality || f.allergens !== undefined);

export function FoodRow({ food, action, sub }: { food: Food; action?: React.ReactNode; sub?: React.ReactNode }) {
  const hide = useHideNumbers();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const expandable = hasDetail(food);
  const text = (
    <>
      <span className="fr-name">
        {food.name}
        {food.brand && <span className="muted"> · {food.brand}</span>}
      </span>
      <span className="fr-sub muted">
        {food.serving}
        {!hide && ` · ${fmt0(food.kcal)} kcal · P ${fmt0(food.protein)} · C ${fmt0(food.carbs)} · F ${fmt0(food.fat)}`}
        {sub}
      </span>
    </>
  );
  return (
    <li className={`food-row ${open ? 'is-open' : ''}`}>
      <div className="fr-main">
        <div className="fr-text">
          {expandable ? (
            <button type="button" className="fr-toggle" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((o) => !o)}>
              {text}
            </button>
          ) : (
            text
          )}
          <FoodBadges food={food} />
        </div>
        {action}
      </div>
      {open && (
        <div id={detailId}>
          <FoodDetail food={food} />
        </div>
      )}
    </li>
  );
}
