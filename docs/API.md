# API reference

Base URL: `http://<host>:3000` (or the `web` container on port 8080, which
proxies `/api` and `/share`).

## Authentication

Two kinds of Bearer credentials are accepted:

1. **Admin token** — the configured `ACCESS_PATCH_TOKEN`. It has full access to
   every project (useful for self-host automation). `x-api-key: <token>` is
   also accepted.
2. **User session token** — returned by `POST /api/auth/register` or
   `POST /api/auth/login`, valid for 30 days. Users only see projects where
   they are members.

If `ACCESS_PATCH_TOKEN` is unset the API runs in open mode (useful for local
development). Registration can be disabled with `ACCESS_PATCH_REGISTRATION=0`.

Exempt from credentials:

- `GET /api/health`
- `POST /api/public/scan` (public demo; rate-limited, static rules only)
- `POST /api/auth/register`, `POST /api/auth/login`,
  `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`
- `POST /api/github/webhook` (verified with `X-Hub-Signature-256`)
- `POST /api/creem/webhook` (verified with `creem-signature`) or legacy `POST /api/stripe/webhook` (verified with `stripe-signature`)
- `GET /share/reports/:token` and `GET /share/reports/:token/pdf`

### Auth endpoints

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | `{ "email", "password" (8+), "name"? }` | 201 `{ user, token }`, 409 on duplicate |
| POST | `/api/auth/login` | `{ "email", "password" }` | `{ user, token }`, 401 on bad credentials |
| POST | `/api/auth/forgot-password` | `{ "email" }` | always 200 `{ ok: true }`; emails a reset link when the account exists |
| POST | `/api/auth/reset-password` | `{ "token", "newPassword" (8+) }` | single-use token, 30-minute expiry; revokes all sessions; 400 on invalid/expired token |
| POST | `/api/auth/logout` | — | deletes the current session |
| GET | `/api/auth/me` | — | `{ kind: "user" \| "admin" \| "open", user? }` |
| PATCH | `/api/auth/me` | `{ "name": string \| null }` | user session only |
| GET | `/api/auth/sessions` | — | active sessions with `current` flag |
| DELETE | `/api/auth/sessions/:id` | — | revoke one session (204) |
| DELETE | `/api/auth/sessions` | — | revoke all other sessions `{ revoked }` |
| POST | `/api/auth/password` | `{ "currentPassword", "newPassword" (8+) }` | user session only; 401 on wrong current password; revokes other sessions |

`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/forgot-password`
and `POST /api/auth/reset-password` are rate limited per IP (default 30 attempts
per 10 minutes) and answer `429` with a `Retry-After` header when the limit is
exceeded. Reset tokens are stored hashed, expire after 30 minutes and can be
used once; requesting a new link invalidates the previous one.

### Project roles

