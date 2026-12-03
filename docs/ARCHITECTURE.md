# MacroMind architecture

## The product loop

```
 ┌──────────── plan ────────────┐
 │ schedule + targets + foods   │
 │ + learned preferences  ──►  optimizer ──► today's meals
 └──────────────────────────────┘                 │
        ▲                                         ▼
   learner (online)  ◄── signals ── user taps: Ate · Swap · Skip · Not today · quick log · weigh-in
```

Every tap is a training signal. The learner updates immediately, so tomorrow's plan (and today's
re-plan) reflects it. Signals also improve the population model, which is what new users start from.

## Why not the old design (PPO in a simulated day)

| Old (resume project) | New (product) | Why |
|---|---|---|
| PPO agent trained offline in a hand-made hunger simulator | Deterministic optimizer + online Bayesian bandit | The simulator's reward isn't what real users want, so PPO can't learn from real taps without a retraining pipeline and lots of data. A bandit learns from the first tap and is explainable. |
| Python, PyTorch, SB3, Ollama, FAISS | TypeScript on Cloudflare Workers + D1 | Free hosting, no cold starts, scales by usage. PyTorch needs a paid always-on server. |
| One pantry JSON, one user | Multi-user, anonymous-first accounts | Real users. |
| LLM explains plans (RAG) | Template "why" lines; LLM only for messy food text | Explanations must be instant and free. The LLM goes where rules are weakest: parsing "a big bowl of my mom's dal". |

The event log keeps every (context, plan, outcome) row with planner diagnostics, so a future
offline-trained policy (contextual bandit or RL) can be evaluated off-policy before it ships.

## Components

```
src/
  shared/types.ts      API contract (web ↔ worker)
  core/                pure TypeScript, no I/O, fully unit-tested
    nutrition.ts       Mifflin-St Jeor, targets, adaptive TDEE (energy balance from logs + weigh-ins)
    schedule.ts        wake/sleep/work/workouts → meal slots (incl. pre/post-workout), learned timing
    planner.ts         combo search + portion fitting + day-level coordinate descent
    learner.ts         hierarchical Thompson-sampling bandit, portion and timing learning
    parser.ts          rule-based NL food parser (fallback + LLM grounding)
    validate.ts        hard/soft plan validator (allergens, diet, never-list, portions; kcal/protein tolerance)
    recipe.ts          home-cooked recipes → per-serving food (macros, allergen union, diet intersection)
  worker/              Cloudflare Worker (Hono)
    index.ts           routes, validation (zod), CSRF and size guards
    auth.ts            anonymous sessions (httpOnly cookie, hashed tokens), recovery codes
    plan.ts            generate / hydrate / replan / alternatives
    userdata.ts        profile, schedule, my foods, preference persistence
    foods.ts           bundled catalog, custom foods, Open Food Facts search + barcode
    parse.ts           Workers AI (optional) + rule parser
    progress.ts        daily totals, streaks, adherence, adaptive TDEE refresh
    admin.ts           founder metrics: funnel, cohorts, learner calibration, data quality; de-identified CSV
  web/                 React SPA (PWA), served as static assets by the same Worker
data/foods.json        curated 268-food catalog (USDA-derived), bundled into the Worker
migrations/            D1 schema
```

One Worker serves both the API (`/api/*`) and the static app, so there's one deploy and one domain.

## The learner

Appeal of food *f* in slot *s* for user *u*:

`score = G[f] + G[f,s] + U[u,f] + U[u,f,s]`

- G terms come from everyone and U terms are personal offsets. Each term is a Gaussian belief.
- Updates use backfitting: each level learns the residual the levels above don't explain.
- Precision is capped. That works as a forgetting factor, so tastes can drift.
- Planning draws one Thompson sample per term. Uncertain foods sometimes win (exploration), and known favorites usually win (exploitation).
- Rewards: ate +1, ate with portion edit +0.8, quick-logged +0.7, chosen in swap +1, swapped away −0.4, skip −0.15, "not today" −0.8, "never" −2.
- Portions: an EMA of actual/suggested per food shifts default portions.
- Timing: an EMA of when the user actually eats each slot pulls the schedule toward their habits.
- Energy: adaptive TDEE = mean logged intake − weight slope × 7700 kcal/kg. It's blended with the formula by data confidence and clamped to ±30%, and targets update automatically.

`tests/core.test.ts` includes a simulated user (loves some foods, hates others). It verifies that loved foods come to dominate the plan within about 2 weeks.

## The planner

1. **Slots.** From the schedule: breakfast, lunch, dinner, snacks in the largest gaps, pre-workout fuel, and a protein-weighted post-workout meal. Slots avoid workout and busy blocks, and meals inside work hours prefer quick foods.
2. **Per-slot candidates.** Meals are 1 main + 0–2 sides, and snacks are 1–2 items. Pools are the user's kept foods first, plus at most 3 suggestions. Portions are fit by discrete coordinate descent on a weighted relative macro loss; protein under-shoot is penalized most.
3. **Day-level search.** Coordinate descent over slot choices, then portion refinement across the whole day. Penalties apply to duplicates, more than one new food per day, unusual portions and lopsided meals.
4. **Replanning.** After a deviation, only future meals are re-optimized toward what's left. There's a stickiness bonus so plans don't churn, and untapped past meals count as eaten, so a forgotten tap doesn't produce a giant dinner.

## Scaling notes

- Free tier: Workers 100k requests/day, D1 5 GB and 5M row reads/day. A plan generation is about 10 queries, so roughly 2–5k daily active users fit for $0.
- Next bottlenecks, in order:
  1. Move `pref_global` updates to a queue or cron batch (fewer write conflicts).
  2. Cache population beliefs in KV.
  3. Paid Workers ($5/mo) for higher limits.
- No server state outside D1, so the Worker scales horizontally by default.
