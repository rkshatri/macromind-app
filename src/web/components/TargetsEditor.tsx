import { useState } from 'react';
import type { Profile, Targets } from '../../shared/types';
import { fmt0 } from '../lib/format';

export function TargetTiles({ t }: { t: Targets }) {
  return (
    <dl className="tiles">
      <div className="tile tile-kcal">
        <dt>Calories</dt>
        <dd>
          {fmt0(t.kcal)}
          <span className="unit"> kcal</span>
        </dd>
      </div>
      <div className="tile">
        <dt>
          <span className="dot dot-protein" aria-hidden="true" />
          Protein
        </dt>
        <dd>
          {fmt0(t.protein)}
          <span className="unit"> g</span>
        </dd>
      </div>
      <div className="tile">
        <dt>
          <span className="dot dot-carbs" aria-hidden="true" />
          Carbs
        </dt>
        <dd>
          {fmt0(t.carbs)}
          <span className="unit"> g</span>
        </dd>
      </div>
      <div className="tile">
        <dt>
          <span className="dot dot-fat" aria-hidden="true" />
          Fat
        </dt>
        <dd>
          {fmt0(t.fat)}
          <span className="unit"> g</span>
        </dd>
      </div>
    </dl>
  );
}

export function TargetsExplainer({ profile }: { profile: Profile }) {
  const goalText =
    profile.goal === 'lose' ? 'minus a steady deficit for your chosen pace' : profile.goal === 'gain' ? 'plus a small surplus for lean gain' : 'to hold your weight steady';
  return (
    <p className="muted small">
      {profile.targetsMode === 'manual' ? (
        <>You set these targets yourself. Your estimated daily burn is about {fmt0(profile.adaptiveTdee ?? profile.formulaTdee)} kcal.</>
      ) : profile.adaptiveTdee ? (
        <>
          Based on your real expenditure of about <strong>{fmt0(profile.adaptiveTdee)} kcal/day</strong>, learned from your logs and weigh-ins, {goalText}.
          Protein is set high to protect muscle.
        </>
      ) : (
        <>
          Based on the Mifflin-St Jeor formula and your activity level (about <strong>{fmt0(profile.formulaTdee)} kcal/day</strong>), {goalText}. Protein is
          set high to protect muscle and keep you full. MacroMind will adjust this as it learns your real expenditure from your logs and weigh-ins.
        </>
      )}
    </p>
  );
}

function Num({ label, value, onChange, suffix }: { label: string; value: number; onChange: (n: number) => void; suffix: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="input-suffix">
        <input className="input" type="number" inputMode="numeric" min={0} value={Number.isFinite(value) ? value : ''} onChange={(e) => onChange(parseFloat(e.target.value))} />
        <span className="suffix">{suffix}</span>
      </span>
    </label>
  );
}

export function ManualTargetsForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: Targets;
  busy?: boolean;
  onSave: (t: Targets) => void;
  onCancel: () => void;
}) {
  const [t, setT] = useState<Targets>({
    kcal: Math.round(initial.kcal),
    protein: Math.round(initial.protein),
    carbs: Math.round(initial.carbs),
    fat: Math.round(initial.fat),
  });
  const fromMacros = (t.protein || 0) * 4 + (t.carbs || 0) * 4 + (t.fat || 0) * 9;
  const valid = [t.kcal, t.protein, t.carbs, t.fat].every((v) => Number.isFinite(v) && v >= 0) && t.kcal >= 800 && t.kcal <= 6000;
  const mismatch = Math.abs(fromMacros - t.kcal) > Math.max(50, t.kcal * 0.05);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave(t);
      }}
    >
      <div className="grid-2">
        <Num label="Calories" suffix="kcal" value={t.kcal} onChange={(kcal) => setT({ ...t, kcal })} />
        <Num label="Protein" suffix="g" value={t.protein} onChange={(protein) => setT({ ...t, protein })} />
        <Num label="Carbs" suffix="g" value={t.carbs} onChange={(carbs) => setT({ ...t, carbs })} />
        <Num label="Fat" suffix="g" value={t.fat} onChange={(fat) => setT({ ...t, fat })} />
      </div>
      <p className={`small ${mismatch ? 'warn-text' : 'muted'}`} aria-live="polite">
        Your macros add up to {fmt0(fromMacros)} kcal.
        {mismatch && (
          <>
            {' '}
            <button type="button" className="link-btn" onClick={() => setT({ ...t, kcal: Math.round(fromMacros) })}>
              Use {fmt0(fromMacros)} kcal
            </button>
          </>
        )}
      </p>
      {!valid && <p className="small warn-text">Calories should be between 800 and 6,000.</p>}
      <div className="row gap-sm end">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
          {busy ? 'Saving…' : 'Save targets'}
        </button>
      </div>
    </form>
  );
}