Members are managed by project owners (and the admin token):

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/projects/:id/members` | — | any member |
| POST | `/api/projects/:id/members` | `{ "email", "role": "owner" \| "editor" \| "viewer" }` | user must already be registered |
| PATCH | `/api/projects/:id/members/:userId` | `{ "role" }` | cannot demote the last owner |
| DELETE | `/api/projects/:id/members/:userId` | — | cannot remove the last owner |
| GET | `/api/projects/:id/invites` | — | any member; invite list with status fields |
| POST | `/api/projects/:id/invites` | `{ "email", "role": "owner" \| "editor" \| "viewer" }` | owner or admin token; emails a 7-day single-use link; 201 |
| DELETE | `/api/projects/:id/invites/:inviteId` | — | revoke a pending invite (204) |
| POST | `/api/invites/accept` | `{ "token" }` | user session only; invite email must match the session email; adds project membership |

An invite link points at the dashboard (`/?invite=<token>`) and asks the
recipient to sign in or create an account with the invited email. Invites are
stored hashed, expire after 7 days and can be used once; creating a new invite
for the same project and email revokes the previous pending one.

Role permissions: **owner** — project settings, branding, billing, members,
delete project; **editor** — targets, scans, fixes, reports, integrations;
**viewer** — read-only access to projects, targets, issues, fixes and reports.
Creating a project makes the creator its owner.

Errors are JSON: `{ "error": "message" }` with appropriate status codes
(`400` validation, `401` unauthorized, `403` plan limit, `404` missing,
`429` quota, `502` upstream integration error).

## Health

- `GET /api/health` → `{ "ok": true }`

## Public scan

- `POST /api/public/scan` — body `{ "url": "https://example.com" }`; no auth.
- Fetched HTML is checked with AccessPatch's static rule engine and returns:
  `{ url, scannedAt, totalIssues, fixableIssues, bySeverity: { critical, serious, moderate, minor }, issues, truncated, fixes, shareToken }`.
  `issues` is capped at 50 entries; `fixes` lists matching auto-fixer rule ids.
  `shareToken` is a random token for the stored scan.
- `GET /api/public/scan/:token` — returns the stored result with `shareToken`;
  `404` for an unknown token. Per-IP rate limited (60 / 10 minutes).
- `POST /api/public/scan/:token/email` — body `{ "email": "you@example.com" }`;
  saves the lead on the stored scan and returns `{ "ok": true }`. Per-IP rate
  limited (5 / 10 minutes). When `LEAD_NOTIFICATION_EMAIL` is configured, each
  configured address receives a notification (comma-separated).
- `POST /api/public/analytics/pageview` — body `{ "path": "/", "referrer"?: "…", "site"?: "website" }`;
  records one anonymous pageview and returns `204`; `path` must start with `/`.
  Per-IP rate limited (120 / 10 minutes).
- Limits and safety: per-IP rate limit on scanning (default 5 scans / 10
  minutes, `429` + `Retry-After`), standard HTTP/HTTPS ports only,
  private/loopback/link-local addresses rejected (including redirect targets),
  2 MB response cap, 10 second fetch timeout, HTML responses only. Static rules
  only — no browser rendering.
- `GET /scan` and `GET /scan/:token` serve the dashboard's public scan page
  (no sign-in required); the token route reloads a shared result.
- `GET /api/admin/analytics?days=30` — admin/open only; returns totals (scans,
  pageviews, leads, conversion rate), per-day counts, top hosts, top pages and
  recent leads for the last 1–365 days (default 30). In the dashboard, admin
  token sessions see this at `/admin` (the **Admin** button in the header).
- `GET /api/admin/users` — admin/open only; lists registered users newest first.
- `GET /api/admin/leads.csv` — admin/open only; CSV download of public scan
  leads with `created_at`, `lead_email`, `url`, `hostname`, issues and
  `share_url`.

All public endpoints are rate-limited per IP (in-memory, per-process). Behind
a reverse proxy, set `ACCESS_PATCH_TRUST_PROXY` to the proxy IP/CIDR list (for
example `10.0.0.0/8` on Sliplane), otherwise the proxy address is used for all
clients.

## Projects

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/projects` | — | list projects |
| POST | `/api/projects` | `{ "name": "Acme" }` | 201 |
| GET | `/api/projects/:id` | — | includes `plan`, branding |
| PATCH | `/api/projects/:id` | `{ "name"?, "brandName"?, "brandColor"?, "digestFrequency"? }` | `digestFrequency`: `off` (default), `daily`, `weekly` |
| DELETE | `/api/projects/:id` | — | 204, cascades |
| POST | `/api/projects/:id/digest` | — | owner or admin token; sends a manual digest to project members now |
| GET | `/api/projects/:id/evidence` | — | any project member; ZIP download (`application/zip`) with evidence pack |
| GET | `/api/projects/:id/audit?limit=50&offset=0` | — | newest first; limit 1–100 (default 50); any project member |

### Evidence pack

`GET /api/projects/:id/evidence` returns a ZIP named
`accesspatch-evidence-<project>-<date>.zip` containing:

- `manifest.json` — format version, generated time, project summary, counts and file list
- `project.json` — project, targets and members
- `targets.csv`, `issues.csv` + `issues.json`, `scans.csv`, `fixes.csv`
- `audit-log.csv` + `audit-log.json` (up to 1000 most recent events)
- `reports.csv` + `reports.json` and `reports/<reportId>.html` for each stored report

Exports are read-only and available to project members (viewer and above). Each
export records an `evidence.exported` audit event.

### Email digests

Daily and weekly digests summarize new, fixed and regressed issues since the
project's `digestLastSentAt` (or the previous day/week when never sent) and
include open issue counts per target. Digests are opt-in (`digestFrequency` is
`off` by default), are sent to all project members, and scheduled runs skip a
project when there has been no issue activity in the window. The worker sends
due digests; `POST /api/projects/:id/digest` sends one immediately (even when
the frequency is `off`). The same mail provider env vars used for password
reset and invitations are used for digests. When a scan finds regressed issues,
project members also receive an immediate regression alert email.

### Audit log

