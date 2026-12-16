create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists targets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  url text not null,
  repo_owner text,
  repo_name text,
  branch text,
  schedule text not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists scans (
  id uuid primary key default gen_random_uuid(),
  target_id uuid not null references targets(id) on delete cascade,
  status text not null default 'queued',
  issue_count integer not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists issues (
  id uuid primary key default gen_random_uuid(),
  target_id uuid not null references targets(id) on delete cascade,
  scan_id uuid not null references scans(id) on delete cascade,
  fingerprint text not null,
  rule_id text not null,
  wcag text not null,
  severity text not null,
  message text not null,
  target text not null,
  html text,
  fixable boolean not null default false,
  status text not null default 'open',
  first_seen_scan_id uuid not null references scans(id),
  last_seen_scan_id uuid not null references scans(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_id, fingerprint)
);

create table if not exists fixes (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  rule_id text not null,
  status text not null default 'proposed',
  pr_url text,
  created_at timestamptz not null default now()
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  target_id uuid not null references targets(id) on delete cascade,
  standard text not null,
  html text not null,
  created_at timestamptz not null default now()
);
