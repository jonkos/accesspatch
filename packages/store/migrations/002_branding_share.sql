alter table projects add column if not exists brand_name text;
alter table projects add column if not exists brand_color text;

alter table reports add column if not exists share_token text;
create unique index if not exists reports_share_token_idx on reports (share_token);
