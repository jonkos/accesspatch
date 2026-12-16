# AccessPatch — build plan

Main goal: ship the complete AccessPatch application (self-hostable, open source,
hosted SaaS-ready).

## Subgoals

1. [x] Expand auto-fixers: `fixHtmlLang`, `fixDocumentTitle`, fixer metadata,
       CLI `--lang` / `--title`, tests
2. [x] Persistence package `packages/store`: domain types, repository interface,
       in-memory + Postgres implementations, migrations, scan-result merge with
       regression tracking, tests
3. [x] API app `apps/api` (Fastify + Zod + auth): projects, targets, scans,
       issues, fixes, reports; serves dashboard
4. [x] Scan runner + continuous monitoring: run scans (static + render), store
       results, schedule daily/weekly, regression history
5. [x] Dashboard `apps/web` (React + Vite): projects, targets, scans, issues,
       fixes, reports
6. [x] GitHub integration: GitHub App / PR-based fixes for fixable rules
       (Octokit), webhook, tests and docs
7. [x] Compliance reports: HTML report mapped to WCAG 2.2 AA, EAA/EN 301 549
       and ADA
8. [x] Agency white-label: per-project branding + shareable client report links
9. [x] Self-host deployment: Dockerfiles, Docker Compose (api, web, postgres,
       worker), docs
10. [x] Polish: update landing site, README, SPEC; final build/tests/CI

## v1.0 — more fixers and integrations

1. [x] More rules + fixers: `iframe-title`, `form-label` from placeholder,
       `th-scope`, `skip-link`
2. [x] GitHub App authentication (app id + private key + installation id)
3. [x] WordPress REST integration to apply fixes to pages/posts
4. [x] Dashboard: repo fields on targets + Open pull request button
5. [x] Docs/site update, final build/tests/CI

## v1.1 — Shopify, billing and production hardening

1. [x] Shopify REST integration for store pages
2. [x] Plans and limits: project plan field, migration, enforcement
3. [x] Stripe billing: checkout session + webhook plan updates
4. [x] Dashboard: plan display + upgrade button
5. [x] Production hardening: compose healthchecks, deploy docs, docker build
       in CI
6. [x] Docs/site update, final build/tests/CI

## v1.2 — usage limits and billing polish

1. [x] Plan usage limits: schedule permissions + daily scan quota
2. [x] Stripe Billing Portal endpoint + dashboard Manage billing button
3. [x] Dashboard: Shopify apply button + checkout result notice
4. [x] CI: Postgres tests with a Postgres service
5. [x] Docs/site update, final build/tests/CI

## v1.3 — reporting and developer experience

1. [x] More rules/fixers: positive-tabindex, empty-heading, heading-order
2. [x] PDF report export (authenticated + public share) and dashboard button
3. [x] API reference (docs/API.md)
4. [x] Dashboard end-to-end smoke test
5. [x] Docs/site update, final build/tests/CI

## v1.4 — accounts and access control

1. [x] Store: users, sessions, project_members migration + repos + tests
2. [x] API auth: scrypt password hashing, sessions, register/login/logout/me
3. [x] Access control on routes + project member endpoints + tests
4. [x] Dashboard: login/register UI with session token
5. [x] Branding: logo and favicon applied to site and dashboard
6. [x] Docs/site update, final build/tests/CI

## v1.5 — auth hardening and team management

1. [x] Auth rate limiting for login/register
2. [x] Password change endpoint + store updateUserPassword
3. [x] Dashboard project members management UI
4. [x] E2E test for dashboard registration flow
5. [x] Docs/site update, final build/tests/CI

## v1.6 — account settings, sessions and usage

1. [x] Store: session listing/revocation, profile update + tests
2. [x] API: PATCH me, sessions endpoints, password revokes other sessions,
       usage endpoint + tests
3. [x] Dashboard: account panel, usage display, delete project/target actions
4. [x] E2E test extension for account panel and usage display
5. [x] Docs/site update, final build/tests/CI

## v1.7 — password reset by email

1. [x] Store: password reset token table, create/consume methods + tests
2. [x] API: forgot/reset endpoints, hashed single-use tokens, expiry, rate
       limiting, all-session revocation + tests
3. [x] Mail delivery: Resend and SMTP transports, console fallback, env wiring
4. [x] Dashboard: forgot-password and reset-password flow + e2e test
5. [x] Docs/site update, final build/tests/CI

## v1.8 — project audit log

1. [x] Store: audit_events table, create/list methods, project cascade + tests
2. [x] API: record project/member/target/scan/fix/report/integration/plan
       events, guarded audit endpoint with pagination + tests
3. [x] Dashboard: Recent activity panel with actor/action/details + e2e test
4. [x] Docs/site update, final build/tests/CI

