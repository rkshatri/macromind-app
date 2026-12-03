import { useEffect, useState } from 'react';
import type { Food } from '../../shared/types';
import { api } from '../api';
import { useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { clamp, fmt0 } from '../lib/format';
import { BarcodeScanner } from './BarcodeScanner';
import { CustomFoodForm } from './CustomFoodForm';
import { FoodRow } from './FoodSearch';
import { Icon } from './Icon';
import { Stepper } from './Stepper';

export interface FoundAction {
  label: string;
  onClick: (food: Food, portion: number) => void;
  disabled?: (food: Food) => boolean;
}

/** Scan (camera) or type a barcode, look it up, and act on the result. Manual entry is always available. */
export function BarcodeLookup({
  primary,
  secondary,
  onCreated,
  autoScan,
}: {
  primary: FoundAction;
  secondary?: FoundAction;
  onCreated: (f: Food) => void;
  autoScan?: boolean;
}) {
  const toast = useToast();
  const hide = useHideNumbers();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<{ code: string; food: Food | null } | null>(null);
  const [portion, setPortion] = useState(1);
  const valid = /^\d{8,14}$/.test(code);

  useEffect(() => {
    if (autoScan) setScanning(true);
  }, [autoScan]);

  async function lookup(c: string) {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.barcode(c);
      setResult({ code: c, food: r.food });
      setPortion(r.food ? clamp(1, r.food.portion?.min ?? 0.25, r.food.portion?.max ?? 10) : 1);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const food = result?.food;
  const cfg = food?.portion ?? { min: 0.25, max: 10, step: 0.25 };

  return (
    <div className="stack">
      <button type="button" className="btn btn-secondary btn-lg" onClick={() => setScanning(true)}>
        <Icon name="barcode" /> Scan with camera
      </button>
      <form
        className="row gap-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void lookup(code);
        }}
      >
        <label className="sr-only" htmlFor="barcode-digits">
          Barcode number
        </label>
        <input
          id="barcode-digits"
          className="input mono grow"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          placeholder="Or type the digits"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 14))}
        />
        <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
          {busy ? 'Looking…' : 'Look up'}
        </button>
      </form>

      {busy && <p className="muted small">Looking up {code}…</p>}

      {result && food && (
        <div className="card stack-sm">
          <ul className="food-list">
            <FoodRow food={food} />
          </ul>
          <div className="row between wrap gap-sm">
            <Stepper label={`portion of ${food.name}`} value={portion} min={cfg.min} max={cfg.max} step={cfg.step} onChange={setPortion} />
            {!hide && <span className="muted small">{fmt0(food.kcal * portion)} kcal</span>}
          </div>
          <div className="row gap-sm wrap">
            <button type="button" className="btn btn-primary grow" disabled={primary.disabled?.(food)} onClick={() => primary.onClick(food, portion)}>
              {primary.label}
            </button>
            {secondary && (
              <button type="button" className="btn btn-ghost grow" disabled={secondary.disabled?.(food)} onClick={() => secondary.onClick(food, portion)}>
                {secondary.label}
              </button>
            )}
          </div>
        </div>
      )}

      {result && !food && (
        <div className="stack">
          <div className="callout">
            <Icon name="info" />
            <p>
              <strong>Not in the database yet.</strong> Add it once from the label and every future scan will find it.
            </p>
          </div>
          <CustomFoodForm key={result.code} barcode={result.code} onCreated={onCreated} />
        </div>
      )}

      {scanning && (
        <BarcodeScanner
          onClose={() => setScanning(false)}
          onDetected={(c) => {
            setScanning(false);
            setCode(c);
            void lookup(c);
          }}
        />
      )}
    </div>
  );
}
