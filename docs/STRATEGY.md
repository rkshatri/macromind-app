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
5. **Still TODO before scale:** verify catalog values against USDA FDC (needs network access + free key), and
   have a registered dietitian review the safety rules and targets (paid; ~a few hours of consulting).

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
