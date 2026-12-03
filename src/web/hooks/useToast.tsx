import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { friendlyError } from '../api';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
  action?: { label: string; onClick: () => void };
}

interface ToastApi {
  show: (message: string, opts?: { kind?: Toast['kind']; action?: Toast['action']; ms?: number }) => void;
  error: (e: unknown, fallback?: string) => void;
  success: (message: string, action?: Toast['action']) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const show = useCallback<ToastApi['show']>(
    (message, opts = {}) => {
      const id = ++seq.current;
      const t: Toast = { id, message, kind: opts.kind ?? 'info', action: opts.action };
      setToasts((list) => [...list.slice(-2), t]);
      window.setTimeout(() => dismiss(id), opts.ms ?? (opts.action ? 6000 : 4000));
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      error: (e, fallback) => {
        if ((e as Error)?.name === 'AbortError') return;
        console.error(e);
        show(friendlyError(e, fallback), { kind: 'error', ms: 6000 });
      },
      success: (message, action) => show(message, { kind: 'success', action }),
    }),
    [show],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            <span className="toast-msg">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast outside ToastProvider');
  return v;
}