## v1.9 — project invitations by email

1. [x] Store: project_invites table, create/list/revoke/accept + tests
2. [x] API: invite endpoints, accept flow, audit events, invite email + tests
3. [x] Dashboard: invite form, invite status table, accept-link flow + e2e test
4. [x] Docs/site update, final build/tests/CI

## v1.10 — email digests

1. [x] Store: project digest settings columns, migration + tests
2. [x] API: digest summary/email builder, due scheduler, manual send endpoint,
       opt-in PATCH setting, audit event + tests
3. [x] Worker/API scheduler wiring, Docker Compose mail env for worker
4. [x] Dashboard: digest frequency form, send-now button, last-sent display + e2e
5. [x] Docs/site update, final build/tests/CI

## v1.11 — more rules/fixers and Ghost + Drupal

1. [x] Core rules/fixers: `meta-viewport` and `input-image-alt` + tests
2. [x] `packages/ghost`: Ghost Admin API JWT client, page fixer + tests
3. [x] `packages/drupal`: Drupal JSON:API client, node fixer + tests
4. [x] API: ghost/drupal apply endpoints, env wiring, audit events + tests
5. [x] Dashboard apply buttons, docs/site update, final build/tests/CI

## v1.12 — agency evidence pack

1. [x] Evidence pack builder: manifest, project, issues, scans, fixes, reports,
       audit log as CSV + JSON and report HTML files in a ZIP
2. [x] API: `GET /api/projects/:id/evidence`, access control, audit event + tests
3. [x] Dashboard: evidence pack panel + ZIP download + e2e test
4. [x] Docs/site update, final build/tests/CI

## v1.13 — dashboard refresh, onboarding and demo states

1. [x] Warm dashboard palette matched to the site (cream, sand, clay, blue)
2. [x] Onboarding panel, sample workbench preview and empty states across
       projects, targets, issues, reports, scans, members and activity
3. [x] e2e assertions for onboarding/demo and empty target state; refreshed
       dashboard screenshot for the landing site
4. [x] Docs/site update, final build/tests/CI

## v1.14 — public scan demo

1. [x] SSRF-safe public URL fetch (protocol, port, DNS/private range checks,
       redirect validation, size and timeout caps)
2. [x] `POST /api/public/scan` with per-IP rate limiting and static-rule summary
3. [x] Public `/scan` page with URL form, severity stats, issue table and CTA
4. [x] API + e2e tests, docs/site update, final build/tests/CI

## v1.15 — MCP server

1. [x] `@accesspatch/mcp` package with tool functions and `accesspatch-mcp` bin
2. [x] Stdio server exposing `scan_url`, `scan_html`, `fix_html`, `list_fixes`,
       `list_rules`
3. [x] Unit tests + stdio protocol tests with the official MCP client
4. [x] `docs/MCP.md` client configs, README/site/roadmap update, final CI

## v1.16 — growth package

1. [x] Shareable public scan links with stored results and email lead capture
2. [x] First-party anonymous pageview tracking and admin analytics stats endpoint
3. [x] Per-IP limits on every public endpoint (scan, shared result, lead, analytics)
4. [x] SEO guide pages (free checker, EAA ecommerce, accessiBe and scanner
       alternatives), sitemap and robots.txt, site status update
5. [x] Store migration, tests, docs, build

## v1.17 — admin overview

1. [x] Detect admin/open sessions in the dashboard and show an **Admin** button
2. [x] `/admin` panel with usage totals, date range (7/30/90 days), top hosts,
       top pages, active days and recent scan leads
3. [x] Direct `/admin` route handling, back-to-projects flow and user-session
       denial
4. [x] e2e coverage, docs/site update, build and deploy

## v1.18 — hardening and depth

1. [x] Trusted-proxy configuration for real per-IP rate limits behind Sliplane
2. [x] Lead notification emails via `LEAD_NOTIFICATION_EMAIL` and Resend
3. [x] Admin users/projects lists and leads CSV export
4. [x] CLI `crawl` command and MCP `scan_site` tool for same-origin crawl
5. [x] `meta-refresh` and `aria-hidden-focus` rules; `fixAriaHiddenFocus` fixer
6. [x] Immediate regression alert emails to project members
7. [x] Docs, tests, npm package metadata and deployment env

## v1.19 — Creem billing

1. [x] Creem billing adapter: checkout, customer portal, HMAC webhook verification
2. [x] Normalize Creem checkout/subscription events into plan changes and
       cancel/downgrade handling
3. [x] Provider selection (`CREEM_API_KEY` preferred, Stripe fallback) and
       provider-specific webhook route/header
4. [x] Creem adapter and API integration tests; sandbox store with Pro/Agency
       products and checkout session created
5. [x] Docs update; live store claim and production env remain a user step
