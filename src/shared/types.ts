// Shared domain types + API contract between the web app and the Worker API.
// Every request/response shape lives here so both sides compile against one source of truth.

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type FoodRole = 'meal' | 'snack' | 'main' | 'side';
export type DietTag = 'vegetarian' | 'vegan' | 'gluten_free' | 'dairy_free' | 'pescatarian';
export type FoodCategory =
  | 'protein' | 'grain' | 'dairy' | 'fruit' | 'vegetable'
  | 'snack' | 'meal' | 'drink' | 'fat' | 'legume' | 'other';
export type FoodSource = 'catalog' | 'user' | 'openfoodfacts' | 'ai' | 'recipe';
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
  /** Extra nutrients per serving, when known (label data, USDA, or summed from recipe ingredients). */
  nutrients?: Nutrients | null;
  /** Where the numbers come from, so users (and we) know how much to trust them. */
  quality?: DataQuality;
  /** Catalog meals: cuisine, for browsing (mexican, italian, asian, ...). */
  cuisine?: string | null;
  /** SR Legacy / Foundation description used to verify this food against USDA FoodData Central. */
  usda?: string | null;
  /** Present when source === 'recipe' (home-cooked). */
  recipe?: Recipe | null;
}

export interface Nutrients {
  sodium_mg?: number | null;
  sugar_g?: number | null;
  satfat_g?: number | null;
  potassium_mg?: number | null;
  calcium_mg?: number | null;
  iron_mg?: number | null;
}
export const NUTRIENT_KEYS: (keyof Nutrients)[] = ['sodium_mg', 'sugar_g', 'satfat_g', 'potassium_mg', 'calcium_mg', 'iron_mg'];

/**
 * usda_verified: matched to USDA FoodData Central by scripts/verify-usda.ts.
 * reference: typical values recalled from USDA, not yet verified (initial catalog).
 * recipe_estimate: summed from ingredients (home-cooked or mixed dishes).
 * label: from a product's nutrition label (Open Food Facts).
 * ai_estimate: estimated by an LLM from a description.
 * user: entered by the user.
 */
export type DataQuality = 'usda_verified' | 'reference' | 'recipe_estimate' | 'label' | 'ai_estimate' | 'user';

/** Home-cooked recipe: ingredients for the WHOLE batch; the Food's macros are per serving. */
export interface Recipe {
  servings: number;
  /** Total cooked weight of the batch in grams (optional). Enables "I ate 350 g of it". */
  cookedGrams?: number | null;
  ingredients: { foodId: string; name: string; portion: number; serving: string }[];
}
export interface RecipeInput {
  name: string;
  servings: number;
  cookedGrams?: number | null;
  ingredients: { foodId: string; portion: number }[];
  mealTypes?: MealType[];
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
  /** Optional goal weight, for "when will I get there". */
  goalWeightKg?: number | null;
  /** 'varied' (default): no meal two days running. 'same': happy to repeat favourites. */
  variety?: 'varied' | 'same';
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
  /** Weight when the current goal weight was set (start of the progress bar). */
  goalStartKg?: number | null;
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
  /** A combo (one-serving recipe): what's in it, already scaled to this portion. */
  parts?: { name: string; portion: number; serving: string }[];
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
  /** User wasn't sure of the amount (eyeballed). Not used to learn portion habits. */
  estimated?: boolean;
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
  /** The plan can't reach the targets: one-tap fixes (bigger plate, extra snack). */
  shortfall?: Shortfall | null;
  /** Plans have come up short on several recent days: suggest this many meals a day instead. */
  suggestMeals?: number | null;
}

export type TopUpOption =
  | { kind: 'bigger'; mealId: string; mealLabel: string; foodId: string; name: string; serving: string; from: number; to: number; add: Macros }
  | { kind: 'snack'; foodId: string; name: string; serving: string; portion: number; time: string; add: Macros; protein: boolean };

