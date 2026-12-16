# AccessPatch — MVP specification

Status: draft (v0.1). Owner: AccessPatch team.

## 1. Problem

Website owners are exposed to accessibility lawsuits and new European
regulation (EAA, enforceable since 28 June 2025). They have three bad options:

1. **Overlay widgets** (accessiBe, UserWay, AudioEye) — a JavaScript layer that
   does not change the source. Legally discredited: the FTC fined accessiBe
   $1M in 2025 over overstated claims, and widget-equipped sites are still sued.
2. **Scanners** (axe, Pa11y, Lighthouse, Equalify, A11yWatch) — report issues,
   but leave every fix to a developer.
3. **Managed remediation** (TestParty and similar) — fixes source code, but it
   is closed and expensive.

## 2. Positioning

**Open-source accessibility remediation and monitoring.** We scan, we open pull
requests that fix the source, we keep watching, and we produce compliance
evidence. Self-hostable under AGPL-3.0; hosted plans for teams that do not want
to run it.

Key message: *"Fixes are in your code, not a script. They survive cancellation."*

## 3. Target users

- **Web agencies** maintaining many client sites (primary; white-label reports)
- **Ecommerce teams** (highest lawsuit exposure)
- **Product / dev teams** with a repo and a compliance obligation

## 4. User journey (MVP)

1. Connect a site URL and/or a GitHub repository.
2. AccessPatch crawls the site, renders pages in a headless browser and scans
   with `axe-core` plus our own rules.
3. The dashboard shows issues grouped by rule, page and severity.
4. For fixable rules, AccessPatch generates a patch and opens a pull request on
   a branch. A human reviews and merges. Nothing is auto-merged.
5. The next scan confirms the fix. History records new / fixed / regressed.
6. A monthly report (HTML/PDF) lists WCAG 2.2 AA results mapped to EAA/ADA with
   dates and evidence.

## 5. MVP scope

### In

- Crawler (Playwright) with JS rendering, `robots.txt` respect, rate limiting
- Analyzer: `axe-core` + custom rules
- Rule engine with typed issues and WCAG mapping
- Auto-fixers for a first set of high-confidence rules (see below)
- GitHub App: branch + pull request per fix batch, with diff preview
- Dashboard: targets, scans, issues, fix status
- Scheduled scans and issue history (new / fixed / regressed)
- Compliance report export (WCAG 2.2 AA, EAA/EN 301 549 mapping)
- Self-host via Docker Compose; hosted SaaS plan
- CLI for local scans and CI

### Out (for MVP)

- Overlay widget (deliberately — it is the anti-pattern we position against)
- Human accessibility audits / VPAT consulting (possible later add-on)
- Auto-merge
- Every CMS integration (start with GitHub-hosted code; WordPress/Shopify later)
- "AI rewrites your whole UI"

## 6. First rules and fixers

| Rule | WCAG | Auto-fix | Confidence |
|---|---|---|---|
| `html-has-lang` | 3.1.1 | no (language must be chosen) | — |
| `document-title` | 2.4.2 | no | — |
| `image-alt` | 1.1.1 | add `alt=""` (decorative default) | medium |
| `link-name` | 2.4.4 | no | — |
| `button-name` | 4.1.2 | no | — |
| `form-label` | 3.3.2 / 1.3.1 | no | — |
| `html-has-lang` (set from page) | 3.1.1 | later | — |
| `heading-order` | 1.3.1 | later | — |
| `color-contrast` | 1.4.3 | later (suggest palette) | low |
| `skip-link` | 2.4.1 | later | medium |

Safeguards: every fix is a proposal in a pull request; a human reviews and
merges. Fixers carry a confidence score and never touch unrelated markup.

## 7. Architecture

```
crawler (Playwright) -> pages (HTML snapshots)
        |
        v
analyzer (axe-core + custom rules) -> issues
        |
        +--> dashboard / reports
        |
        +--> fixer (rule transforms, parse5 AST) -> patch
                    |
                    v
             GitHub App -> branch + pull request
                    |
                    v
             webhook confirms merge -> next scan verifies
```

Components:

- `packages/core` — rule engine, rules, fixers (no I/O)
- `packages/scanner` — crawling + axe-core + Playwright (planned)
- `apps/cli` — `accesspatch scan` for local/CI use
- `apps/api` — Fastify API + GitHub App webhooks (planned)
- `apps/worker` — scan queue and fix generation (planned)
- `apps/web` — dashboard (planned)
- Postgres for state, S3-compatible storage for HTML snapshots
- Redis (or Postgres) queue for scan jobs

### Data model (draft)

