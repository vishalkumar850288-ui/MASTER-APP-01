delete from public.content_nodes
where parent_type='video' and node_type in ('pdf','quiz');

insert into public.content_nodes
(id,batch_id,parent_type,parent_id,node_type,title,sort_order,is_active,deleted_at,resource_url,storage_path,created_at,updated_at)
select p.id,s.batch_id,'video',p.class_id,'pdf',p.title,p.sort_order,p.is_active,p.deleted_at,p.url,p.storage_path,p.created_at,p.updated_at
from public.class_pdfs p
join public.classes c on c.id=p.class_id
join public.topics t on t.id=c.topic_id
join public.chapters ch on ch.id=t.chapter_id
join public.subjects s on s.id=ch.subject_id;

insert into public.content_nodes
(id,batch_id,parent_type,parent_id,node_type,title,sort_order,is_active,deleted_at,quiz_type,quiz_url,quiz_html,storage_path,created_at,updated_at)
select q.id,s.batch_id,'video',q.class_id,'quiz',q.title,q.sort_order,q.is_active,q.deleted_at,q.quiz_type,q.quiz_url,q.quiz_html,q.storage_path,q.created_at,q.updated_at
from public.class_quizzes q
join public.classes c on c.id=q.class_id
join public.topics t on t.id=c.topic_id
join public.chapters ch on ch.id=t.chapter_id
join public.subjects s on s.id=ch.subject_id;
