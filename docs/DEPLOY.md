# Deployment guide

AccessPatch ships as four containers:

| Service | Role |
|---|---|
| `db` | Postgres 17 (volume `pgdata`) |
| `api` | Fastify API, migrations on startup, GitHub/WordPress/Shopify/Creem/Stripe endpoints |
| `worker` | Scheduled scans (daily/weekly targets) |
| `web` | nginx serving the built dashboard and proxying `/api` and `/share` |

## Quick start

```bash
cat > .env <<'EOF'
ACCESS_PATCH_TOKEN=replace-with-a-long-random-token
PUBLIC_URL=https://accesspatch.example.com
WEB_PORT=8080
EOF
docker compose up -d --build
```

The dashboard is on `http://<host>:8080`. Put a TLS-terminating reverse proxy
(Caddy, nginx, Traefik, a cloud load balancer) in front of it and set
`PUBLIC_URL` to the public HTTPS origin — it is used for Creem/Stripe checkout
success URLs, password reset links and project invitation links.

Example Caddyfile:

```
accesspatch.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

## Environment variables

Core: `ACCESS_PATCH_TOKEN` (admin token, required for `/api/*` except health,
auth and webhooks), `ACCESS_PATCH_REGISTRATION=0` (disable user signups),
`PUBLIC_URL`, `ACCESS_PATCH_TRUST_PROXY` (proxy IP/CIDR list for real per-IP
rate limits, e.g. `10.0.0.0/8` behind Sliplane; unset by default),
`LEAD_NOTIFICATION_EMAIL` (optional comma-separated addresses notified when a
public scan captures a lead), `WEB_PORT`, `ACCESS_PATCH_RENDER=1` (Playwright + axe-core scans;
Chromium is included in the API image), `ACCESS_PATCH_SCHEDULER_INTERVAL_MS`
and `ACCESS_PATCH_DIGEST_INTERVAL_MS` (scheduler/digest tick intervals). The
worker container sends scheduled scans and digests, so it receives the mail env
vars and `PUBLIC_URL` in Docker Compose as well.

Users sign up in the dashboard or through `POST /api/auth/register` and receive
a 30-day session token. Users only see projects they are members of; roles are
`owner`, `editor` and `viewer`. Keep `ACCESS_PATCH_TOKEN` secret — it is an
admin credential that bypasses project membership.

### Email and password reset

Users can request a password reset from the dashboard, project owners can
invite teammates by email, and projects can opt into daily or weekly issue
digests sent to all members; the API emails single-use links (reset links
expire after 30 minutes, invitation links after 7 days). Configure one delivery
provider:

- **Resend (HTTP):** `RESEND_API_KEY` and `MAIL_FROM` (e.g.
  `AccessPatch <no-reply@your-domain>`).
- **SMTP:** `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_SECURE=1` for implicit
  TLS (port 465 defaults to secure), `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM`.

If neither is configured, the reset email (including its link) is printed to the
API logs — fine for local development, not for production. `PUBLIC_URL` must be
the public origin so links point at the dashboard, not at the internal API
address.

Integrations (all optional):

- GitHub: `GITHUB_TOKEN` **or** `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`
  (newlines may be written as `\n`), `GITHUB_APP_INSTALLATION_ID`;
  `GITHUB_WEBHOOK_SECRET` for `POST /api/github/webhook`. See
  [GITHUB_APP.md](GITHUB_APP.md).
- WordPress: `WORDPRESS_BASE_URL`, `WORDPRESS_USERNAME`,
  `WORDPRESS_APPLICATION_PASSWORD`.
- Shopify: `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_ACCESS_TOKEN`,
  `SHOPIFY_API_VERSION` (default `2024-10`).
- Ghost: `GHOST_ADMIN_URL` and `GHOST_ADMIN_API_KEY` (Admin API key in
  `id:secret` format; the integration signs short-lived HS256 admin JWTs).
- Drupal: `DRUPAL_BASE_URL` plus `DRUPAL_ACCESS_TOKEN` or
  `DRUPAL_USERNAME` + `DRUPAL_PASSWORD` (Basic auth); optional
  `DRUPAL_NODE_TYPE` (default `page`). Uses the JSON:API `body.value`/`format`.
- Creem billing (recommended, Merchant of Record): `CREEM_API_KEY`,
  `CREEM_WEBHOOK_SECRET`, `CREEM_PRODUCT_PRO`, `CREEM_PRODUCT_AGENCY`; optional
  `CREEM_TEST_MODE=1` for a sandbox store (test keys also auto-detect `creem_test_`).
  Register `{PUBLIC_URL}/api/creem/webhook` in the Creem dashboard and copy its
  signing secret to `CREEM_WEBHOOK_SECRET`.
- Stripe billing (legacy alternative): `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_AGENCY`.

### Creem setup (live)

1. Create or claim a Creem store at [creem.io](https://creem.io) (an agent-created
   sandbox store is claimed at `https://creem.io/claim` with its private
   `claimToken`). Complete business verification in the Creem dashboard.
2. Create two recurring monthly products in **Products**: Pro (`$49/month`) and
   Agency (`$199/month`), then put their IDs in `CREEM_PRODUCT_PRO` and
   `CREEM_PRODUCT_AGENCY`.
3. In **Developers → Webhooks**, add
   `{PUBLIC_URL}/api/creem/webhook` and subscribe to the events listed below.
   Put the signing secret in `CREEM_WEBHOOK_SECRET`.
4. Put the live API key from **Developers → API Keys** in `CREEM_API_KEY` and
   remove/disable `CREEM_TEST_MODE` (a key starting with `creem_test_` is also
   treated as test mode automatically).
5. Restart the API, click **Upgrade to Pro** on a test project in the dashboard,
   complete a test purchase, and verify the plan updates and **Manage billing**
   opens the Creem customer portal.

For a sandbox integration, set `CREEM_TEST_MODE=1` with a `creem_test_` key;
Creem test cards are listed in the Creem test-mode docs
(`4111 1111 1111 1111` succeeds).

## Webhooks

- **Creem** → `POST {PUBLIC_URL}/api/creem/webhook`; subscribe to
  `checkout.completed`, `subscription.active`, `subscription.trialing`,
  `subscription.paid`, `subscription.update`, `subscription.canceled`,
  `subscription.scheduled_cancel`,
  `subscription.paused`, `subscription.past_due`, `subscription.unpaid` and
  `subscription.expired`. Signing secret goes in `CREEM_WEBHOOK_SECRET`.
- **Stripe** (legacy) → `POST {PUBLIC_URL}/api/stripe/webhook`, events
  `checkout.session.completed`, `customer.subscription.updated`,
  `customer.subscription.deleted`. Signing secret goes in
  `STRIPE_WEBHOOK_SECRET`.
- **GitHub** → `POST {PUBLIC_URL}/api/github/webhook`, event `push`. Secret
  goes in `GITHUB_WEBHOOK_SECRET`.

All webhook endpoints verify signatures and are exempt from the bearer token.
Billing/GitHub payloads are never trusted without a valid signature.

## Plans

| Plan | Targets per project | Scans per 24h | Scheduled scans |
|---|---|---|---|
| `free` | 1 | 5 | manual only |
| `pro` | 10 | 100 | manual, weekly, daily |
| `agency` | 100 | 1000 | manual, weekly, daily |

Projects start on `free`. `POST /api/projects/:id/checkout` creates a Stripe
Checkout session; the webhook moves the project to the purchased plan and a
deleted/unpaid subscription returns it to `free`. `POST
/api/projects/:id/billing-portal` opens the Stripe Billing Portal for the
project's customer. Limits are enforced when adding a target, changing a
target schedule (HTTP 403) and scanning (HTTP 429 daily quota). The scheduler
skips schedules that the project's current plan does not allow.

## Backups and upgrades

```bash
# backup
docker compose exec db pg_dump -U accesspatch accesspatch | gzip > accesspatch-$(date +%F).sql.gz
# restore
gunzip -c accesspatch-YYYY-MM-DD.sql.gz | docker compose exec -T db psql -U accesspatch accesspatch
# upgrade
git pull && docker compose up -d --build
```

Migrations run automatically on API and worker startup and are recorded in
`schema_migrations`.

## Security notes

- Never commit `.env` or private keys. Use secrets in your orchestrator.
- Rotate `ACCESS_PATCH_TOKEN` and integration secrets regularly.
- Give GitHub tokens/Apps the narrowest permissions: Contents read/write,
  Pull requests read/write, Metadata read-only.
- Use WordPress Application Passwords scoped to an editor account and Shopify
  custom apps with `write_content` only.
- API and worker are stateless; you can run several workers for the same DB
  (each target is guarded against overlapping scans in a single process).
- Project activity is stored in `audit_events` with actor, action, entity and
  metadata; events are removed when their project is deleted.
- The public `/scan` page and `POST /api/public/scan` need no account and are
  rate-limited per IP in memory (5 scans / 10 minutes by default). Behind a
  reverse proxy, set `ACCESS_PATCH_TRUST_PROXY` to the proxy IP/CIDR list so
  `request.ip` is the real client; never trust arbitrary forwarded headers from
  the public internet. Private, loopback and link-local addresses and redirects
  to them are rejected; the demo uses static rules only. If exposed broadly,
  consider an edge rate limit as well, since the in-memory limiter resets on
  restart and is per instance.
- Nothing is auto-merged: source fixes always land as reviewable pull requests
  or stored fix records.
