# Feature Status — F3 Marietta

> Living tracker of feature progress and completeness. Last updated: 2026-05-18

## Feature Summary

| Feature | Status | Notes |
|---------|--------|-------|
| Homepage | Complete | Hero, What is F3, Who is F3 Marietta, 5 Core Principles, CTA |
| About Page | Complete | Region story, mission, community info |
| Workouts Schedule | Complete | Dynamic from DB, region filtering, day-of-week highlighting |
| Backblasts | Complete | Slack ingestion, list with pagination, detail view |
| AI Assistant (AMA) | Complete | Floating widget, glossary lookup, Claude Haiku 5.5 grounded in the shared knowledge search, rate limited |
| Home-page AI search | Complete (2026-12-24) | "Ask F3 Marietta" under the hero: knowledge-base results (/api/search) plus a Claude Sonnet 5.6 answer (/api/search/answer) labeled knowledge / general / off-topic |
| Glossary (Lexicon/Exicon) | Complete | 353K CSV, searchable, linked from assistant |
| Contact Page | Complete | Contact form via Resend |
| New Here / FNG / What to Expect | Complete | Onboarding pages for new PAX |
| Community Page | Complete | Community info and links |
| Admin Dashboard | Complete | Authenticated layout, sidebar nav, login screen |
| Admin Workout Manager | Complete | CRUD for workout schedule, region management, calendar grid |
| Admin Region Manager | Complete | CRUD for regions, sort order, primary/active flags |
| Admin Knowledge Base | Complete (local editing) | File management for knowledge docs. Saves work in local development; the live site is read-only (Vercel) and says so, edits ship with a deploy |
| Instagram Automation | Complete | AI-generated captions from backblasts, approve/reject/edit flow |
| Newsletter Automation | Complete | AI-generated weekly newsletters, Slack publishing |
| Slack Integration | Complete | Event ingestion, user sync, daily reconciliation |
| Authentication (Better Auth) | Complete | Email/password, session management, middleware cookie check |
| AI Beatdown Builder | Complete | Q tool: generates customizable workouts using AO context, past backblasts, famous F3 beatdowns, and the Exicon. Mobile + desktop friendly, printable. |
| Admin Dashboard Analytics | Complete (2026-05-18, FNG roster added 2026-05-19) | YTD KPIs + BI-style drill-downs (/admin/analytics): overview + AO/PAX detail pages, URL-driven filters, CSV export. Phase 0 data fixes: COALESCE name resolution, event_date backfill, pax_alias_map. FNG roster page (/admin/analytics/fngs) shipped 2026-05-19 via explicit scope override — list of FNGs by date/AO/name + range/all-time totals; retention/cohort analysis still Phase 2 backlog. Remaining Phase 2 backlog: cohort retention, FNG retention/cohort, AO health composite. |
| Backblasts Newsfeed | Deprioritized | Scrolling/auto-rotating feed of recent backblasts on the homepage. Not needed right now. |
| Upcoming Events | Deprioritized | CSAUP/convergence/2nd-F event display. Handled via the Workout builder for now. |

## Route Inventory

### Public Pages (11)
- `/` — Homepage
- `/about` — About F3 Marietta
- `/workouts` — Dynamic workout schedule
- `/backblasts` — Paginated backblast list
- `/backblasts/[id]` — Individual backblast detail
- `/glossary` — Lexicon/Exicon search
- `/contact` — Contact form
- `/new-here` — New PAX guide
- `/fng`, `/what-to-expect` — folded into `/new-here` on 2026-12-26; both redirect there (next.config.ts)
- `/community` — removed 2026-12-26; redirects to `/about`

### Admin Pages (12)
- `/admin` — Region Ops. dashboard
- `/admin/analytics` — BI overview: KPIs, charts, URL-driven filters, CSV export
- `/admin/analytics/ao/[slug]` — AO detail: posts over time, top PAX, Q rotation
- `/admin/analytics/pax/[slug]` — PAX detail: streak, AO distribution, Q'd workouts
- `/admin/analytics/fngs` — FNG roster: by date, AO, name; range + all-time totals
- `/admin/analytics/export` — CSV export (overview / ao / pax / raw scopes)
- `/admin/aliases` — PAX alias CRUD
- `/admin/workouts` — Workout schedule manager (calendar grid)
- `/admin/regions` — Region CRUD
- `/admin/kb` — Knowledge base file manager
- `/admin/drafts` — Pending Instagram drafts
- `/admin/drafts/history` — Draft history (approved/rejected/posted)
- `/admin/newsletter` — Newsletter management

