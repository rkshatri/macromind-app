import { useId, useState } from 'react';
import type { Food, ParsedItem } from '../../shared/types';
import { api } from '../api';
import { useHideNumbers } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';
import { clamp, fmt0, nowHM } from '../lib/format';
import { FoodBadges, FoodSearch } from './FoodSearch';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';

interface Draft {
  key: number;
  text: string;
  food: Food | null;
  portion: number;
  confidence: number;
  options: Food[];
}

const portionCfg = (f: Food | null) => f?.portion ?? { min: 0.25, max: 10, step: 0.25 };

/** Sticky "What did you eat?" bar + review sheet. Calls `onLog` with resolved items. */
export function QuickLog({
  isToday,
  onLog,
}: {
  isToday: boolean;
  onLog: (items: { foodId: string; portion: number }[], time: string) => Promise<boolean>;
}) {
  const toast = useToast();
  const hide = useHideNumbers();
  const inputId = useId();
  const [text, setText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [time, setTime] = useState(nowHM());
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [seq, setSeq] = useState(0);

  const toDraft = (p: ParsedItem, i: number): Draft => {
    const options = [...(p.food ? [p.food] : []), ...p.alternatives.filter((a) => a.id !== p.food?.id)];
    const cfg = portionCfg(p.food);
    return { key: seq + i, text: p.text, food: p.food, portion: clamp(p.portion || 1, cfg.min, cfg.max), confidence: p.confidence, options };
  };

  async function parse(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || parsing) return;
    setParsing(true);
    try {
      const { items } = await api.parseLog(t);
      if (!items.length) {
        toast.show('We couldn’t pick out any foods. Try something like “2 eggs and toast”.');
        return;
      }
      setDrafts(items.map(toDraft));
      setSeq((s) => s + items.length);
      setTime(isToday ? nowHM() : '12:00');
      setAdding(false);
    } catch (err) {
      toast.error(err);
    } finally {
      setParsing(false);
    }
  }

  const update = (key: number, patch: Partial<Draft>) => setDrafts((d) => d && d.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const remove = (key: number) => setDrafts((d) => d && d.filter((x) => x.key !== key));

  const ready = (drafts ?? []).filter((d) => d.food && d.portion > 0);
  const total = ready.reduce((s, d) => s + d.food!.kcal * d.portion, 0);
  const protein = ready.reduce((s, d) => s + d.food!.protein * d.portion, 0);

  async function confirm() {
    if (!ready.length) return;
    setSaving(true);
    const ok = await onLog(
      ready.map((d) => ({ foodId: d.food!.id, portion: d.portion })),
      time,
    );
    setSaving(false);
    if (ok) {
      setDrafts(null);
      setText('');
    }
  }

  return (
    <>
      <form className="quicklog" onSubmit={parse} role="search" aria-label="Quick log">
        <label htmlFor={inputId} className="sr-only">
          What did you eat?
        </label>
        <input
          id={inputId}
          className="input quicklog-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What did you eat? e.g. 2 eggs and toast"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={300}
        />
        <button type="submit" className="btn btn-primary quicklog-go" disabled={!text.trim() || parsing} aria-label="Log it">
          {parsing ? <span className="dots" aria-label="Reading">…</span> : <Icon name="plus" />}
        </button>
      </form>

      <Sheet
        open={drafts !== null}
        onClose={() => setDrafts(null)}
        title="Check and log"
        footer={
          <div className="ql-foot">
            <label className="ql-time">
              <span className="field-label">Time</span>
              <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} required />
            </label>
            <button type="button" className="btn btn-primary grow" disabled={!ready.length || saving} onClick={confirm}>
              {saving ? 'Logging…' : hide ? `Log ${ready.length === 1 ? 'it' : `${ready.length} foods`}` : `Log ${fmt0(total)} kcal · ${fmt0(protein)} g protein`}
            </button>
          </div>
        }
      >
        <p className="muted small">“{text.trim()}”</p>
        <ul className="ql-items">
          {(drafts ?? []).map((d) => {
            const cfg = portionCfg(d.food);
            return (
              <li key={d.key} className={`ql-item ${d.food ? '' : 'is-missing'}`}>
                <div className="ql-row">
                  <div className="ql-name">
                    {d.food ? (
                      <>
                        <strong>{d.food.name}</strong>
                        {d.confidence < 0.6 && <span className="badge badge-warn">Check this</span>}
                        <FoodBadges food={d.food} />
                        <span className="muted small block">
                          {d.portion !== 1 ? `${d.portion} × ` : ''}{d.food.serving}
                          {!hide && ` · ${fmt0(d.food.kcal * d.portion)} kcal total`}
                        </span>
                      </>
                    ) : (
                      <>
                        <strong>Not sure what “{d.text}” is</strong>
                        <span className="muted small block">Pick a match below, or remove it.</span>
                      </>
                    )}
                  </div>
                  <button type="button" className="icon-btn" aria-label={`Remove ${d.food?.name ?? d.text}`} onClick={() => remove(d.key)}>
                    <Icon name="x" />
                  </button>
                </div>
                <div className="ql-row">
                  {d.food && (
                    <Stepper
                      label={`portion of ${d.food.name}`}
                      value={d.portion}
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      onChange={(v) => update(d.key, { portion: v })}
                      size="sm"
                    />
                  )}
                  {d.options.length > (d.food ? 1 : 0) && (
                    <label className="ql-alt">
                      <span className="sr-only">Choose a different match for “{d.text}”</span>
                      <select
                        className="input select"
                        value={d.food?.id ?? ''}
                        onChange={(e) => {
                          const f = d.options.find((o) => o.id === e.target.value) ?? null;
                          const c = portionCfg(f);
                          update(d.key, { food: f, portion: clamp(d.portion, c.min, c.max), confidence: 1 });
                        }}
                      >
                        {!d.food && <option value="">Choose a match…</option>}
                        {d.options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                            {o.brand ? ` (${o.brand})` : ''} · {o.serving}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {adding ? (
          <FoodSearch
            autoFocus
            placeholder="Add another food"
            onPick={(f) => {
              setDrafts((d) => [...(d ?? []), { key: seq, text: f.name, food: f, portion: 1, confidence: 1, options: [f] }]);
              setSeq((s) => s + 1);
              setAdding(false);
            }}
          />
        ) : (
          <button type="button" className="link-btn" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Add another food
          </button>
        )}
      </Sheet>
    </>
  );
}