- `projects` (id, name, owner_id, created_at)
- `targets` (id, project_id, url, repo_owner, repo_name, branch, schedule)
- `scans` (id, target_id, started_at, finished_at, status, engine_version)
- `pages` (id, scan_id, url, status_code, html_snapshot_key)
- `issues` (id, page_id, rule_id, wcag, severity, message, selector, snippet,
  fingerprint, status)
- `fixes` (id, issue_id, rule_id, status, pr_url, confidence, created_at)
- `reports` (id, project_id, period_start, period_end, standard, artifact_url)
- `users`, `memberships` (later)

## 8. Pricing (proposed)

| Plan | Price | Notes |
|---|---|---|
| Open source (self-host) | free | AGPL-3.0; adoption funnel |
| Hobby | $19/mo | 1 site, weekly scan, report |
| Pro | $49/site/mo | daily monitoring, auto-PR fixes, compliance report |
| Agency | $199/mo | 10 sites, white-label, client portal |
| Enterprise | custom | SSO, SLA, private cloud |

Later add-ons: human audit / VPAT pack.

## 9. Security and safety

- Page content is untrusted input. Headless browser runs in a sandboxed
  container with no privileged credentials.
- No secrets in the repository; PR branches only, never force-push.
- Nothing is auto-merged; every source change is a reviewable diff.
- Do not claim "100% compliance". Sell evidence, verification and a remediation
  log.

## 10. Roadmap

- **v0.1** — rule engine, first rules, CLI, tests (done)
- **v0.2** — Playwright + axe-core scanner, `fix` command, API, React dashboard,
  GitHub pull-request fixes, English landing site (done)
- **v0.3** — continuous monitoring, compliance reports, white-label share links,
  self-host Docker Compose (done)
- **v1.0** — agency white-label, more fix types, GitHub App auth and WordPress
  integration (done)
- **v1.1** — Shopify integration, plans/limits, Stripe billing, production
  deployment hardening (done)
- **v1.2** — plan usage limits (schedules, daily scan quota), Billing Portal,
  dashboard polish, Postgres tests in CI (done)
- **v1.3** — more rules/fixers (positive tabindex, empty headings, heading
  order), PDF report export, API reference and dashboard e2e smoke test (done)
- **v1.4** — user accounts and sessions, per-project membership with
  owner/editor/viewer roles, guarded API routes, login/register UI, logo and
  favicon (done)
- **v1.5** — auth rate limiting, password change, dashboard members UI,
  registration e2e test, site/dashboard redesign (done)
- **v1.6** — profile update, session listing/revocation, usage endpoint and
  dashboard usage display, delete project/target actions (done)
- **v1.7** — self-service password reset by email: single-use hashed tokens,
  Resend/SMTP delivery with a console fallback, dashboard forgot/reset flow
  (done)
- **v1.8** — project audit log: recorded mutations with actor and metadata,
  guarded paginated audit endpoint, dashboard Recent activity panel (done)
- **v1.9** — project invitations by email: hashed single-use expiring invite
  links, invite/revoke/accept API, dashboard invite and accept flow (done)
- **v1.10** — email digests: opt-in daily/weekly project summaries of new,
  fixed and regressed issues, manual send, worker scheduling (done)
- **v1.11** — `meta-viewport` and `input-image-alt` rules/fixers, Ghost Admin
  API and Drupal JSON:API integrations (done)
- **v1.12** — agency evidence pack: ZIP export of manifest, project data,
  issues, scans, fixes, HTML reports and audit log in CSV + JSON (done)
- **v1.13** — dashboard visual refresh matched to the warm site, onboarding
  steps and empty/demo states for new workspaces (done)
- **v1.14** — public no-login scan demo: `/scan` page, rate-limited
  `POST /api/public/scan`, SSRF-safe URL validation, static rule summary (done)
- **v1.15** — MCP stdio server for AI coding agents: `scan_url`, `scan_html`,
  `fix_html`, `list_fixes`, `list_rules` tools (done)
- **v1.16** — growth package: shareable public scan results, lead email
  capture, first-party site analytics with admin stats, per-IP rate limits on
  all public endpoints, SEO guide pages with sitemap and robots.txt (done)
- **v1.17** — admin overview panel at `/admin` for admin-token sessions:
  usage totals, top hosts/pages, active days and recent scan leads (done)
- **v1.18** — trusted-proxy per-IP limits, lead notification emails, admin
  users/projects and lead CSV export, CLI/MCP site crawl, `meta-refresh` and
  `aria-hidden-focus` rules, immediate regression alert emails (done)
- **v1.19** — Creem billing integration (Merchant of Record, Serbia-friendly):
  checkout, customer portal, HMAC webhook and subscription lifecycle handling;
  Stripe remains as optional legacy provider (done)

## 11. Non-goals

- Be an overlay widget vendor.
- Provide legal advice or a compliance guarantee.
- Replace manual audits for complex apps.
