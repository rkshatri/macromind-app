import { useEffect, useId, useState } from 'react';
import type { Food } from '../../shared/types';
import { api, isAbort } from '../api';
import { useDebounced } from '../hooks/misc';
import { useAllergies, useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { ALLERGEN_SHORT, allergenConflict, fmt0 } from '../lib/format';
import { Icon } from './Icon';
import { Skel } from './Skeleton';

/** Catalog/web food search with a "+" per result. */
export function FoodSearch({
  onPick,
  pickedIds,
  placeholder = 'Search foods, e.g. greek yogurt',
  autoFocus,
  filter,
}: {
  onPick: (food: Food) => void | Promise<void>;
  pickedIds?: Set<string>;
  placeholder?: string;
  autoFocus?: boolean;
  filter?: (f: Food) => boolean;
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
      .searchFoods(dq, ctl.signal)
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

/** Source attribution + allergy warnings for a food. Renders nothing when there's nothing to say. */
export function FoodBadges({ food }: { food: Pick<Food, 'source' | 'allergens'> }) {
  const allergies = useAllergies();
  const conflict = allergenConflict(food, allergies);
  if (!conflict && food.source !== 'openfoodfacts' && food.source !== 'ai') return null;
  return (
    <span className="food-badges">
      {conflict === 'unknown' && <span className="badge badge-warn">Allergens unknown</span>}
      {Array.isArray(conflict) && <span className="badge badge-danger">Contains: {conflict.map((a) => ALLERGEN_SHORT[a]).join(', ')}</span>}
      {food.source === 'openfoodfacts' && <span className="src-tag">Open Food Facts</span>}
      {food.source === 'ai' && <span className="src-tag">AI estimate</span>}
    </span>
  );
}

export function FoodRow({ food, action, sub }: { food: Food; action?: React.ReactNode; sub?: React.ReactNode }) {
  const hide = useHideNumbers();
  return (
    <li className="food-row">
      <div className="fr-text">
        <span className="fr-name">
          {food.name}
          {food.brand && <span className="muted"> · {food.brand}</span>}
        </span>
        <span className="fr-sub muted">
          {food.serving}
          {!hide && ` · ${fmt0(food.kcal)} kcal · P ${fmt0(food.protein)} · C ${fmt0(food.carbs)} · F ${fmt0(food.fat)}`}
          {sub}
        </span>
        <FoodBadges food={food} />
      </div>
      {action}
    </li>
  );
}
