import { useId, useState } from 'react';
import type { Food, ParsedItem } from '../../shared/types';
import { api, type LogItem } from '../api';
import { BarcodeLookup } from './BarcodeLookup';
import { HandGuide, PortionPicks } from './PortionPicks';
import { RecipeForm } from './RecipeForm';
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
  estimated: boolean;
  /** Recipes with a cooked weight can be logged by grams. */
  grams: string | null;
}

/** Grams of one serving for a recipe with a known cooked weight. */
const gramsPerServing = (f: Food | null) =>
  f?.recipe?.cookedGrams && f.recipe.servings ? f.recipe.cookedGrams / f.recipe.servings : null;

const portionCfg = (f: Food | null) => f?.portion ?? { min: 0.25, max: 10, step: 0.25 };

/** Sticky "What did you eat?" bar + review sheet. Calls `onLog` with resolved items. */
export function QuickLog({
  isToday,
  onLog,
}: {
  isToday: boolean;
  onLog: (items: LogItem[], time: string) => Promise<boolean>;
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
  const [scanOpen, setScanOpen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);

  /** Add a resolved food (from search, scan or a new recipe) to the review list, opening it if needed. */
  const addFoodDraft = (f: Food, portion = 1) => {
    setDrafts((d) => [...(d ?? []), { key: 10_000 + seq, text: f.name, food: f, portion, confidence: 1, options: [f], estimated: false, grams: null }]);
    setSeq((n) => n + 1);
    if (drafts === null) setTime(isToday ? nowHM() : '12:00');
  };

  const toDraft = (p: ParsedItem, i: number): Draft => {
    const options = [...(p.food ? [p.food] : []), ...p.alternatives.filter((a) => a.id !== p.food?.id)];
    const cfg = portionCfg(p.food);
    return { key: seq + i, text: p.text, food: p.food, portion: clamp(p.portion || 1, cfg.min, cfg.max), confidence: p.confidence, options, estimated: false, grams: null };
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
      ready.map((d) => ({ foodId: d.food!.id, portion: d.portion, ...(d.estimated ? { estimated: true } : {}) })),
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
        <button type="button" className="icon-btn quicklog-scan" aria-label="Scan a barcode" onClick={() => setScanOpen(true)}>
          <Icon name="barcode" />
        </button>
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
        {text.trim() && <p className="muted small">“{text.trim()}”</p>}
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
                {d.food && gramsPerServing(d.food) && (
                  <div className="segmented seg-sm" role="group" aria-label="Log by">
                    <button type="button" className={`seg ${d.grams === null ? 'is-on' : ''}`} aria-pressed={d.grams === null} onClick={() => update(d.key, { grams: null })}>
                      Servings
                    </button>
                    <button
                      type="button"
                      className={`seg ${d.grams !== null ? 'is-on' : ''}`}
                      aria-pressed={d.grams !== null}
                      onClick={() => update(d.key, { grams: String(Math.round(d.portion * gramsPerServing(d.food)!)) })}
                    >
                      Grams
                    </button>
                  </div>
                )}
                <div className="ql-row">
                  {d.food && d.grams !== null && (
                    <label className="input-suffix ql-grams">
                      <span className="sr-only">Grams of {d.food.name}</span>
                      <input
                        className="input"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={d.grams}
                        onChange={(e) => {
                          const g = parseFloat(e.target.value);
                          const per = gramsPerServing(d.food)!;
                          update(d.key, { grams: e.target.value, portion: Number.isFinite(g) && g > 0 ? Math.round((g / per) * 100) / 100 : 0 });
                        }}
                      />
                      <span className="suffix">g</span>
                    </label>
                  )}
                  {d.food && d.grams === null && (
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
                {d.food && d.grams === null && (
                  <PortionPicks
                    value={d.portion}
                    estimated={d.estimated}
                    min={cfg.min}
                    max={cfg.max}
                    onPick={(v) => update(d.key, { portion: v })}
                    onEstimated={(on) => update(d.key, { estimated: on })}
                  />
                )}
              </li>
            );
          })}
        </ul>
        <HandGuide />
        {adding ? (
          <FoodSearch
            autoFocus
            placeholder="Add another food"
            browse
            onPick={(f) => {
              addFoodDraft(f);
              setAdding(false);
            }}
          />
        ) : (
          <div className="row gap wrap">
            <button type="button" className="link-btn" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} /> Add another food
            </button>
            <button type="button" className="link-btn" onClick={() => setScanOpen(true)}>
              <Icon name="barcode" size={16} /> Scan
            </button>
            <button type="button" className="link-btn" onClick={() => setRecipeOpen(true)}>
              Cooked it myself?
            </button>
          </div>
        )}
      </Sheet>

      <Sheet open={scanOpen} onClose={() => setScanOpen(false)} title="Scan a barcode">
        {scanOpen && (
          <BarcodeLookup
            autoScan
            primary={{
              label: 'Add to log',
              onClick: (f, portion) => {
                addFoodDraft(f, portion);
                setScanOpen(false);
              },
            }}
            onCreated={(f) => {
              addFoodDraft(f);
              setScanOpen(false);
            }}
          />
        )}
      </Sheet>

      <Sheet open={recipeOpen} onClose={() => setRecipeOpen(false)} title="Home-cooked recipe" size="lg">
        {recipeOpen && (
          <RecipeForm
            onSaved={(f) => {
              toast.success(`Saved ${f.name}. It’s in your foods now.`);
              addFoodDraft(f);
              setRecipeOpen(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}
