alter table public.batches
  add column if not exists subject_names text[] not null default '{}'::text[];

comment on column public.batches.subject_names is
  'Admin-defined subject labels used by the student app home filters; separate from the protected learning-content subject tree.';
