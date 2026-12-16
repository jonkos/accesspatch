import { fileURLToPath } from 'node:url';
import { createPool, createRepository, runMigrations } from '@accesspatch/store';
import { createGitHubAppClient } from '@accesspatch/github';
import { createWordPressClient } from '@accesspatch/wordpress';
import { createShopifyClient } from '@accesspatch/shopify';
import { createStripeBillingClient } from '@accesspatch/billing';
import { buildApp } from './app.js';
import { createMailerFromEnv } from './mailer.js';
import { Scheduler } from './scheduler.js';

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '0.0.0.0';
  const databaseUrl = process.env.DATABASE_URL;
  const render = process.env.ACCESS_PATCH_RENDER === '1';

  const pool = databaseUrl ? createPool(databaseUrl) : undefined;
  if (pool) await runMigrations(pool);

  const repo = createRepository(pool ? { pool } : {});
  const defaultWebDir = fileURLToPath(new URL('../../web/dist', import.meta.url));

  const appId = process.env.GITHUB_APP_ID;
  const appPrivateKey = process.env.GITHUB_APP_PRIVATE_KEY;
  const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
  const githubClient =
    appId && appPrivateKey && installationId
      ? createGitHubAppClient({
          appId: Number(appId),
          privateKey: appPrivateKey.replace(/\\n/g, '\n'),
          installationId: Number(installationId),
        })
      : undefined;

  const wpBase = process.env.WORDPRESS_BASE_URL;
  const wpUser = process.env.WORDPRESS_USERNAME;
  const wpPassword = process.env.WORDPRESS_APPLICATION_PASSWORD;
  const wordpressClient =
    wpBase && wpUser && wpPassword
      ? createWordPressClient({
          baseUrl: wpBase,
          username: wpUser,
          applicationPassword: wpPassword,
        })
      : undefined;

  const shopifyDomain = process.env.SHOPIFY_STORE_DOMAIN;
  const shopifyToken = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
  const shopifyClient =
    shopifyDomain && shopifyToken
      ? createShopifyClient({
          storeDomain: shopifyDomain,
          adminAccessToken: shopifyToken,
          apiVersion: process.env.SHOPIFY_API_VERSION,
        })
      : undefined;

  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const billingClient = stripeKey
    ? createStripeBillingClient({
        secretKey: stripeKey,
        webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
        prices: {
          pro: process.env.STRIPE_PRICE_PRO,
          agency: process.env.STRIPE_PRICE_AGENCY,
        },
      })
    : undefined;

  const app = await buildApp({
    repo,
    token: process.env.ACCESS_PATCH_TOKEN,
    render,
    webDir: process.env.WEB_DIR ?? defaultWebDir,
    logger: true,
    githubToken: process.env.GITHUB_TOKEN,
    githubClient,
    githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET,
    wordpressClient,
    shopifyClient,
    billingClient,
    publicUrl: process.env.PUBLIC_URL,
    allowRegistration: process.env.ACCESS_PATCH_REGISTRATION !== '0',
    mailer: createMailerFromEnv(),
  });

  let schedulerTimer: NodeJS.Timeout | undefined;
  if (process.env.ACCESS_PATCH_SCHEDULER !== '0') {
    const scheduler = new Scheduler({ repo, render });
    schedulerTimer = scheduler.start(Number(process.env.ACCESS_PATCH_SCHEDULER_INTERVAL_MS ?? 60000));
  }

  await app.listen({ port, host });

  const shutdown = async (): Promise<void> => {
    if (schedulerTimer) clearInterval(schedulerTimer);
    await app.close();
    await pool?.end();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
