// Shared domain types + API contract between the web app and the Worker API.
// Every request/response shape lives here so both sides compile against one source of truth.

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type FoodRole = 'main' | 'side' | 'snack';
export type DietTag = 'vegetarian' | 'vegan' | 'gluten_free' | 'dairy_free' | 'pescatarian';
export type FoodCategory =
  | 'protein' | 'grain' | 'dairy' | 'fruit' | 'vegetable'
  | 'snack' | 'meal' | 'drink' | 'fat' | 'legume' | 'other';
export type FoodSource = 'catalog' | 'user' | 'openfoodfacts' | 'ai';
/** The 9 major allergens (US FALCPA + sesame). */
export type Allergen = 'peanut' | 'tree_nut' | 'dairy' | 'egg' | 'soy' | 'wheat' | 'fish' | 'shellfish' | 'sesame';
export const ALLERGENS: Allergen[] = ['peanut', 'tree_nut', 'dairy', 'egg', 'soy', 'wheat', 'fish', 'shellfish', 'sesame'];

/** Macros for one serving (portion = 1). */
export interface Macros {
  kcal: number;
  protein: number; // grams
  carbs: number;   // grams
  fat: number;     // grams
}

export interface Food extends Macros {
  id: string;
  name: string;
  brand?: string | null;
  category: FoodCategory;
  /** Human description of ONE serving, e.g. "1 cup cooked (186 g)". */
  serving: string;
  grams?: number | null;
  fiber?: number | null;
  mealTypes: MealType[];
  role: FoodRole;
  /** Minutes of prep / cook time. 0 = grab-and-go. */
  prep: number;
  diet: DietTag[];
  /** Allowed portion multipliers of the serving. */
  portion: { min: number; max: number; step: number };
  source: FoodSource;
  /** Shown in onboarding starter grid. */
  starter?: boolean;
  barcode?: string | null;
  /** Allergens present (incl. typical cross-contact). null/undefined = UNKNOWN, treated as unsafe for allergic users. */
  allergens?: Allergen[] | null;
}

export type FoodStatus = 'keep' | 'ban';
export interface MyFood extends Food { status: FoodStatus }

// ---------- Profile & targets ----------
/** 'unspecified' uses the average of the male/female formulas. */
export type Sex = 'male' | 'female' | 'unspecified';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type Goal = 'lose' | 'maintain' | 'gain';

export interface Targets extends Macros {}

export interface ProfileInput {
  sex: Sex;
  birthYear: number;
  heightCm: number;
  weightKg: number;
  activity: Activity;
  goal: Goal;
  /** Desired weekly change as fraction of bodyweight, e.g. 0.005 = 0.5%/week. */
  rate: number;
  diet: DietTag[];
  units: 'metric' | 'imperial';
  mealsPerDay: 3 | 4 | 5;
  /** If set, overrides computed targets. */
  manualTargets?: Targets | null;
  /** Hard exclusions. Foods containing these, or with unknown allergens, are never auto-suggested. */
  allergies: Allergen[];
  health: HealthScreen;
  /** User preference to hide calorie/macro numbers. Defaults on when health.eatingDisorder. */
  hideNumbers?: boolean | null;
}

/** Onboarding safety screen. Any "true" changes what MacroMind will do (see Profile.safety). */
export interface HealthScreen {
  pregnant: boolean;        // pregnant or breastfeeding → no calorie deficit
  kidney: boolean;          // chronic kidney disease → protein capped, see a clinician
  diabetes: boolean;        // diabetes on insulin/sulfonylureas → no aggressive deficit, disclaimer
  eatingDisorder: boolean;  // current/past eating disorder → no deficit, numbers hidden by default
}

export interface Safety {
  /** User-facing explanations of any adjustment made for safety. */
  notes: string[];
  /** Goal was changed from what the user asked (e.g. lose → maintain). */
  goalOverridden: boolean;
  /** Hide calorie numbers in the UI (eating-disorder-safe mode). User can toggle in settings. */
  hideNumbers: boolean;
  /** Suggest the user talk to a clinician. */
  seeClinician: boolean;
}

