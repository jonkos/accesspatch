import { fileURLToPath } from 'node:url';
import { createPool, createRepository, runMigrations } from '@accesspatch/store';
import { buildApp } from './app.js';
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

  const app = await buildApp({
    repo,
    token: process.env.ACCESS_PATCH_TOKEN,
    render,
    webDir: process.env.WEB_DIR ?? defaultWebDir,
    logger: true,
    githubToken: process.env.GITHUB_TOKEN,
    githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET,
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
