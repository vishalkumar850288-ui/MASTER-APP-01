alter table public.notifications
  add column if not exists image_urls jsonb not null default '[]'::jsonb;

insert into storage.buckets (id, name, public)
values ('master-notifications', 'master-notifications', true)
on conflict (id) do update set public = true;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'Admins upload notification images'
  ) then
    create policy "Admins upload notification images"
      on storage.objects for insert to authenticated
      with check (
        bucket_id = 'master-notifications'
        and (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'super_admin')
      );
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'Admins update notification images'
  ) then
    create policy "Admins update notification images"
      on storage.objects for update to authenticated
      using (
        bucket_id = 'master-notifications'
        and (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'super_admin')
      )
      with check (
        bucket_id = 'master-notifications'
        and (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'super_admin')
      );
  end if;
end
$$;
