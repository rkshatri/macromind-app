# MacroMind

**Your meals, planned in 10 seconds a day, from foods you actually keep. It learns from what you eat.**

Tell MacroMind your goal and your day (work, workouts, sleep), then pick the foods you keep at home.
Every morning you get a day of meals that hits your calories and protein, timed around your schedule.
Tap **Ate**, **Swap** or **Skip**. Each tap teaches it your tastes, portions and timing, and the rest
of the day rebalances automatically. Log weigh-ins and it learns your real calorie burn.

- **Stack:** React (PWA) + Cloudflare Workers (Hono) + D1 (SQLite), optional Workers AI
- **Cost:** $0 to run on free tiers. See [docs/LAUNCH.md](docs/LAUNCH.md) for signups and paywalls.
- **How it works:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Run locally (no accounts needed)

Requires Node 20+.

```bash
npm install
npm run build          # build the web app into dist/
npm run db:migrate     # create the local D1 database
npm run dev:api        # API + app at http://127.0.0.1:8787
```

For frontend hot reload, run `npm run dev:web` in a second terminal and open http://localhost:5173. It proxies `/api` to the Worker.

## Tests

```bash
npm test                       # unit tests: nutrition, schedule, planner, learner (simulated user), parser
npx tsx scripts/smoke.ts       # end-to-end API walkthrough against a running dev server
npx tsx scripts/push-test.ts   # web push e2e with a fake push service (needs .dev.vars from scripts/vapid.ts + PUSH_ALLOW_LOCAL=1, wrangler dev --test-scheduled)
npm run validate:foods         # food catalog sanity checks
npx tsx scripts/debug-plan.ts vegan   # print a plan + candidate options for a synthetic user
node scripts/ui-check.mjs             # screenshots of every screen (light/dark) + console errors
node scripts/ui-flow.cjs              # real taps: onboarding, ate, swap, quick log, feedback
```

## Deploy

See [docs/LAUNCH.md](docs/LAUNCH.md). In short: `npx wrangler login`, `npx wrangler d1 create macromind`, then `npm run db:migrate:remote` and `npm run deploy`.

## Founder metrics

Open `/admin` and paste `ADMIN_TOKEN` (16+ chars): funnel, cohort retention, plan quality, learner calibration, reminder opens, data-quality mix, feedback, and a de-identified events CSV. The same data is at `GET /api/admin/metrics` with `Authorization: Bearer $ADMIN_TOKEN`.

### Nutrient verification

`npx tsx scripts/verify-usda.ts <sr-legacy-csv-dir> [--apply]` compares the catalog with USDA FoodData Central and writes `docs/nutrient-report.md`. Or run the manual **Verify nutrients** GitHub Action, which downloads the dataset itself.
