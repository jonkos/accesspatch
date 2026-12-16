# API reference

Base URL: `http://<host>:3000` (or the `web` container on port 8080, which
proxies `/api` and `/share`).

## Authentication

Send the configured `ACCESS_PATCH_TOKEN` as a Bearer token:

```
Authorization: Bearer <ACCESS_PATCH_TOKEN>
```

`x-api-key: <ACCESS_PATCH_TOKEN>` is also accepted. If `ACCESS_PATCH_TOKEN` is
unset the API runs in open mode (useful for local development).

Exempt from the bearer token:

- `GET /api/health`
- `POST /api/github/webhook` (verified with `X-Hub-Signature-256`)
- `POST /api/stripe/webhook` (verified with `stripe-signature`)
- `GET /share/reports/:token` and `GET /share/reports/:token/pdf`

Errors are JSON: `{ "error": "message" }` with appropriate status codes
(`400` validation, `401` unauthorized, `403` plan limit, `404` missing,
`429` quota, `502` upstream integration error).

## Health

- `GET /api/health` → `{ "ok": true }`

## Projects

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/projects` | — | list projects |
| POST | `/api/projects` | `{ "name": "Acme" }` | 201 |
| GET | `/api/projects/:id` | — | includes `plan`, branding |
| PATCH | `/api/projects/:id` | `{ "name"?, "brandName"?, "brandColor"? }` | |
| DELETE | `/api/projects/:id` | — | 204, cascades |

## Targets

| Method | Path | Body | Notes |
|---|---|---|---|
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

- `POST /api/projects/:id/checkout` with `{ "plan": "pro" | "agency" }` →
  `{ "url": "<Stripe Checkout URL>" }`
- `POST /api/projects/:id/billing-portal` → `{ "url": "<Stripe Billing Portal URL>" }`
- `POST /api/stripe/webhook` → Stripe events:
  `checkout.session.completed` (upgrade),
  `customer.subscription.updated` / `customer.subscription.deleted`
  (downgrade when inactive)

## Webhooks

- `POST /api/github/webhook` (`X-GitHub-Event: push`) → re-scans targets whose
  `repoOwner`/`repoName` match the pushed repository
- `POST /api/stripe/webhook` → see Billing

## Plans

| Plan | Targets | Scans per 24h | Schedules |
|---|---|---|---|
| `free` | 1 | 5 | manual |
| `pro` | 10 | 100 | manual, weekly, daily |
| `agency` | 100 | 1000 | manual, weekly, daily |