### API Routes (23)
- `/api/auth/[...all]` — Better Auth catch-all handler
- `/api/assistant` — AI assistant (Claude Haiku + knowledge search)
- `/api/search` — knowledge search results (GET ?q=)
- `/api/search/answer` — AI answer for the home-page search (POST)
- `/api/slack/events` — Slack event webhook (backblast/preblast ingestion)
- `/api/slack/reconcile` — Daily Slack data reconciliation (cron)
- `/api/slack/sync-users` — Daily Slack user profile sync (cron)
- `/api/cron/generate-drafts` — Generate Instagram drafts from backblasts (cron)
- `/api/cron/generate-newsletter` — Generate weekly newsletter (cron)
- `/api/admin/workouts` — Workout CRUD (GET, POST)
- `/api/admin/workouts/[id]` — Workout update/delete (PUT, DELETE)
- `/api/admin/workouts/bulk` — Bulk workout operations
- `/api/admin/regions` — Region CRUD (GET, POST)
- `/api/admin/regions/[id]` — Region update/delete (PUT, DELETE)
- `/api/admin/drafts` — Instagram draft list (GET)
- `/api/admin/drafts/[id]` — Draft detail/update (GET, PUT)
- `/api/admin/drafts/[id]/approve` — Approve draft (POST)
- `/api/admin/drafts/[id]/regenerate` — Regenerate draft with Claude (POST)
- `/api/admin/drafts/[id]/reject` — Reject draft (POST)
- `/api/admin/kb/files` — Knowledge base file list (GET)
- `/api/admin/kb/file` — Knowledge base file upload/delete
- `/api/admin/newsletter` — Newsletter list/create (GET, POST)
- `/api/admin/newsletter/[id]` — Newsletter detail/update (GET, PUT)
- `/api/admin/newsletter/[id]/approve` — Approve and post newsletter (POST)

## Data Flows

### Backblast Pipeline
1. PAX posts workout recap in Slack AO channel
2. F3 Nation bot formats it as a backblast message with metadata
3. Slack Events API sends webhook to `/api/slack/events`
4. App verifies signature, normalizes message, upserts to `f3_events`
5. Child records (attendees, Qs, blocks) are upserted
6. Backblasts page is revalidated
7. (Cron) `generate-drafts` creates Instagram caption draft via Claude
8. Admin reviews/approves draft in dashboard

### Newsletter Pipeline
1. (Cron) `generate-newsletter` queries recent backblasts
2. Claude generates newsletter content in Slack mrkdwn format
3. Admin reviews/edits in dashboard
4. On approve, newsletter is posted to Slack channel via `postNewsletter()`

### AI Assistant Flow
1. User types question in floating widget
2. Direct glossary match check (Lexicon/Exicon) — instant response if found
3. Otherwise: knowledge search (src/lib/search) for context + Claude Haiku 5.5 call
4. Response includes related glossary entries and page links

## Potential Future Work
- Automated Slack posting of Instagram drafts (currently manual)
- Preblast notifications
- Multi-region support (out of scope per planning agent)

> Note (2026-05-14): "Event attendance tracking/analytics" and "PAX leaderboard from backblast data" were moved into active development — now shipped as Admin Dashboard Analytics (complete 2026-05-18). Boundary intentionally lifted by Jordan (explicit scope override).

## Roadmap (2026-05-18)

In priority order:
1. **Backblasts Newsfeed** — Deprioritized
2. **Upcoming Events** — Deprioritized (handled via Workout builder)

Completed since last roadmap: AI Beatdown Builder, basic Admin Dashboard YTD analytics, Admin Dashboard Analytics (full BI surface — 18-task implementation).
