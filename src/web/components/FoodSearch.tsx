import { useEffect, useId, useState } from 'react';
import type { DataQuality, Food } from '../../shared/types';
import { api, isAbort } from '../api';
import { useDebounced } from '../hooks/misc';
import { useAllergies, useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { ALLERGEN_SHORT, allergenConflict, fmt0, nutrientRows, portionServing, QUALITY_HINT, QUALITY_LABEL } from '../lib/format';
import { Icon } from './Icon';
import { Skel } from './Skeleton';

/** Catalog/web food search with a "+" per result. */
export function FoodSearch({
  onPick,
  pickedIds,
  placeholder = 'Search foods, e.g. greek yogurt',
  autoFocus,
  filter,
  kind,
}: {
  onPick: (food: Food) => void | Promise<void>;
  pickedIds?: Set<string>;
  placeholder?: string;
  autoFocus?: boolean;
  filter?: (f: Food) => boolean;
  /** 'plannable': only whole meals and snacks (what the planner can suggest). */
  kind?: 'plannable';
}) {
  const toast = useToast();
  const id = useId();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const [results, setResults] = useState<Food[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (dq.length < 2) {
      setResults(null);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    api
      .searchFoods(dq, ctl.signal, kind)
      .then((r) => setResults(filter ? r.foods.filter(filter) : r.foods))
      .catch((e) => {
        if (!isAbort(e)) toast.error(e);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);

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
      {loading && (
        <div className="stack-sm" aria-hidden="true">
          <Skel h={44} />
          <Skel h={44} />
          <Skel h={44} />
        </div>
      )}
      {!loading && results && results.length === 0 && <p className="empty-inline">No matches for “{dq}”. Try a simpler word, or add it as a custom food.</p>}
      {!loading && results && results.length > 0 && (
        <ul className="food-list" aria-label="Search results">
          {results.map((f) => (
            <FoodRow
              key={f.id}
              food={f}
              action={
                pickedIds?.has(f.id) ? (
                  <span className="added" aria-label="Added">
                    <Icon name="check" size={18} />
                  </span>
                ) : (
                  <button type="button" className="icon-btn icon-btn-accent" aria-label={`Add ${f.name}`} onClick={() => onPick(f)}>
                    <Icon name="plus" />
                  </button>
                )
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function QualityChip({ quality, standardMeal }: { quality: DataQuality; standardMeal?: boolean }) {
  if (standardMeal)
    return (
      <span className="q-chip q-reference" title="A typical home recipe, added up from USDA-checked ingredients. Yours may differ a little.">
        Standard recipe
      </span>
    );
  return (
    <span className={`q-chip q-${quality}`} title={QUALITY_HINT[quality]}>
      {quality === 'usda_verified' && <Icon name="check" size={12} />}
      {QUALITY_LABEL[quality]}
    </span>
  );
}

/** Data quality, source attribution and allergy warnings for a food. */
export function FoodBadges({ food }: { food: Pick<Food, 'source' | 'allergens' | 'quality'> & { role?: Food['role'] } }) {
  const allergies = useAllergies();
  const conflict = allergenConflict(food, allergies);
  const aiTag = food.source === 'ai' && food.quality !== 'ai_estimate';
  if (!conflict && !food.quality && food.source !== 'openfoodfacts' && !aiTag) return null;
  return (
    <span className="food-badges">
      {conflict === 'unknown' && <span className="badge badge-warn">Allergens unknown</span>}
      {Array.isArray(conflict) && <span className="badge badge-danger">Contains: {conflict.map((a) => ALLERGEN_SHORT[a]).join(', ')}</span>}
      {food.quality && <QualityChip quality={food.quality} standardMeal={food.source === 'catalog' && food.role === 'meal'} />}
      {food.source === 'openfoodfacts' && <span className="src-tag">Open Food Facts</span>}
      {aiTag && <span className="src-tag">AI estimate</span>}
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
