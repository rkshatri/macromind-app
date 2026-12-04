import { useState } from 'react';
import type { Me, Shortfall, TopUpOption } from '../../shared/types';
import { api } from '../api';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { fmt0, formatTime, portionServing } from '../lib/format';
import { draftFromProfile, toProfileInput } from './ProfileForm';

const mealWord = (label: string) => label.split(' · ')[0].toLowerCase();

function addText(o: TopUpOption) {
  const bits = [`+${fmt0(o.add.kcal)} kcal`];
  if (o.add.protein >= 5) bits.push(`+${fmt0(o.add.protein)} g protein`);
  return bits.join(' · ');
}

/**
 * The plan can't reach today's targets. Say by how much, and offer one-tap fixes: a bigger plate of a
 * meal still to come, or an extra snack. Nothing changes until they tap.
 */
export function ShortfallCard({
  shortfall, hideNumbers, busy, onApply,
}: {
  shortfall: Shortfall;
  hideNumbers: boolean;
  busy: string | null;
  onApply: (kind: TopUpOption['kind']) => void;
}) {
  const { kcal, protein } = shortfall;
  const headline = hideNumbers
    ? 'Your plan is a bit light today.'
    : kcal && protein
      ? `Your plan comes up ${fmt0(kcal)} kcal and ${fmt0(protein)} g protein short today.`
      : kcal
        ? `Your plan comes up ${fmt0(kcal)} kcal short today.`
        : `Your plan is ${fmt0(protein)} g short on protein today.`;
  return (
    <section className="card shortfall stack-sm" aria-label="Your plan is short">
      <p className="shortfall-head">{headline}</p>
      <div className="shortfall-options">
        {shortfall.options.map((o) => (
          <button key={o.kind} type="button" className="shortfall-option" disabled={!!busy} onClick={() => onApply(o.kind)}>
            {o.kind === 'bigger' ? (
              <>
                <strong>
                  Make {mealWord(o.mealLabel)} {portionServing(o.to, o.serving)}
                </strong>
                <span className="muted small">
                  {o.name}
                  {!hideNumbers && <> · {addText(o)}</>}
                </span>
              </>
            ) : (
              <>
                <strong>
                  Add {o.protein ? 'a protein snack' : 'a snack'} at {formatTime(o.time)}
                </strong>
                <span className="muted small">
                  {o.name}, {portionServing(o.portion, o.serving)}
                  {!hideNumbers && <> · {addText(o)}</>}
                </span>
              </>
            )}
            {busy === o.kind && <span className="small">Adding…</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

const dismissKey = (n: number) => `mm.moreMeals.dismissed.${n}`;

/** Plans keep coming up short: offer one more meal a day, once per setting. */
export function MoreMealsCard({ me, to }: { me: Me; to: number }) {
  const { setMe } = useMe();
  const toast = useToast();
  const profile = me.profile!;
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(dismissKey(profile.mealsPerDay)));
  const [busy, setBusy] = useState(false);
  if (hidden) return null;
  const dismiss = () => {
    localStorage.setItem(dismissKey(profile.mealsPerDay), '1');
    setHidden(true);
  };
  async function accept() {
    setBusy(true);
    try {
      const manual = profile.targetsMode === 'manual' ? profile.targets : null;
      const p = await api.putProfile(toProfileInput({ ...draftFromProfile(profile), mealsPerDay: to as 3 | 4 | 5 }, manual));
      setMe({ ...me, profile: p });
      toast.show(`Done. You'll eat ${to} times a day starting tomorrow.`);
      dismiss();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card shortfall stack-sm" aria-label="Eat more often">
      <p className="shortfall-head">Your plans keep coming up short.</p>
      <p className="muted small">
        It's hard to fit your targets into {profile.mealsPerDay} meals and snacks. Want to eat {to} times a day instead? It starts tomorrow, and you can change it in Settings.
      </p>
      <div className="row gap-sm">
        <button type="button" className="btn btn-primary btn-sm" onClick={accept} disabled={busy}>
          {busy ? 'Saving…' : `Switch to ${to} a day`}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss} disabled={busy}>
          Not now
        </button>
      </div>
    </section>
  );
}