Every project-scoped mutation is stored with `actorType` (`user`, `admin` or
`system`), `actorEmail` for user sessions, `action`, `entityType`, `entityId`,
optional `metadata` and `createdAt`. Actions include `project.created`,
`project.updated`, `member.added/updated/removed`, `invite.created/revoked/accepted`,
`target.created/updated/deleted`, `scan.completed/failed`, `fix.created/updated`,
`report.created`, `pull_request.opened`, `wordpress.applied`, `shopify.applied`,
`ghost.applied`, `drupal.applied`, `plan.changed`, `digest.sent` and
`evidence.exported`. Rows are returned newest first, support `limit`/`offset` paging
and are removed when the project is deleted. Most recent events are also shown
in the dashboard **Recent activity** panel.

## Targets

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/projects/:id/usage` | — | `{ plan, targets: { used, limit }, scans24h: { used, limit } }` |
| GET | `/api/projects/:id/targets` | — | |
| POST | `/api/projects/:id/targets` | `{ "name", "url", "repoOwner"?, "repoName"?, "branch"?, "schedule"? }` | 201; enforces plan limits |
| GET | `/api/targets/:id` | — | |
| PATCH | `/api/targets/:id` | any target field | enforces schedule permission |
| DELETE | `/api/targets/:id` | — | 204 |
| POST | `/api/targets/:id/scan` | — | runs a scan; 429 when daily quota is reached |
| GET | `/api/targets/:id/scans?limit=20` | — | newest first |
| GET | `/api/targets/:id/issues?status=open\|fixed\|regressed` | — | |
| GET | `/api/targets/:id/fixes` | — | |
| POST | `/api/targets/:id/report` | `{ "standard"?: "WCAG 2.2 AA" }` | 201, creates a report |
| POST | `/api/targets/:id/pull-request` | — | opens a GitHub PR |
| POST | `/api/targets/:id/wordpress/apply` | — | applies fixes via WordPress REST |
| POST | `/api/targets/:id/shopify/apply` | — | applies fixes via Shopify Admin REST |
| POST | `/api/targets/:id/ghost/apply` | — | applies fixes via Ghost Admin API |
| POST | `/api/targets/:id/drupal/apply` | — | applies fixes via Drupal JSON:API (node pages) |

`schedule` is one of `manual`, `daily`, `weekly`.

## Scans, issues, fixes

- `GET /api/scans/:id` → scan status, issue count, error
- `GET /api/issues/:id` → single issue record
- `POST /api/issues/:id/fix` → creates a `proposed` fix record (201)
- `GET /api/fixes?targetId=` → fix records
- `PATCH /api/fixes/:id` → `{ "status"?, "prUrl"? }`; status one of
  `proposed`, `pr_opened`, `merged`, `rejected`, `applied`

## Reports

- `GET /api/reports?targetId=` → report records
- `GET /api/reports/:id` → full report record including HTML
- `GET /api/reports/:id/view` → HTML report
- `GET /api/reports/:id/pdf` → PDF download
- `GET /share/reports/:token` → public HTML report (no auth)
- `GET /share/reports/:token/pdf` → public PDF report (no auth)

## Billing

The billing provider is chosen at startup: Creem when `CREEM_API_KEY` is set,
otherwise Stripe when `STRIPE_SECRET_KEY` is set. Creem is a Merchant of Record
(available to Serbian merchants) and handles checkout, customer portal and
webhooks.

- `POST /api/projects/:id/checkout` with `{ "plan": "pro" | "agency" }` →
  `{ "url": "<provider Checkout URL>" }`
- `POST /api/projects/:id/billing-portal` → `{ "url": "<provider customer portal URL>" }`
- `POST /api/creem/webhook` → verified with `creem-signature` (HMAC-SHA256);
  Creem events mapped to plan changes: `checkout.completed` (upgrade),
  `subscription.active` / `subscription.trialing` / `subscription.paid` /
  `subscription.update` (keep or update the plan), `subscription.canceled` / `subscription.expired` /
  `subscription.paused` / `subscription.past_due` / `subscription.unpaid`
  (downgrade to free).
- Legacy Stripe mode uses `POST /api/stripe/webhook` with `stripe-signature`.

## Webhooks

- `POST /api/github/webhook` (`X-GitHub-Event: push`) → re-scans targets whose
  `repoOwner`/`repoName` match the pushed repository
- `POST /api/creem/webhook` (Creem mode) or `POST /api/stripe/webhook` (Stripe mode) → see Billing

## Plans

| Plan | Targets | Scans per 24h | Schedules |
|---|---|---|---|
| `free` | 1 | 5 | manual |
| `pro` | 10 | 100 | manual, weekly, daily |
| `agency` | 100 | 1000 | manual, weekly, daily |
