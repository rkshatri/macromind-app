# MacroMind strategy notes

## Positioning

**Trackers make you record. MacroMind decides, and the plan becomes the log.**

| | Does the work for you | Built on what you already have | Learns from what you actually eat | Adapts targets to real burn |
|---|---|---|---|---|
| MyFitnessPal / Lose It | ✗ (you search + log) | ✗ | ✗ | ✗ |
| Cal AI and photo loggers | Partly (logging) | ✗ | ✗ | ✗ |
| MacroFactor | ✗ (logging) | ✗ | ✗ | ✓ (best in class) |
| Eat This Much | ✓ (plans) | Partly (recipe DB) | ✗ (static generator) | ✗ |
| **MacroMind** | ✓ plan + one-tap confirm | ✓ your foods, your schedule | ✓ bandit per user + population | ✓ |

Honest read: no single column is unique. Adaptive TDEE is MacroFactor's; auto-plans are Eat This Much's.
The product is the **combination**: a closed loop where the plan is the default, deviations are the
signal, and confirming a whole day is one tap.

**Moat over time:** the dataset of *planned vs actually eaten* (what people accept, swap, skip, and when).
Loggers only see what was eaten. Planners never see whether the plan was followed. We see both, which
is the data needed to predict what a person will actually eat.

## Beachhead (decided: lifters & meal-preppers)

People who eat a repeating set of foods and care about protein: lifters, meal-preppers, busy
professionals on a cut. They have the most to gain (logging the same foods daily is the most tedious),
and the plan-from-your-foods model fits them best. Weak fit: people who mostly eat out.

## Why a bandit, not "RL"

- PPO-style RL needs a simulator or many episodes per user. The old simulator's reward (made-up hunger) isn't
  what users want, and exploring aggressively with someone's food intake is a bad experience.
- A contextual bandit *is* reinforcement learning's simplest form (act → reward → update, with exploration),
  and it fits the data we have: one decision per meal and immediate feedback.
- Hard nutrition constraints live in the optimizer, not the learner. Preferences choose *which* foods;
  they can never break targets or allergy rules.
- Path to fuller RL: once we have logged (context, plan, outcome) at scale, train a sequential policy offline
  (e.g. one optimizing 30-day adherence rather than per-meal acceptance) and evaluate it off-policy against the
  logged data before shipping. Requires logging action propensities (TODO).

## Validation layers

1. **Every plan, at runtime:** hard constraints (allergens, diet, never-list, portion bounds) are filtered in and
   re-validated after. Violations are stripped and logged (`plan_violation` must stay 0). Soft misses
   (±10% kcal, ≥85% protein, meal size) are logged as a quality metric.
2. **CI benchmark:** 120 personas (diet × allergies × body × schedule × meals/day). Currently 0 hard
   violations, 98% within tolerance. Known gap: vegan + no wheat + no soy (needs pea-protein foods).
3. **Learning simulation:** a synthetic user with fixed tastes; loved foods must dominate within ~2 weeks.
4. **Outcomes in production:** acceptance rate, one-tap confirms, D1/D7 retention, weight-trend vs goal.
5. **Nutrient data provenance:** every food carries a `quality` label shown in the UI: `usda_verified`,
   `reference` (curated from USDA-typical values, not yet machine-checked), `recipe_estimate` (mixed dishes and
   user recipes, summed from ingredients), `label` (Open Food Facts barcode/package data), `ai_estimate`, `user`.
   `scripts/verify-usda.ts` + the manual "Verify nutrients" workflow compare the catalog against USDA SR Legacy
   (public domain, no key) and can correct confident matches. **Not yet run**: needs one manual trigger.
6. **Still TODO before scale:** run the USDA verification and review its report; have a registered dietitian
   review the safety rules and targets (paid; a few hours of consulting).

## Why not just an LLM chat that remembers my preferences?

A chat model can write a plausible meal plan. It's the wrong tool for the *daily loop*:

- **Arithmetic and constraints.** LLMs approximate totals and occasionally drop an allergen rule. Our optimizer
  hits targets exactly (benchmark: 98% within ±10% kcal, 0 hard violations over 120 personas) and a validator
  checks every plan before it's shown.
