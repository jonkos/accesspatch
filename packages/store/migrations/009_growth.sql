create table if not exists public_scans (
  id uuid primary key default gen_random_uuid(),
  share_token text not null unique,
  url text not null,
  hostname text not null,
  result jsonb not null,
  lead_email text,
  created_at timestamptz not null default now()
);

create index if not exists public_scans_created_at_idx
  on public_scans (created_at desc);

create table if not exists page_views (
  id uuid primary key default gen_random_uuid(),
  site text not null,
  path text not null,
  referrer text,
  created_at timestamptz not null default now()
);

create index if not exists page_views_created_at_idx
  on page_views (created_at desc);