export interface Profile extends ProfileInput {
  targets: Targets;
  targetsMode: 'auto' | 'manual';
  /** Formula-based estimate (Mifflin-St Jeor x activity). */
  formulaTdee: number;
  /** Data-driven estimate from logs + weigh-ins, if enough data. */
  adaptiveTdee?: number | null;
  /** Goal actually applied after safety rules. */
  effectiveGoal: Goal;
  safety: Safety;
}

// ---------- Schedule ----------
export type BlockKind = 'work' | 'workout' | 'busy';
export interface ScheduleBlock {
  start: string; // "HH:MM" 24h
  end: string;   // "HH:MM"
  kind: BlockKind;
  label?: string;
  intensity?: 'light' | 'moderate' | 'hard'; // workouts only
}
export interface DaySchedule {
  wake: string;  // "HH:MM"
  sleep: string; // "HH:MM"
  blocks: ScheduleBlock[];
}
/** weekdays: 0=Sun..6=Sat. A missing weekday falls back to `default`. */
export interface Schedule {
  default: DaySchedule;
  weekdays: Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, DaySchedule>>;
}

// ---------- Plans ----------
export type SlotKind = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'pre_workout' | 'post_workout';
export type MealStatus = 'planned' | 'eaten' | 'skipped';

export interface MealItem extends Macros {
  foodId: string;
  name: string;
  serving: string;
  portion: number;
}

export interface PlannedMeal {
  id: string;
  index: number;
  kind: SlotKind;
  time: string; // "HH:MM"
  label: string; // e.g. "Breakfast", "Post-workout"
  status: MealStatus;
  items: MealItem[];
  totals: Macros;
  /** One-line, human reason this meal was chosen. */
  why: string;
  /** True if a food the user hasn't added yet (a suggestion). */
  hasNewFood?: boolean;
  /** Meal-prep pin: this slot repeats these foods every day until unpinned (portions still adapt). */
  pinned?: boolean;
}

export interface LogEntry extends Macros {
  id: string;
  date: string;
  time: string;
  foodId: string;
  name: string;
  serving: string;
  portion: number;
  mealId?: string | null;
  source: 'plan' | 'quick' | 'manual';
}

export interface DayPlan {
  date: string; // YYYY-MM-DD
  targets: Targets;
  meals: PlannedMeal[];
  /** Everything actually eaten today (plan meals marked eaten + quick adds). */
  logs: LogEntry[];
  eaten: Macros;
  /** eaten + still-planned meals. */
  projected: Macros;
  notice?: string | null;
  /** Planned meals whose time has passed and that weren't tapped. UI offers one-tap "Ate the rest as planned". */
  pendingConfirm: number;
}

export interface MealOption {
  items: MealItem[];
  totals: Macros;
  why: string;
}

export interface ParsedItem {
  text: string;
  food: Food | null;
  portion: number;
  confidence: number; // 0..1
  alternatives: Food[];
}

// ---------- Progress ----------
export interface ProgressDay extends Macros {
  date: string;
  logged: boolean;
  weightKg?: number | null;
}
export interface Progress {
  days: ProgressDay[];
  targets: Targets;
  formulaTdee: number;
  adaptiveTdee: number | null;
  /** Explanation of the adaptive estimate or what's needed to get one. */
  tdeeNote: string;
  trendKgPerWeek: number | null;
  streak: number;
  adherence: number | null; // 0..1 share of planned meals eaten in window
}

// ---------- API ----------
export interface Me {
  user: { id: string; createdAt: string; hasRecovery: boolean; email?: string | null };
  profile: Profile | null;
  schedule: Schedule | null;
  myFoodCount: number;
  onboarded: boolean;
  /** Accepted terms + health-data consent (null = not yet; required before saving a profile). */
  consent: { version: string; at: string } | null;
}

/** Bump when Terms/Privacy materially change; users re-consent. */
export const CONSENT_VERSION = '2026-12-03';

