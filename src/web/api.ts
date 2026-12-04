// Typed client for the MacroMind Worker API. Every call is same-origin JSON with the session cookie.
import type {
  ApiError as ApiErrorBody,
  DayPlan,
  FeedbackInput,
  Food,
  MealType,
  FoodStatus,
  Me,
  MealOption,
  MyFood,
  ParsedItem,
  DishEstimate,
  GoalProjection,
  Profile,
  ProfileInput,
  Progress,
  PushSubscriptionJSON as PushSubJSON,
  ReminderSettings,
  ReminderState,
  Schedule,
  AdminMetrics,
  RecipeInput,
} from '../shared/types';

export interface LogItem {
  foodId: string;
  portion: number;
  /** User eyeballed the amount. */
  estimated?: boolean;
}

export class ApiError extends Error {
  status: number;
  code: string;
  detail?: string;
  constructor(status: number, code: string, detail?: string) {
    super(detail || code);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

async function raw(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Network request failed');
  }
  if (!res.ok) {
    let data: Partial<ApiErrorBody> = {};
    try {
      data = (await res.json()) as Partial<ApiErrorBody>;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, data.error || `http_${res.status}`, data.detail);
  }
  return res;
}

async function req<T>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await raw(method, path, body, signal);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const enc = encodeURIComponent;

export function isAbort(e: unknown): boolean {
  return (e as Error)?.name === 'AbortError';
}

/** Turn any thrown value into a short, human sentence for a toast. */
export function friendlyError(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return "Can't reach MacroMind right now. Check your connection and try again.";
    if (e.status === 401 || e.status === 403) return 'Your session has expired. Reload the page to continue.';
    if (e.status === 429) return "You're going a little fast. Wait a moment and try again.";
    if (e.status >= 500) return 'Something went wrong on our side. Please try again.';
    if (e.detail) return e.detail;
    if (e.status === 404) return "We couldn't find that.";
    if (e.code && !e.code.startsWith('http_')) {
      const s = e.code.replace(/[_-]+/g, ' ');
      return s.charAt(0).toUpperCase() + s.slice(1) + '.';
    }
  }
  return fallback;
}

// POST /session must only run once per page load (React StrictMode double-invokes effects; two
// concurrent cookie-less calls would create two anonymous users).
let sessionPromise: Promise<Me> | null = null;

async function adminFetch(token: string, path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch('/api' + path, { headers: { Authorization: `Bearer ${token}` }, credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'network', 'Network request failed');
  }
  if (!res.ok) {
    let data: Partial<ApiErrorBody> = {};
    try {
      data = (await res.json()) as Partial<ApiErrorBody>;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, data.error || `http_${res.status}`, data.detail);
  }
  return res;
}

// "App opened from a reminder" tracking: main.tsx strips ?src=push and parks it here until a session exists.
let pendingOpenSrc: string | null = null;
export function setPendingOpen(src: string) {
  pendingOpenSrc = src;
}
export function flushPendingOpen() {
  const src = pendingOpenSrc;
  pendingOpenSrc = null;
  if (src) api.openEvent(src).catch(() => {});
}

