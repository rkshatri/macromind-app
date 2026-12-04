import { useEffect, useState } from 'react';
import type { Food, MealType } from '../../shared/types';
import { api } from '../api';
import { useToast } from '../hooks/useToast';
import { fmt0 } from '../lib/format';
import { BarcodeLookup } from './BarcodeLookup';
import { ComboBuilder } from './ComboBuilder';
import { CustomFoodForm } from './CustomFoodForm';
import { FoodSearch } from './FoodSearch';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { EatItForChips } from './EatItForChips';

/** Packaged foods and plain ingredients need to be told how they're eaten; our meals and snacks already know. */
export function needsEatItFor(f: Food): boolean {
  if (f.source === 'openfoodfacts') return true;
  return f.source === 'catalog' && f.role !== 'meal' && f.role !== 'snack';
}

/** Confirm a found food and say how you eat it, then keep your own copy. */
export function EatItFor({
  food, defaultTypes, hideNumbers, onDone, onBack,
}: { food: Food; defaultTypes: MealType[]; hideNumbers?: boolean; onDone: (f: Food) => void; onBack: () => void }) {
  const toast = useToast();
  const guess: MealType[] = food.role === 'snack' && !defaultTypes.some((t) => t !== 'snack') ? ['snack'] : defaultTypes;
  const [types, setTypes] = useState<MealType[]>(guess);
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try {
      const { food: mine } = await api.adoptFood(food.id, types);
      onDone(mine);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <div className="card eat-it-for">
        <p className="fr-name">
          {food.name}
          {food.brand && <span className="muted"> · {food.brand}</span>}
        </p>
        <p className="muted small">
          {food.serving}
          {!hideNumbers && ` · ${fmt0(food.kcal)} kcal · ${fmt0(food.protein)} g protein`}
        </p>
      </div>
      <EatItForChips value={types} onChange={setTypes} />
      <p className="hint">{types.includes('snack') ? 'We’ll plan it as a snack.' : 'We’ll plan it as a whole meal, and can scale it from half to a double serving.'}</p>
      <div className="row gap">
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back
        </button>
        <button type="button" className="btn btn-primary grow" onClick={add} disabled={busy || !types.length}>
          {busy ? 'Adding…' : 'Add it'}
        </button>
      </div>
    </div>
  );
}

export type AddTab = 'search' | 'combo' | 'scan' | 'label';

/**
 * The one "add a food" sheet, used in onboarding and the pantry: find any food (including brands),
 * put a few together as a combo, scan it, copy it off the label, or describe a home-cooked dish.
 */
export function AddOwnSheet({
  open, onClose, title, initialTab = 'search', defaultTypes, hideNumbers, onAdded, onPicked, pickedIds, onDescribe, onRecipe, onLogNow,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  initialTab?: AddTab;
  defaultTypes: MealType[];
  hideNumbers?: boolean;
  /** A new food was created (combo, label, packaged copy). The sheet closes. */
  onAdded: (f: Food) => void;
  /** An existing meal or snack was picked. Given this, the sheet stays open so you can pick several. */
  onPicked?: (f: Food) => void;
  pickedIds?: Set<string>;
  onDescribe: () => void;
  /** Offer the full batch-recipe builder. */
  onRecipe?: () => void;
  /** Offer "Log it now" after a scan. */
  onLogNow?: (f: Food, portion: number) => void;
}) {
  const [tab, setTab] = useState<AddTab>(initialTab);
  const [choosing, setChoosing] = useState<Food | null>(null);
  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);
  const close = () => {
    setChoosing(null);
    onClose();
  };
  const done = (f: Food) => {
    onAdded(f);
    close();
  };
  const pick = (f: Food) => (needsEatItFor(f) ? setChoosing(f) : onPicked ? onPicked(f) : done(f));
  const snack = defaultTypes.length > 0 && defaultTypes.every((t) => t === 'snack');
  return (
    <Sheet open={open} onClose={close} title={choosing ? 'How do you eat it?' : title ?? (snack ? 'Add a snack' : 'Add your own')} size="lg">
      {choosing ? (
        <EatItFor food={choosing} defaultTypes={defaultTypes} hideNumbers={hideNumbers} onDone={done} onBack={() => setChoosing(null)} />
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Ways to add">
            {(
              [
                ['search', 'Search'],
                ['combo', 'Combo'],
                ['scan', 'Scan'],
                ['label', 'Label'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab-btn ${tab === k ? 'is-on' : ''}`} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="tabpanel stack">
            {tab === 'search' && (
              <>
                <FoodSearch autoFocus browse placeholder="Search, e.g. Kodiak oatmeal or pad thai" pickedIds={pickedIds} onPick={pick} />
                <p className="hint">Brands show under “Packaged foods”. Eat a few things together? Use <button type="button" className="link-btn inline" onClick={() => setTab('combo')}>Combo</button>.</p>
              </>
            )}
            {tab === 'combo' && <ComboBuilder defaultTypes={defaultTypes} onSaved={done} />}
            {tab === 'scan' && (
              <BarcodeLookup
                primary={{ label: 'Use this', disabled: (f) => !!pickedIds?.has(f.id), onClick: (f) => setChoosing(f) }}
                secondary={onLogNow ? { label: 'Log it now', onClick: onLogNow } : undefined}
                onCreated={done}
              />
            )}
            {tab === 'label' && <CustomFoodForm defaultTypes={defaultTypes} onCreated={done} />}
            <div className="sheet-more">
              <button type="button" className="link-btn" onClick={() => { close(); onDescribe(); }}>
                <Icon name="sparkle" size={16} /> Something you cook? Describe it and we’ll work out the numbers
              </button>
              {onRecipe && (
                <button type="button" className="link-btn" onClick={() => { close(); onRecipe(); }}>
                  <Icon name="foods" size={16} /> Cooking a batch to split into servings? Build a recipe
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}