// ---------- Reminders (web push) ----------
export interface ReminderSettings {
  /** IANA timezone from the browser, e.g. "America/Chicago". */
  tz: string;
  /** Local "HH:MM" for "your day is planned", or null for off. */
  morning: string | null;
  /** Local "HH:MM" for "check off your day in one tap" (only sent if meals are pending), or null. */
  evening: string | null;
}
export interface ReminderState extends ReminderSettings { devices: number }
export interface PushSubscriptionJSON { endpoint: string; keys: { p256dh: string; auth: string } }
export interface PushMessage { title: string; body: string; url: string; tag: string }

export interface ApiError { error: string; detail?: string }

export interface FeedbackInput {
  kind: 'bug' | 'idea' | 'praise' | 'other';
  message: string;
  rating?: number | null; // 1..5
  page?: string;
}

/**
 * Endpoint list (all under /api, JSON, session cookie `mm_session`):
 *
 * POST   /session                       -> Me            (creates anonymous user if no valid cookie)
 * GET    /me                            -> Me
 * POST   /consent        {version}      -> Me            (terms + health-data consent; required before /profile)
 * PUT    /profile        ProfileInput   -> Profile       (400 if age < 18)
 * PUT    /schedule       Schedule       -> Schedule
 * GET    /foods/starter                 -> { foods: Food[] }               (onboarding grid)
 * GET    /foods/search?q=               -> { foods: Food[] }
 * GET    /foods/barcode/:code           -> { food: Food | null }
 * POST   /foods          Partial<Food>  -> { food: Food }                  (custom food, auto-kept)
 * GET    /my-foods                      -> { foods: MyFood[] }
 * PUT    /my-foods/:foodId {status: FoodStatus|null} -> { ok: true }
 * PUT    /my-foods       {keep: string[]} -> { ok: true }                  (bulk, onboarding)
 * GET    /plan?date=YYYY-MM-DD&now=HH:MM&today=YYYY-MM-DD -> DayPlan       (generates if missing; today lets past days count all meals as pending)
 * POST   /plan/regenerate {date, now}   -> DayPlan
 * POST   /plan/confirm   {date, now, today?} -> DayPlan                        (mark every past, untapped meal as eaten)
 * POST   /meals/:id/eat  {portions?: Record<foodId, number>, time?} -> DayPlan
 * POST   /meals/:id/skip {now?}         -> DayPlan
 * POST   /meals/:id/undo                -> DayPlan                          (back to planned)
 * GET    /meals/:id/alternatives        -> { options: MealOption[] }
 * POST   /meals/:id/swap {items:{foodId,portion}[], now?} -> DayPlan
 * POST   /meals/:id/dislike {foodId, never?: boolean, now?} -> DayPlan     (replaces that food)
 * POST   /meals/:id/pin                 -> DayPlan                          (repeat this meal's foods in this slot every day)
 * POST   /meals/:id/unpin               -> DayPlan
 * GET    /push/key                      -> { publicKey: string | null }     (VAPID public key; null = push not configured)
 * PUT    /push/subscription {subscription: PushSubscriptionJSON} -> { ok: true }
 * DELETE /push/subscription {endpoint}  -> { ok: true }
 * GET    /reminders                     -> ReminderState
 * PUT    /reminders      ReminderSettings -> ReminderState
 * GET    /push/message                  -> PushMessage                      (service worker fetches this on an empty push)
 * POST   /log/parse      {text}         -> { items: ParsedItem[] }
 * POST   /log            {date, time, items:{foodId,portion}[], now?} -> DayPlan
 * DELETE /log/:id?now=                  -> DayPlan
 * GET    /progress?days=30&today=       -> Progress
 * PUT    /weight         {date, kg}     -> { ok: true }
 * POST   /feedback       FeedbackInput  -> { ok: true }
 * POST   /account/recovery              -> { code: string }                (rotate; shown once)
 * POST   /account/restore {code}        -> Me                               (logs this device in)
 * POST   /account/logout                -> { ok: true }
 * GET    /account/export                -> JSON download
 * DELETE /account                       -> { ok: true }
 * GET    /admin/metrics  (Authorization: Bearer ADMIN_TOKEN) -> metrics JSON
 */
export const API_VERSION = 1;
