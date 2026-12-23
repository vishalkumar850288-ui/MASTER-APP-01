create table if not exists public.content_nodes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete cascade,
  parent_type text not null check (parent_type in ('batch','subject','chapter','topic','folder','video')),
  parent_id uuid not null,
  node_type text not null check (node_type in ('folder','video','pdf','quiz')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  deleted_at timestamptz,
  video_url text check (video_url is null or video_url ~* '^https://'),
  video_storage_path text,
  resource_url text check (resource_url is null or resource_url ~* '^https://'),
  storage_path text,
  quiz_type text check (quiz_type is null or quiz_type in ('link','html','file')),
  quiz_url text check (quiz_url is null or quiz_url ~* '^https://'),
  quiz_html text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint content_nodes_parent_not_self check (parent_id <> id),
  constraint content_nodes_media_shape check (
    (node_type='folder' and video_url is null and video_storage_path is null and resource_url is null and storage_path is null and quiz_type is null and quiz_url is null and quiz_html is null)
    or (node_type='video' and (video_url is not null or video_storage_path is not null) and resource_url is null and storage_path is null and quiz_type is null and quiz_url is null and quiz_html is null)
    or (node_type='pdf' and video_url is null and video_storage_path is null and (resource_url is not null or storage_path is not null) and quiz_type is null and quiz_url is null and quiz_html is null)
    or (node_type='quiz' and video_url is null and video_storage_path is null and resource_url is null and quiz_type is not null and ((quiz_type='html' and quiz_html is not null) or (quiz_type in ('link','file') and (quiz_url is not null or storage_path is not null))))
  )
);
create index if not exists content_nodes_parent_idx on public.content_nodes(batch_id,parent_type,parent_id,sort_order) where deleted_at is null and is_active=true;
create index if not exists content_nodes_batch_idx on public.content_nodes(batch_id) where deleted_at is null;
alter table public.content_nodes enable row level security;

insert into public.content_nodes (id,batch_id,parent_type,parent_id,node_type,title,sort_order,is_active,deleted_at,video_url,video_storage_path,created_at,updated_at)
select c.id,s.batch_id,'topic',c.topic_id,'video',c.title,c.series_no,c.is_active,c.deleted_at,c.video_url,c.video_storage_path,c.created_at,c.updated_at
from public.classes c join public.topics t on t.id=c.topic_id join public.chapters ch on ch.id=t.chapter_id join public.subjects s on s.id=ch.subject_id
on conflict (id) do nothing;

insert into public.content_nodes (batch_id,parent_type,parent_id,node_type,title,sort_order,is_active,deleted_at,resource_url,storage_path,created_at,updated_at)
select s.batch_id,'video',p.class_id,'pdf',p.title,p.sort_order,p.is_active,p.deleted_at,p.url,p.storage_path,p.created_at,p.updated_at
from public.class_pdfs p join public.classes c on c.id=p.class_id join public.topics t on t.id=c.topic_id join public.chapters ch on ch.id=t.chapter_id join public.subjects s on s.id=ch.subject_id
on conflict do nothing;

insert into public.content_nodes (batch_id,parent_type,parent_id,node_type,title,sort_order,is_active,deleted_at,quiz_type,quiz_url,quiz_html,storage_path,created_at,updated_at)
select s.batch_id,'video',q.class_id,'quiz',q.title,q.sort_order,q.is_active,q.deleted_at,q.quiz_type,q.quiz_url,q.quiz_html,q.storage_path,q.created_at,q.updated_at
from public.class_quizzes q join public.classes c on c.id=q.class_id join public.topics t on t.id=c.topic_id join public.chapters ch on ch.id=t.chapter_id join public.subjects s on s.id=ch.subject_id
on conflict do nothing;