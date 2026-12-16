# AccessPatch

**Open-source accessibility that actually fixes your code — not an overlay.**

AccessPatch finds WCAG 2.2 AA issues on your site, opens pull requests that fix
them in your source code, keeps monitoring for regressions, and produces dated
compliance evidence (EAA / EN 301 549 / ADA).

**Live demo:** [free public scan](https://accesspatch.sliplane.app/scan) · [dashboard](https://accesspatch.sliplane.app/)

> Self-host the whole application with Docker Compose — API, worker, Postgres
> and dashboard — or run pieces locally. See [docs/SPEC.md](docs/SPEC.md) for
> the product specification.

## Why AccessPatch

Accessibility "widgets" inject a script at page load. They do not change your
source, and they do not hold up against legal scrutiny. Scanners tell you what
is wrong but leave the fixing to you.

AccessPatch does the fixing in your repository:

- **Fixes live in your code.** A pull request, reviewed by a human, merged into
  your branch. If you cancel any hosted plan, the fixes stay.
- **You can self-host.** The core is open source under AGPL-3.0.
- **Continuous monitoring.** Scheduled scans catch regressions.
- **Compliance evidence.** Dated, per-page reports mapped to WCAG 2.2 AA and EAA.

## Features

- Rule engine with WCAG rules: `html-has-lang`, `document-title`, `image-alt`,
  `link-name`, `button-name`, `form-label`, `iframe-title`, `th-scope`, `skip-link`,
  `positive-tabindex`, `empty-heading`, `heading-order`, `meta-viewport`,
  `input-image-alt`, `meta-refresh`, `aria-hidden-focus`
- **Playwright + axe-core URL scanner** (`packages/scanner`): renders pages in
  headless Chromium and runs axe-core, mapped to WCAG issues
- **Public scan demo**: `/scan` page and `POST /api/public/scan` — no account
  needed; scans one public URL with static rules, rate-limited per IP, with
  SSRF-safe URL validation and redirect checks, shareable result links and
  optional email capture (optional lead-notification email to `LEAD_NOTIFICATION_EMAIL`)
- **First-party usage analytics**: anonymous pageview beacon on the site,
  per-IP rate limits on every public endpoint, an admin stats endpoint
  (`GET /api/admin/analytics`) covering scans, pageviews, leads and top pages,
  an **Admin overview** panel at `/admin` for admin-token sessions (projects,
  users, active days and lead CSV export)
- **SEO / use-case guide pages** in `apps/site`: free checker, EAA for
  ecommerce, accessiBe alternative and scanner alternative, with sitemap and
  robots.txt
- **MCP server** (`packages/mcp`): stdio server with `scan_url`, `scan_site`,
  `scan_html`, `fix_html`, `list_fixes` and `list_rules` tools for AI coding
  agents ([docs/MCP.md](docs/MCP.md)); published on npm as
  [`@accesspatch/mcp`](https://www.npmjs.com/package/@accesspatch/mcp)
- **Fixers**: `fixImageAlt` adds an empty `alt` attribute to images missing one;
  `fixHtmlLang` sets `lang` when an explicit language is provided;
  `fixDocumentTitle` adds or fills `<title>`; `fixIframeTitle` adds iframe titles;
  `fixFormLabel` adds `aria-label` from placeholders; `fixTableHeaderScope` adds
  `scope` to `<th>`; `fixSkipLink` inserts a skip link; `fixPositiveTabindex`
  resets positive `tabindex` to 0; `fixMetaViewport` removes zoom-blocking
  viewport directives; `fixInputImageAlt` labels image inputs;
  `fixAriaHiddenFocus` removes `aria-hidden` from elements with focusable
  content; `fixHtml` applies all fixers
- `accesspatch scan <url|file> [--render] [--json]` CLI
- `accesspatch crawl <url> [--max-pages N] [--json]` CLI: same-origin site crawl
  with static rules
- `accesspatch fix <file|dir> [--write]` CLI
- **English landing site** in `apps/site` (deployed to GitHub Pages)
- GitHub Action (`.github/workflows/accesspatch-fix.yml`) that runs the fixer and
  opens a pull request
- **Fastify API** (`apps/api`) with token auth: projects, targets, scans, issues,
  fixes and reports; scan runner with daily/weekly scheduler and regression history
- **Compliance reports** (`packages/report`): dated HTML report mapped to
  WCAG 2.2 AA, EAA / EN 301 549 and ADA, exportable as PDF (authenticated and
  through public share links)
- **Persistence** (`packages/store`): in-memory or Postgres (`DATABASE_URL`),
  migrations applied at startup
- **React dashboard** (`apps/web`): projects, targets, issues, fixes, reports,
  invites, digests, audit activity and evidence packs; warm onboarding and
  empty/demo states on first run; served by the API from `apps/web/dist`
- **Agency white-label**: per-project brand name and color on reports, plus
  public share links (`GET /share/reports/:token`)
- **User accounts and access control**: email/password accounts with sessions,
  profile name, password change, self-service password reset by email,
  project invitations by email with single-use links, session
  listing/revocation, per-project membership and `owner` / `editor` / `viewer`
  roles managed from the dashboard, plus rate limiting on auth endpoints (the
  `ACCESS_PATCH_TOKEN` remains an admin token for automation)
- **Usage visibility**: `GET /api/projects/:id/usage` and the dashboard plan
  panel show targets and 24h scans against plan limits
- **Email digests and alerts**: per-project daily or weekly summaries of new,
  fixed and regressed issues sent to project members (opt-in; manual **Send
  digest now** button and `POST /api/projects/:id/digest`); scans also email
  project members immediately when issues regress
- **Project audit log**: project, member, target, scan, fix, report,
  integration and plan activity is recorded with actor and timestamp, shown
  in the dashboard **Recent activity** panel and served by
  `GET /api/projects/:id/audit`
- **Agency evidence pack**: `GET /api/projects/:id/evidence` and the dashboard
  **Download evidence pack (ZIP)** button export project metadata, targets,
  issues, scans, fixes, HTML reports and the audit log as CSV + JSON
- **GitHub pull-request fixes**: token or GitHub App authentication, push
  webhooks, and an **Open pull request** button in the dashboard
- **WordPress integration** (`packages/wordpress`), **Shopify integration**
  (`packages/shopify`), **Ghost integration** (`packages/ghost`) and **Drupal
  integration** (`packages/drupal`): apply fixers to pages through the CMS APIs
  (WordPress/Shopify REST, Ghost Admin API, Drupal JSON:API)
- **Plans and billing** (`packages/billing`): `free` / `pro` / `agency`
  target limits, schedule permissions and daily scan quotas, Checkout and
  Billing Portal sessions, webhook-driven plan changes via **Creem**
  (Merchant of Record, Serbia-friendly) or Stripe
- Unit tests

## Quick start

Requires Node 22 and pnpm 10 (both available through corepack).

```bash
corepack pnpm install
corepack pnpm build
corepack pnpm test

# once, for the browser-based scanner:
pnpm --filter @accesspatch/scanner exec playwright install chromium

# scan a local HTML file (static rules) or a URL
node apps/cli/dist/index.js scan examples/bad.html
node apps/cli/dist/index.js scan https://example.com --json

# scan in a real browser with axe-core
node apps/cli/dist/index.js scan examples/bad.html --render
node apps/cli/dist/index.js scan https://example.com --render --json

# apply available fixes (dry run first; add --write to apply)
node apps/cli/dist/index.js fix examples/bad.html
node apps/cli/dist/index.js fix examples/bad.html --write
```

The `scan` command exits with code `1` when issues are found (useful in CI).

### Run the API

```bash
# in-memory store (nothing persists)
node apps/api/dist/server.js

# Postgres (migrations run on startup)
DATABASE_URL=postgresql://127.0.0.1/accesspatch_dev \
  ACCESS_PATCH_TOKEN=secret node apps/api/dist/server.js
```

Environment: `PORT` (3000), `HOST`, `DATABASE_URL`, `ACCESS_PATCH_TOKEN`
(admin token; required for `/api/*` except health, auth and webhooks when set),
`ACCESS_PATCH_REGISTRATION=0` (disable user signups), `PUBLIC_URL`
(used for Stripe checkout redirect URLs, password reset links and project
invitation links), `ACCESS_PATCH_RENDER=1` (use
Playwright instead of static fetch), `ACCESS_PATCH_SCHEDULER=0` (disable the
scheduler and digest delivery), `ACCESS_PATCH_DIGEST_INTERVAL_MS` (digest
scheduler interval), `WEB_DIR` (built dashboard), `GITHUB_TOKEN` (token used to open fix
pull requests) or `GITHUB_APP_ID` + `GITHUB_APP_PRIVATE_KEY` +
`GITHUB_APP_INSTALLATION_ID` (GitHub App), `GITHUB_WEBHOOK_SECRET` (verifies
`POST /api/github/webhook`), `WORDPRESS_BASE_URL` + `WORDPRESS_USERNAME` +
`WORDPRESS_APPLICATION_PASSWORD` (WordPress REST), `SHOPIFY_STORE_DOMAIN` +
`SHOPIFY_ADMIN_ACCESS_TOKEN` (+ optional `SHOPIFY_API_VERSION`),
`GHOST_ADMIN_URL` + `GHOST_ADMIN_API_KEY` (Ghost Admin API key in `id:secret`
format), `DRUPAL_BASE_URL` + (`DRUPAL_ACCESS_TOKEN` or `DRUPAL_USERNAME` +
`DRUPAL_PASSWORD`) (+ optional `DRUPAL_NODE_TYPE`, default `page`), and
`CREEM_API_KEY` + `CREEM_WEBHOOK_SECRET` + `CREEM_PRODUCT_PRO` +
`CREEM_PRODUCT_AGENCY` (billing via Creem; optional `CREEM_TEST_MODE=1` for
sandbox), or `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` + `STRIPE_PRICE_PRO` +
`STRIPE_PRICE_AGENCY` (legacy Stripe billing), and `MAIL_FROM` + `RESEND_API_KEY` **or**
`SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` for
password reset emails (without a provider the link is printed to the API log;
`PUBLIC_URL` builds the reset link when set).

`POST /api/targets/:id/pull-request` opens a pull request with the available
source fixes for a target that has `repoOwner` and `repoName` set. GitHub push
webhooks re-scan matching targets. `POST /api/targets/:id/wordpress/apply` and
`POST /api/targets/:id/shopify/apply` apply fixers through the CMS REST APIs.
`POST /api/projects/:id/checkout` starts a Creem Checkout session;
`POST /api/projects/:id/billing-portal` opens the Creem customer portal;
`POST /api/creem/webhook` verifies the `creem-signature` and updates the project
plan. If `CREEM_API_KEY` is not set, legacy Stripe env vars are used instead
(`POST /api/stripe/webhook`).
Plan limits are enforced on target creation, target schedule updates and scans
(daily quotas). See [docs/API.md](docs/API.md) for the full endpoint reference
and [docs/DEPLOY.md](docs/DEPLOY.md) for production deployment.

To run the Postgres-backed tests locally, point `TEST_DATABASE_URL` at a test
database:

```bash
TEST_DATABASE_URL=postgresql://127.0.0.1/accesspatch_test pnpm test
```

## Self-host with Docker Compose

```bash
ACCESS_PATCH_TOKEN=change-me docker compose up --build
```

Then open http://localhost:8080 and enter `ACCESS_PATCH_TOKEN` in the dashboard.

| Service | Role |
|---|---|
| `db` | Postgres 17 |
| `api` | Fastify API on port 3000 (internal) |
| `worker` | Scheduled scans and regressions |
| `web` | nginx serving the dashboard on port 8080, proxying `/api` and `/share` |

The API image includes Chromium, so `ACCESS_PATCH_RENDER=1` works out of the
box. Optional integration secrets enable pull-request fixes, CMS fixes, webhooks
and billing (Creem or Stripe). Data persists in the `pgdata` volume. See
[docs/DEPLOY.md](docs/DEPLOY.md) for TLS, webhooks, backups and upgrades.

## Repo layout

```
packages/core     rule engine, rules, fixers (WCAG checks over parsed HTML)
packages/scanner  Playwright + axe-core URL scanner
packages/store    persistence: in-memory + Postgres repositories, migrations
packages/report   WCAG/EAA/ADA HTML compliance report generator
packages/github   GitHub REST client, PR-based fixes, webhook verification
packages/wordpress WordPress REST client and page fixer
packages/shopify   Shopify Admin REST client and page fixer
packages/ghost     Ghost Admin API client and page fixer
packages/drupal    Drupal JSON:API client and page fixer
packages/billing   plan limits, Creem/Stripe Checkout and webhook handling
packages/mcp       MCP stdio server for AI coding agents
apps/api          Fastify API, scan runner, scheduler
apps/web          React + Vite dashboard (served by the API)
apps/cli          `accesspatch` command line tool
apps/site         English landing site (static HTML/CSS)
docs/PLAN.md      build plan and subgoals
docs/SPEC.md      product and MVP specification
docs/API.md       REST API reference
docs/DEPLOY.md    deployment guide
docs/GITHUB_APP.md GitHub App setup
docs/MCP.md        MCP server and client configuration
```

## Roadmap

- **v0.1** — rule engine, first rules, CLI, tests (done)
- **v0.2** — Playwright + axe-core scanner, fix command, API, dashboard,
  GitHub PR fixes, landing site (done)
- **v0.3** — continuous monitoring, compliance reports, white-label share
  links, self-host Docker Compose (done)
- **v1.0** — agency white-label, more fix types, GitHub App auth and WordPress
  integration (done)
- **v1.1** — Shopify integration, plans/limits, Stripe billing, production
  deployment hardening (done)
- **v1.2** — plan usage limits (schedules, daily scan quota), Billing Portal,
  dashboard polish, Postgres tests in CI (done)
- **v1.3** — more rules/fixers, PDF report export, API reference, dashboard
  end-to-end smoke test (done)
- **v1.4** — user accounts, per-project roles and access control, login/register
  UI, logo and favicon (done)
- **v1.5** — auth rate limiting, password change, members management UI in the
  dashboard, registration e2e test (done)
- **v1.6** — profile update, session management, usage endpoint and dashboard
  display, delete project/target actions (done)
- **v1.7** — self-service password reset by email with single-use tokens,
  pluggable Resend/SMTP delivery, dashboard forgot/reset flow (done)
- **v1.8** — project audit log: recorded mutations with actor and metadata,
  guarded audit endpoint, dashboard Recent activity panel (done)
- **v1.9** — project invitations by email: single-use expiring invite links,
  invite/revoke/accept API and dashboard flow, mail delivery (done)
- **v1.10** — email digests: per-project daily/weekly summaries of new, fixed
  and regressed issues, opt-in settings, manual send and worker scheduling (done)
- **v1.11** — more rules/fixers (`meta-viewport`, `input-image-alt`), Ghost
  Admin API and Drupal JSON:API integrations (done)
- **v1.12** — agency evidence pack ZIP export: manifest, project data, issues,
  scans, fixes, HTML reports and audit log in CSV + JSON (done)
- **v1.13** — dashboard visual refresh matched to the site, onboarding steps and
  empty/demo states for new workspaces (done)
- **v1.14** — public no-login scan: `/scan` page, rate-limited `POST /api/public/scan`
  with SSRF-safe URL checks and static rule summary (done)
- **v1.15** — MCP server package: stdio tools for AI coding agents
  (`scan_url`, `scan_html`, `fix_html`, `list_fixes`, `list_rules`) (done)
- **v1.16** — growth package: shareable public scan links, lead email capture,
  first-party site analytics and admin stats, per-IP limits on every public
  endpoint, SEO guide pages with sitemap/robots (done)
- **v1.17** — admin overview: `/admin` dashboard panel for admin-token sessions
  with usage totals, top hosts/pages, active days and recent scan leads (done)
- **v1.18** — proxy-aware per-IP limits, lead notification emails, admin
  users/projects and leads CSV export, CLI/MCP site crawl, `meta-refresh` and
  `aria-hidden-focus` rules, immediate regression alert emails (done)

## License

AGPL-3.0. See [LICENSE](LICENSE).
