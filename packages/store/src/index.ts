import { Pool } from 'pg';
import type { Repository } from './types.js';
import { InMemoryRepository } from './memory.js';
import { PostgresRepository } from './postgres.js';

export * from './types.js';
export { InMemoryRepository } from './memory.js';
export { PostgresRepository } from './postgres.js';
export { runMigrations, defaultMigrationsDir } from './migrations.js';
export { fingerprintIssue } from './fingerprint.js';
export { mergeIssues } from './merge.js';
export type { MergeInput, MergeResult, NewIssueRecord } from './merge.js';

export function createPool(databaseUrl: string): Pool {
  return new Pool({ connectionString: databaseUrl });
}

export function createRepository(options: { databaseUrl?: string; pool?: Pool } = {}): Repository {
  if (options.pool) return new PostgresRepository(options.pool);
  if (options.databaseUrl) return new PostgresRepository(createPool(options.databaseUrl));
  return new InMemoryRepository();
}
