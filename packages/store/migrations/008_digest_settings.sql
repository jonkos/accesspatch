alter table projects
  add column if not exists digest_frequency text not null default 'off';

alter table projects
  add column if not exists digest_last_sent_at timestamptz;