export interface Shortfall {
  /** kcal / grams of protein under target (0 = not short on that). */
  kcal: number;
  protein: number;
  options: TopUpOption[];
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

/** "Describe your dish" estimate: each part grounded against the catalog where possible. */
export interface DishPart { text: string; foodId: string | null; name: string; portion: number; kcal: number; protein: number; carbs: number; fat: number }
export interface DishEstimate {
  name: string;
  parts: DishPart[];
  totals: Macros;
  /** All parts matched known foods (so allergens/diet are known), vs. some numbers are AI guesses. */
  grounded: boolean;
  /** A library meal that looks like the same dish, if any. */
  similar: Food | null;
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

/** "When will I reach my goal weight?" (null when no goal weight is set). */
export interface GoalProjection {
  goalKg: number;
  currentKg: number;
  startKg: number;
  toGoKg: number;
  direction: 'lose' | 'gain';
  /** 0..1 from start to goal. */
  progress: number;
  /** on_way: has a date. reached: within 0.3 kg. paused: plan is maintenance (or safety rules hold weight steady). mismatch: goal weight is the other way from the plan. */
  status: 'on_way' | 'reached' | 'paused' | 'mismatch';
  /** plan: the pace they chose. trend: their real weigh-in trend. */
  basis: 'plan' | 'trend' | null;
  stalled?: boolean;
  paceKgPerWeek: number | null;
  weeks: number | null;
  date: string | null;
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

// ---------- Admin (founder dashboard) ----------
/** Aggregate-only: no individual user's health data is exposed to the admin. */
export interface AdminMetrics {
  generatedAt: string;
  totals: { users: number; onboarded: number; plans: number; mealsLogged: number; feedback: number };
  active: { dau: number; wau: number; mau: number };
  /** Last 30 days, one row per day. */
  daily: { date: string; signups: number; activeUsers: number; mealsEaten: number; quickLogs: number; confirms: number }[];
  /** Activation funnel over users who signed up in the last 30 days. */
  funnel: { step: string; users: number }[];
  /** Weekly signup cohorts; d1/d7/d30 are fractions (0–1) of the cohort active on that day. */
  retention: { cohort: string; size: number; d1: number; d7: number; d30: number }[];
  planQuality7d: {
    meals: number; acceptance: number | null; skipRate: number | null; swapRate: number | null;
    plans: number; softMisses: number; hardViolations: number; oneTapConfirms: number;
  };
  /**
   * Learner evaluation: planned meals bucketed by the learner's predicted preference score at plan time,
   * with the share actually eaten. If the learner works, acceptance rises with predicted score.
   */
  learnerCalibration: { bucket: string; meals: number; acceptance: number | null }[];
  /** Acceptance by week since signup: does the plan get better as it learns each user? */
  acceptanceByUserWeek: { week: number; meals: number; acceptance: number | null }[];
  signals7d: { type: string; n: number }[];
  mostRejectedFoods: { food: string; n: number }[];
  mostEatenFoods: { food: string; n: number }[];
  reminders: { subscribedUsers: number; sent7d: number; opened7d: number };
  data: { catalogFoods: number; byQuality: { quality: string; n: number }[]; customFoods: number; recipes: number; estimatedLogShare: number | null };
  feedback: { ts: string; kind: string; message: string; rating: number | null; page: string | null }[];
}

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
 * POST   /meals/:id/eat  {portions?: Record<foodId, number>, time?, estimated?} -> DayPlan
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
 * POST   /recipes        RecipeInput    -> { food: Food }                   (home-cooked; macros/allergens/diet computed from ingredients)
 * PUT    /recipes/:id    RecipeInput    -> { food: Food }
 * POST   /events/open    {src}          -> { ok: true }                     (app opened from a reminder: src='push')
 * GET    /admin/metrics  (Bearer ADMIN_TOKEN) -> AdminMetrics
 * GET    /admin/events.csv (Bearer)     -> de-identified event export for offline analysis
 * POST   /log/parse      {text}         -> { items: ParsedItem[] }
 * POST   /log            {date, time, items:{foodId,portion,estimated?}[], now?} -> DayPlan
 * DELETE /log/:id?now=                  -> DayPlan
 * GET    /progress?days=30&today=       -> Progress
 * PUT    /weight         {date, kg}     -> { ok: true }
 * POST   /feedback       FeedbackInput  -> { ok: true }
 * POST   /account/recovery              -> { code: string }                (rotate; shown once)
 * POST   /account/restore {code}        -> Me                               (logs this device in)
 * POST   /account/logout                -> { ok: true }
 * GET    /account/export                -> JSON download
 * DELETE /account                       -> { ok: true }
 */
export const API_VERSION = 1;