- **State, not memory.** "Remembers my preferences" means a few lines of text. We keep a structured record of
  every plan vs what was eaten, weight trend, timing and portion habits, and adapt calorie targets from real data.
- **Zero prompting.** The plan is already there each morning; one tap confirms the day. Chat needs you to ask,
  read, and re-type what you ate.
- **Cost.** A plan costs milliseconds of CPU (free tier), not an LLM call per user per day.
- **Where an LLM does help:** parsing messy text ("2 eggs and half a bagel"), which we use it for, grounded
  against our food DB. **Honest threat:** a general assistant with tools and memory could copy this loop; our
  defence is the planned-vs-eaten dataset and the one-tap habit, not the algorithm.

## Real-world logging: barcodes, home cooking, uncertain portions

- **Barcode:** camera scan (native BarcodeDetector, lazy-loaded fallback) → Open Food Facts → `label` quality, with
  allergens and 6 extra nutrients when the label has them.
- **Home cooking:** recipe builder. Add ingredients for the whole pot and the number of servings; per-serving
  macros, allergens (union) and diet tags (intersection) are computed. Optional cooked weight enables "I ate 350 g".
- **Portions:** every item has a stepper (½ to 3×); typed "2 servings / half a…" is parsed; "Not sure?" quick picks
  (¾, 1, 1½, 2) with a hand-size guide mark the log as `estimated`. Estimated logs don't teach portion habits,
  and adaptive TDEE (intake vs weight trend) absorbs consistent under/over-logging over time.

## Admin, analytics, eval

`/admin` (bearer token, `ADMIN_TOKEN` secret): activation funnel, D1/D7/D30 cohort retention, daily actives,
plan quality (violations, soft misses, swap rate), **learner calibration** (predicted preference bucket vs actual
eaten share: if the bandit is learning, higher buckets get eaten more), acceptance by user-week, reminder
open rates, data quality mix, recent feedback. De-identified events CSV (hashed ids, no payloads) for offline eval.

## Safety and legal posture

- **FDA:** general-wellness product (healthy eating and weight management for healthy adults). No disease
  claims: we never say "manage diabetes" or "treat" anything. Conditions only make plans *more conservative*.
- **Age:** 18+ only (rejected server-side). Avoids COPPA and minors' weight-loss risk.
- **Health data:** explicit consent, versioned and timestamped, before any health data is saved.
  No ads, no third-party trackers, no selling, and no sharing for advertising (the FTC Health Breach
  Notification Rule and the GoodRx/BetterHelp/Flo enforcement actions all involve exactly this).
  Washington's My Health My Data Act and similar state laws: consent, access, deletion (built), plus a
  consumer health data privacy policy (drafted). GDPR (if EU): health is special-category data and needs
  explicit consent (built) plus a lawful basis and DPA review before marketing in the EU.
- **Allergens:** hard filter; unknown allergens are excluded for allergic users; the Terms say users must still check labels.
- **Food data:** USDA is public domain; Open Food Facts is ODbL, so we attribute it, and our cached OFF data is a
  derived database subject to share-alike if we redistribute it.
- **Name:** "MacroMind" was the name of the company that became Macromedia (1984). Run a USPTO/TESS
  trademark search before spending on brand or a domain.
- **Recommended before public launch:** one-hour lawyer review of Terms/Privacy (~$300–500), entity formation (LLC).

## Daily habit design

- **Morning (optional):** the plan is already there. Nothing to do.
- **During the day:** tap only when you deviate (swap, quick log). Eating as planned needs no tap.
- **Evening:** one tap: "Ate the rest as planned?" That's the whole daily cost.
- **Weekly:** weigh-ins drive adaptive targets.
- **Reminders (built):** opt-in web push, morning (plan ready) and evening (only if meals are pending). Empty pushes, so
  no content goes through Apple/Google; the device fetches the text from us. iOS needs Add to Home Screen (16.4+).
- **Meal prep (built):** pin a meal and it repeats daily; portions re-fit and the rest of the day plans around it.

## Business model (decided: free until traction, ~1,000 WAU; then revisit)

Free core loop (needed for the data moat). Candidate Pro tier ($5–8/mo): weekly plan + grocery list
generated from your foods, meal-prep batching, multiple schedules, export to coaches. B2B2C option:
coaches/trainers plan for clients with the same engine.
