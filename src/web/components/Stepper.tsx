import { clamp, portionLabel, roundStep } from '../lib/format';
import { Icon } from './Icon';

/** Portion stepper: − value + with 44px targets. */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 10,
  step = 0.25,
  label,
  format = portionLabel,
  size = 'md',
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  format?: (v: number) => string;
  size?: 'sm' | 'md';
}) {
  const set = (v: number) => onChange(clamp(roundStep(v, step), min, max));
  return (
    <div className={`stepper stepper-${size}`} role="group" aria-label={label}>
      <button type="button" className="stepper-btn" aria-label={`Less ${label}`} disabled={value <= min} onClick={() => set(value - step)}>
        <Icon name="minus" size={18} />
      </button>
      <output className="stepper-val" aria-live="polite">
        {format(value)}
        {format === portionLabel ? '×' : ''}
      </output>
      <button type="button" className="stepper-btn" aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + step)}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}
