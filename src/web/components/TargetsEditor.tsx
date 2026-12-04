import { useState } from 'react';
import type { Profile, Targets } from '../../shared/types';
import { fmt0 } from '../lib/format';
import { Icon } from './Icon';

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

/** The calorie target already includes the deficit, so a little over is still a losing day. */
export function BufferNote({ profile }: { profile: Profile }) {
  if ((profile.effectiveGoal ?? profile.goal) !== 'lose') return null;
  const burn = profile.adaptiveTdee ?? profile.formulaTdee;
  const deficit = Math.round((burn - profile.targets.kcal) / 10) * 10;
  if (deficit < 100) return null;
  return (
    <p className="buffer-note small">
      Your calorie target already has a deficit built in: about {fmt0(deficit)} kcal below what you burn. Going 100 or so over on a day still
      keeps you losing. It’s your weekly average that counts.
    </p>
  );
}

export function TargetsExplainer({ profile }: { profile: Profile }) {
  const goalText =
    (profile.effectiveGoal ?? profile.goal) === 'lose' ? 'minus a steady deficit for your chosen pace' : (profile.effectiveGoal ?? profile.goal) === 'gain' ? 'plus a small surplus for lean gain' : 'to hold your weight steady';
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

const GOAL_NAME: Record<Profile['goal'], string> = { lose: 'losing weight', maintain: 'maintaining', gain: 'gaining weight' };

/** Calm explanation of any safety adjustment the server made to the user's plan. */
export function SafetyCallout({ profile }: { profile: Profile }) {
  const s = profile.safety;
  if (!s) return null;
  const overridden = profile.effectiveGoal !== profile.goal;
  const ed = !!profile.health?.eatingDisorder;
  if (!s.notes.length && !s.seeClinician && !overridden && !ed) return null;
  return (
    <aside className="callout" aria-label="About your plan">
      <Icon name="info" />
      <div className="stack-sm">
        {overridden && (
          <p>
            You asked for {GOAL_NAME[profile.goal]}. Based on your health answers, we’ve set your plan to <strong>maintain</strong> for now, so you get
            steady, regular meals without a deficit or surplus.
          </p>
        )}
        {s.notes.map((n, i) => (
          <p key={i}>{n}</p>
        ))}
        {s.seeClinician && <p>MacroMind isn’t medical advice. Please check these targets with your doctor or a registered dietitian.</p>}
        {ed && <p>If food or body image feels hard right now, you deserve support. A doctor or an eating-disorder helpline can help.</p>}
      </div>
    </aside>
  );
}

/** Targets tiles, or a gentle note when numbers are hidden. */
export function TargetsOrHidden({ profile }: { profile: Profile }) {
  if (profile.safety?.hideNumbers)
    return (
      <p className="subcard muted small">
        Numbers are hidden. MacroMind still balances your meals in the background; you’ll just see foods and portions. You can change this in Settings.
      </p>
    );
  return (
    <>
      <TargetTiles t={profile.targets} />
      <BufferNote profile={profile} />
      <TargetsExplainer profile={profile} />
    </>
  );
}
