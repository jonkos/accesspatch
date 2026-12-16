create table if not exists audit_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  actor_type text not null default 'system',
  actor_id uuid,
  actor_email text,
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_events_project_created_idx
  on audit_events (project_id, created_at desc);
