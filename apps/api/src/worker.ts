import { createPool, createRepository, runMigrations } from '@accesspatch/store';
import { createMailerFromEnv } from './mailer.js';
import { DigestScheduler } from './digest.js';
import { Scheduler } from './scheduler.js';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const render = process.env.ACCESS_PATCH_RENDER === '1';

  const pool = databaseUrl ? createPool(databaseUrl) : undefined;
  if (pool) await runMigrations(pool);

  const repo = createRepository(pool ? { pool } : {});
  const mailer = createMailerFromEnv();
  const publicUrl = process.env.PUBLIC_URL;
  const scheduler = new Scheduler({ repo, render, mailer, publicUrl });
  const digestScheduler = new DigestScheduler({
    repo,
    mailer,
    publicUrl,
  });
  const intervalMs = Number(process.env.ACCESS_PATCH_SCHEDULER_INTERVAL_MS ?? 60000);
  const timer = scheduler.start(intervalMs);
  const digestTimer = digestScheduler.start(
    Number(process.env.ACCESS_PATCH_DIGEST_INTERVAL_MS ?? intervalMs),
  );

  console.log(`AccessPatch worker started (interval ${intervalMs}ms)`);

  const shutdown = async (): Promise<void> => {
    clearInterval(timer);
    clearInterval(digestTimer);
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
