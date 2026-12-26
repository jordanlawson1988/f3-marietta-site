# F3 Marietta Website

The website for F3 Marietta, a region of F3 Nation: f3marietta.com.

## Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Database**: Neon Postgres (`@neondatabase/serverless`), shared with the f3-automation project
- **Auth**: Better Auth, for the admin console only. PAX have no accounts.
- **AI**: Anthropic Claude through `@anthropic-ai/sdk`
- **Other**: Slack Web API (backblast ingestion), Vercel Blob (photos)
- **Hosting**: Vercel. `develop` deploys a preview, `main` deploys production.

## Running it

```bash
npm ci
npm run dev          # http://localhost:3000
npm run test:unit    # node:test
npm run test:e2e     # Playwright
npm run lint
npm run build        # runs the glossary sync first
```

The app reads its configuration from `.env.local`:

| Variable | Used for |
|---|---|
| `DATABASE_URL` | Neon connection string |
| `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` | Admin sign-in |
| `ANTHROPIC_API_KEY` | Every AI feature. Without it they fall back or switch off. |
| `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET` | Reading backblasts from Slack |
| `CRON_SECRET` | Bearer token the scheduled jobs require |
| `BLOB_READ_WRITE_TOKEN` | Storing backblast photos |
| `NEXT_PUBLIC_SITE_URL` | Absolute links and metadata |
| `AI_MONTHLY_BUDGET_USD` | Optional. What the site may spend on Claude per calendar month (default 5, the account's own limit). |
| `VERCEL_DEPLOY_HOOK_URL` | Optional. Lets the weekly glossary job rebuild the site. |

Do not run a local server against production with the real Slack or deploy-hook values: a
scheduled-job route called locally does the real thing. Use the Neon `ci` branch for local work and tests.

## How the content gets there

- **Backblasts** arrive from Slack (`/api/slack/events`), with a nightly reconcile (`/api/slack/reconcile`) that
  catches anything the webhook missed.
- **The workout schedule and regions** are edited in the admin console (`/admin`).
- **The glossary** (`data/f3Glossary.ts`) is generated on every build from the F3 Nation Codex plus the
  markdown in `data/content`. A weekly job rebuilds the site when the Codex changes.
- **FAQ, gear guides and famous beatdowns** are markdown in `data/content`. They ship with a deploy; the
  admin KB screen is read-only on the live site.

Database changes live in `supabase/migrations` (the folder name is historical; the database is Neon).
`scripts/neon-schema.sql` is the full schema.

## AI features

Model IDs and effort levels are declared once in `src/lib/constants/aiModels.ts`. The client, error
handling and fallbacks are in `src/lib/claude.ts`.

| Feature | Model | Where |
|---|---|---|
| Home-page search answers | Claude Sonnet | `/api/search`, `/api/search/answer`, `src/lib/search` |
| AMA widget | Claude Haiku | `/api/assistant` |
| Beatdown Builder | Claude Opus | `/api/beatdown/*`, `src/lib/beatdown` |
| Nightly beatdown knowledge rebuild | Claude Opus | `src/lib/beatdown/buildKnowledge.ts` |
| Instagram captions, newsletter drafts | Claude Sonnet | `/api/cron/generate-*` (run on demand; drafts need approval) |

**Knowledge search.** One in-memory BM25 index over the glossary, FAQ, guides, site pages, the live
schedule and recent backblasts (`src/lib/search`). There is no vector database. Because keyword search
misses a question worded unlike the FAQ, the whole FAQ also rides in the cached prompt, so the model
matches on meaning. Retrieval is guarded by the golden questions in `tests/searchCorpus.test.ts`; answer
quality is measured by a live eval that includes held-out questions:

```bash
ANTHROPIC_API_KEY=... npx tsx scripts/evalSearchAnswers.ts held-out
# the same questions on another model, with each answer printed:
ANTHROPIC_API_KEY=... EVAL_MODEL=claude-haiku-5-5 EVAL_ANSWERS=1 npx tsx scripts/evalSearchAnswers.ts held-out
```

The eval spends from the account's monthly limit; its summary line says how much.

**Why the search is on Sonnet (tested 2026-12-25).** Right-FAQ answers on the 25 held-out questions:
Sonnet 25 and 24 over two runs; Haiku 23, 25 and 23, and 24 and 23 with more thinking. On the 30 tuned
questions: Sonnet 29, Haiku 28. Haiku's misses were confident answers built on a glossary term that only
shared a word with the question (a man who "hasn't worked out since college" was told he was a Kotter).
Haiku costs about a twentieth as much (0.03 cents an answer in the eval against 0.8) and answers in 1.0
seconds against 1.7. Sonnet stays because the search is the front door for first-timers and its cost fits
the budget at this site's traffic. If `/admin/ai` shows the search spending more than about $2 in a month,
moving `siteSearch` to Haiku in `src/lib/constants/aiModels.ts` is a one-line change.

**Usage log and budget.** Every AI request writes one row to `ai_events`: the feature, how it ended, the
tokens and an estimated cost, and for the search and the widget the question as typed. It never stores who
asked. The admin page `/admin/ai` reads it: use and cost by feature, the questions the knowledge base did
not cover, and builder use.

The Anthropic account has a $5 monthly spend limit; past it the API refuses every call until 00:00 UTC on
the 1st. The site keeps its own count against the same figure (`AI_MONTHLY_BUDGET_USD`) so it steps down
on purpose: when the month's spend reaches the budget, or the search, widget and builder have used a fifth
of it in 24 hours, they stop calling the model and serve knowledge-base results and template drafts. The
count covers only what this site spent; calls made with the same key from a laptop or another app show
only in the Anthropic console. Rough costs: a builder draft 10 cents, a search answer 3 cents cold, a
widget answer a tenth of a cent, a knowledge rebuild about 20 cents.

## Scheduled jobs

Declared in `vercel.json`: the nightly Slack reconcile (which also prunes the usage log and, at most once
a week, rebuilds the builder's knowledge), the Slack user sync, the weekly glossary check, and the two monthly recaps.

## Shipping

Feature branch, then a pull request to `develop` (preview), then `develop` to `main` (production). Run
`npx tsc --noEmit`, `npm run build` and `npm run test:unit` before either. The repository rejects
force-pushes.
