import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Me } from '../../shared/types';
import { api, ApiError, flushPendingOpen } from '../api';

type Status = 'loading' | 'ready' | 'error';

interface MeState {
  me: Me | null;
  status: Status;
  error: unknown;
  setMe: (me: Me | null) => void;
  /** Re-fetch GET /me (e.g. after onboarding). */
  refresh: () => Promise<Me | null>;
  /** Start a fresh anonymous session (after logout or delete). */
  restart: () => Promise<Me | null>;
}

const Ctx = createContext<MeState | null>(null);

export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async (fn: () => Promise<Me>) => {
    try {
      const m = await fn();
      setMe(m);
      setStatus('ready');
      setError(null);
      return m;
    } catch (e) {
      setError(e);
      setStatus('error');
      return null;
    }
  }, []);

  useEffect(() => {
    void load(() => api.session()).then((m) => {
      if (m) flushPendingOpen();
    });
  }, [load]);

  const refresh = useCallback(
    () =>
      load(async () => {
        try {
          return await api.me();
        } catch (e) {
          // Cookie gone (e.g. cleared): fall back to a new session.
          if (e instanceof ApiError && (e.status === 401 || e.status === 404)) return api.session(true);
          throw e;
        }
      }),
    [load],
  );
  const restart = useCallback(() => {
    setStatus('loading');
    return load(() => api.session(true));
  }, [load]);

  const value = useMemo(
    () => ({ me, status, error, setMe: (m: Me | null) => setMe(m), refresh, restart }),
    [me, status, error, refresh, restart],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMe(): MeState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useMe outside MeProvider');
  return v;
}

/** Profile units with a metric fallback. */
export function useUnits(): 'metric' | 'imperial' {
  const { me } = useMe();
  return me?.profile?.units ?? 'metric';
}

/** Eating-disorder-safe mode: hide kcal and macro numbers everywhere. */
export function useHideNumbers(): boolean {
  const { me } = useMe();
  return !!me?.profile?.safety?.hideNumbers;
}

export function useAllergies() {
  const { me } = useMe();
  return me?.profile?.allergies ?? [];
}
