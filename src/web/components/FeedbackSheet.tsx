import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { FeedbackInput } from '../../shared/types';
import { api } from '../api';
import { useToast } from '../hooks/useToast';
import { Sheet } from './Sheet';

const KINDS: { value: FeedbackInput['kind']; label: string }[] = [
  { value: 'bug', label: 'Something’s broken' },
  { value: 'idea', label: 'Idea' },
  { value: 'praise', label: 'Love it' },
  { value: 'other', label: 'Other' },
];

export function FeedbackForm({ onDone, compact }: { onDone?: () => void; compact?: boolean }) {
  const toast = useToast();
  const loc = useLocation();
  const [kind, setKind] = useState<FeedbackInput['kind']>('idea');
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) return;
    setBusy(true);
    try {
      await api.feedback({ kind, message: message.trim(), rating, page: loc.pathname });
      toast.success('Thanks! We read every message.');
      setMessage('');
      setRating(null);
      onDone?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      <fieldset className="field">
        <legend className="field-label">What kind of feedback?</legend>
        <div className="chips">
          {KINDS.map((k) => (
            <button type="button" key={k.value} className={`chip ${kind === k.value ? 'is-on' : ''}`} aria-pressed={kind === k.value} onClick={() => setKind(k.value)}>
              {k.label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span className="field-label">Message</span>
        <textarea
          className="input"
          rows={compact ? 3 : 4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={kind === 'bug' ? 'What happened, and what did you expect?' : 'Tell us anything. Short is fine.'}
          maxLength={4000}
          required
        />
      </label>
      <fieldset className="field">
        <legend className="field-label">
          How’s MacroMind so far? <span className="muted">(optional)</span>
        </legend>
        <div className="rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              type="button"
              key={n}
              className={`rate ${rating !== null && n <= rating ? 'is-on' : ''}`}
              aria-pressed={rating === n}
              aria-label={`${n} out of 5`}
              onClick={() => setRating(rating === n ? null : n)}
            >
              {n}
            </button>
          ))}
        </div>
      </fieldset>
      <button type="submit" className="btn btn-primary" disabled={busy || !message.trim()}>
        {busy ? 'Sending…' : 'Send feedback'}
      </button>
    </form>
  );
}

const Ctx = createContext<{ open: () => void } | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ open: () => setOpen(true) }), []);
  return (
    <Ctx.Provider value={value}>
      {children}
      <Sheet open={open} onClose={close} title="Send feedback">
        <p className="muted small">MacroMind is new. Your note goes straight to the people building it.</p>
        <FeedbackForm onDone={close} />
      </Sheet>
    </Ctx.Provider>
  );
}

export function useFeedback() {
  const v = useContext(Ctx);
  return v ?? { open: () => {} };
}
