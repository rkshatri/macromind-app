import { useState } from 'react';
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

type Tab = 'search' | 'combo' | 'scan' | 'label';

/**
 * Onboarding's "Add your own": find any food (including brands), scan it, copy it off the label,
 * or describe a home-cooked dish.
 */
export function AddOwnSheet({
  open, onClose, defaultTypes, hideNumbers, onAdded, onDescribe,
}: {
  open: boolean;
  onClose: () => void;
  defaultTypes: MealType[];
  hideNumbers?: boolean;
  onAdded: (f: Food) => void;
  onDescribe: () => void;
}) {
  const [tab, setTab] = useState<Tab>('search');
  const [choosing, setChoosing] = useState<Food | null>(null);
  const close = () => {
    setChoosing(null);
    setTab('search');
    onClose();
  };
  const done = (f: Food) => {
    onAdded(f);
    close();
  };
  const pick = (f: Food) => (needsEatItFor(f) ? setChoosing(f) : done(f));
  const snack = defaultTypes.includes('snack');
  return (
    <Sheet open={open} onClose={close} title={choosing ? 'How do you eat it?' : snack ? 'Add a snack' : 'Add your own'} size="lg">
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
                <FoodSearch autoFocus placeholder="Search, e.g. Kodiak oatmeal or pad thai" onPick={pick} />
                <p className="hint">Brands show under “Packaged foods”. Eat a few things together? Use <button type="button" className="link-btn inline" onClick={() => setTab('combo')}>Combo</button>.</p>
              </>
            )}
            {tab === 'combo' && <ComboBuilder defaultTypes={defaultTypes} onSaved={done} />}
            {tab === 'scan' && (
              <BarcodeLookup
                primary={{ label: 'Use this', onClick: (f) => setChoosing(f) }}
                onCreated={done}
              />
            )}
            {tab === 'label' && <CustomFoodForm defaultTypes={defaultTypes} onCreated={done} />}
            <button type="button" className="link-btn" onClick={() => { close(); onDescribe(); }}>
              <Icon name="sparkle" size={16} /> Something you cook? Describe it and we’ll work out the numbers
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
