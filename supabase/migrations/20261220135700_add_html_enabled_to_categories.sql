alter table public.categories
  add column if not exists html_enabled boolean not null default false;
