# Launch checklist: signups, costs, paywalls

Everything below is **$0** to launch. Signups are listed in the order you'll need them, and none are needed to develop locally.

## Live deployment

- URL: https://macromind.rkshatri.workers.dev (D1 database `macromind`, region ENAM)
- Deploys run from GitHub Actions (`.github/workflows/deploy.yml`) on every push to `main`, after tests pass.
  The repository secret `CLOUDFLARE_API_TOKEN` must be set (Settings → Secrets and variables → Actions).
- Worker secrets set: `ADMIN_TOKEN`, `VAPID_PRIVATE_JWK`. Public VAPID key and subject are in `wrangler.jsonc`.
- Workers AI is enabled (free daily allowance; the rule-based parser takes over if it runs out).

## Required to go live (one signup)

1. **Cloudflare account** (free): https://dash.cloudflare.com/sign-up
   ```bash
   npx wrangler login
   npx wrangler d1 create macromind          # copy the database_id into wrangler.jsonc
   npm run db:migrate:remote
   npm run deploy                            # → https://macromind.<your-subdomain>.workers.dev
   npx wrangler secret put ADMIN_TOKEN       # any long random string; unlocks /api/admin/metrics
   npx tsx scripts/vapid.ts                  # reminder keys: put VAPID_PUBLIC_KEY in wrangler.jsonc "vars", then:
   npx wrangler secret put VAPID_PRIVATE_JWK # paste the JSON; also set VAPID_SUBJECT to mailto:you@yourdomain
   ```
   Reminders (web push + a 15-minute cron trigger) are free: there's no push provider account to create.
   - Free tier: 100k requests/day, D1 5 GB and 5M reads/day. Workers Paid is **$5/month** if you outgrow it.
   - Enable AI food parsing by uncommenting the `ai` binding in `wrangler.jsonc`. Workers AI is free up to 10k "neurons"/day (roughly 1–2k parses), then pay-as-you-go. **This is the only usage-based cost that can grow with users.** Without it, the rule-based parser still works.

## Optional, later

| What | Cost | When |
|---|---|---|
| Custom domain (e.g. macromind.app) | ~$10–15/yr at Cloudflare Registrar | Before sharing publicly. Domains are the one thing you can't get free. |
| GitHub Actions CI (`.github/workflows/ci.yml`) | Free for private repos up to 2,000 min/month | Already set up |
| Email login / magic links (Resend) | Free 3k emails/month | When users ask to log in by email instead of a recovery code |
| Error monitoring (Sentry) | Free 5k errors/month | After launch. Workers observability logs are on by default and free. |
| USDA FoodData Central API key | Free | Only to expand the catalog. Open Food Facts (barcodes/search) needs no key. |
| Cloudflare Web Analytics | Free | Page-view analytics without cookies |

## No paywalls in the product today

MacroMind is free to use. Possible premium features later: grocery lists, a weekly planner, recipe import, coach sharing, Apple Health / Google Fit sync. Those integrations are free APIs but need native apps or developer accounts: Apple Developer is **$99/yr**, Google Play **$25 one-time**.

## Before inviting real users

- [ ] Deploy and set `ADMIN_TOKEN`
- [ ] Run the **Verify nutrients** workflow (Actions tab → Run workflow, apply = true), review `nutrient-report.md`, commit the corrected `data/foods.json`
- [ ] Add a custom domain (optional)
- [ ] Fill the placeholders in `/terms` ([State]) and `/privacy` ([privacy@yourdomain])
- [ ] Run a USPTO trademark search for "MacroMind" (free: tmsearch.uspto.gov) before buying a domain
- [ ] Optional: one-hour lawyer review of Terms/Privacy (~$300–500), and a registered dietitian review of `safetyRules` in `src/core/nutrition.ts`
- [ ] Turn on Cloudflare's free rate limiting rule for `/api/session` (dashboard → Security → WAF → Rate limiting) to stop bot signups
- [ ] Check `/api/admin/metrics` daily. North-star metric: **plan acceptance rate** (meals eaten as planned).
