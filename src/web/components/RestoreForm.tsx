import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useMe } from '../hooks/useMe';
import { useToast } from '../hooks/useToast';

/** "Use on this device": exchange a recovery code for this device's session. */
export function RestoreForm({ onDone }: { onDone?: () => void }) {
  const { setMe } = useMe();
  const toast = useToast();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setBusy(true);
    try {
      const me = await api.restore(c);
      setMe(me);
      toast.success('Welcome back. Your account is on this device now.');
      onDone?.();
      nav(me.onboarded ? '/today' : '/start');
    } catch (err) {
      toast.error(err, 'That code didn’t work. Check it and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        <span className="field-label">Recovery code</span>
        <input
          className="input mono"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="e.g. MINT-ORBIT-4821-…"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
      </label>
      <p className="hint">This replaces whatever is on this device right now with the account the code belongs to.</p>
      <button type="submit" className="btn btn-secondary" disabled={busy || !code.trim()}>
        {busy ? 'Checking…' : 'Use this code'}
      </button>
    </form>
  );
}