export const api = {
  session(force = false): Promise<Me> {
    if (!sessionPromise || force) {
      sessionPromise = req<Me>('POST', '/session');
      sessionPromise.catch(() => {
        sessionPromise = null;
      });
    }
    return sessionPromise;
  },
  me: () => req<Me>('GET', '/me'),

  consent: (version: string) => req<Me>('POST', '/consent', { version }),
  putProfile: (p: ProfileInput) => req<Profile>('PUT', '/profile', p),
  putSchedule: (s: Schedule) => req<Schedule>('PUT', '/schedule', s),

  starterFoods: () => req<{ foods: Food[] }>('GET', '/foods/starter'),
  adoptFood: (id: string, mealTypes: MealType[]) => req<{ food: Food }>('POST', `/foods/${enc(id)}/adopt`, { mealTypes }),
  packagedFoods: (q: string, signal?: AbortSignal) => req<{ foods: Food[] }>('GET', `/foods/packaged?q=${enc(q)}`, undefined, signal),
  browseFoods: (shelf: 'breakfast' | 'main' | 'snack', filter: string | null, offset = 0) =>
    req<{ foods: Food[]; total: number; filters: string[] }>('GET', `/foods/browse?shelf=${shelf}${filter ? `&filter=${enc(filter)}` : ''}&offset=${offset}`),
  recentFoods: (kind?: 'plannable') => req<{ foods: Food[] }>('GET', `/foods/recent${kind ? `?kind=${kind}` : ''}`),
  searchFoods: (q: string, signal?: AbortSignal, kind?: 'plannable') =>
    req<{ foods: Food[] }>('GET', `/foods/search?q=${enc(q)}${kind ? `&kind=${kind}` : ''}`, undefined, signal),
  barcode: (code: string) => req<{ food: Food | null }>('GET', `/foods/barcode/${enc(code)}`),
  createFood: (f: Partial<Food>) => req<{ food: Food }>('POST', '/foods', f),
  createRecipe: (r: RecipeInput) => req<{ food: Food }>('POST', '/recipes', r),
  updateRecipe: (id: string, r: RecipeInput) => req<{ food: Food }>('PUT', `/recipes/${enc(id)}`, r),

  myFoods: () => req<{ foods: MyFood[] }>('GET', '/my-foods'),
  setFoodStatus: (foodId: string, status: FoodStatus | null) => req<{ ok: true }>('PUT', `/my-foods/${enc(foodId)}`, { status }),
  keepFoods: (keep: string[]) => req<{ ok: true }>('PUT', '/my-foods', { keep }),

  plan: (date: string, now: string, today?: string) =>
    req<DayPlan>('GET', `/plan?date=${enc(date)}&now=${enc(now)}${today ? `&today=${enc(today)}` : ''}`),
  confirmPlan: (date: string, now: string, today?: string) => req<DayPlan>('POST', '/plan/confirm', { date, now, today }),
  regenerate: (date: string, now: string) => req<DayPlan>('POST', '/plan/regenerate', { date, now }),
  topUp: (date: string, now: string, kind: 'bigger' | 'snack') => req<DayPlan>('POST', '/plan/topup', { date, now, kind }),
  eat: (mealId: string, body: { portions?: Record<string, number>; time?: string; now?: string; estimated?: boolean } = {}) =>
    req<DayPlan>('POST', `/meals/${enc(mealId)}/eat`, body),
  skip: (mealId: string, now?: string) => req<DayPlan>('POST', `/meals/${enc(mealId)}/skip`, { now }),
  undo: (mealId: string, now?: string) => req<DayPlan>('POST', `/meals/${enc(mealId)}/undo`, { now }),
  alternatives: (mealId: string) => req<{ options: MealOption[] }>('GET', `/meals/${enc(mealId)}/alternatives`),
  swap: (mealId: string, items: { foodId: string; portion: number }[], now?: string) =>
    req<DayPlan>('POST', `/meals/${enc(mealId)}/swap`, { items, now }),
  dislike: (mealId: string, foodId: string, never: boolean, now?: string) =>
    req<DayPlan>('POST', `/meals/${enc(mealId)}/dislike`, { foodId, never, now }),

  pin: (mealId: string, now?: string) => req<DayPlan>('POST', `/meals/${enc(mealId)}/pin`, { now }),
  unpin: (mealId: string, now?: string) => req<DayPlan>('POST', `/meals/${enc(mealId)}/unpin`, { now }),

  pushKey: () => req<{ publicKey: string | null }>('GET', '/push/key'),
  putSubscription: (subscription: PushSubJSON) => req<{ ok: true }>('PUT', '/push/subscription', { subscription }),
  deleteSubscription: (endpoint: string) => req<{ ok: true }>('DELETE', '/push/subscription', { endpoint }),
  reminders: () => req<ReminderState>('GET', '/reminders'),
  putReminders: (r: ReminderSettings) => req<ReminderState>('PUT', '/reminders', r),

  estimateDish: (text: string) => req<DishEstimate>('POST', '/dishes/estimate', { text }),
  parseLog: (text: string) => req<{ items: ParsedItem[] }>('POST', '/log/parse', { text }),
  log: (body: { date: string; time: string; items: LogItem[]; now?: string }) =>
    req<DayPlan>('POST', '/log', body),
  deleteLog: (id: string, now: string) => req<DayPlan>('DELETE', `/log/${enc(id)}?now=${enc(now)}`),

  goal: (today: string) => req<{ goal: GoalProjection | null }>('GET', `/goal?today=${enc(today)}`),
  progress: (days: number, today: string) => req<Progress>('GET', `/progress?days=${days}&today=${enc(today)}`),
  putWeight: (date: string, kg: number) => req<{ ok: true }>('PUT', '/weight', { date, kg }),

  feedback: (f: FeedbackInput) => req<{ ok: true }>('POST', '/feedback', f),

  recovery: () => req<{ code: string }>('POST', '/account/recovery', {}),
  restore: (code: string) => req<Me>('POST', '/account/restore', { code }),
  logout: () => req<{ ok: true }>('POST', '/account/logout', {}),
  openEvent: (src: string) => req<{ ok: true }>('POST', '/events/open', { src }),

  async adminMetrics(token: string): Promise<AdminMetrics> {
    return adminFetch(token, '/admin/metrics').then((r) => r.json() as Promise<AdminMetrics>);
  },
  async adminEventsCsv(token: string): Promise<Blob> {
    return adminFetch(token, '/admin/events.csv').then((r) => r.blob());
  },

  async exportData(): Promise<Blob> {
    const res = await raw('GET', '/account/export');
    return res.blob();
  },
  deleteAccount: () => req<{ ok: true }>('DELETE', '/account'),
};
