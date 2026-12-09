-- =============================================================
-- 议见 0005_embedding_1024.sql
-- Embedding 供应商改为硅基流动 BAAI/bge-m3（原生 1024 维）。
-- 对应调整 kb_entries.embedding 与 match_kb_entries 的维度。
-- 注意：执行时 kb_entries 中不能已有非空 embedding（本项目尚无正式种子，安全）。
-- =============================================================

alter table public.kb_entries
  alter column embedding type vector(1024);

comment on column public.kb_entries.embedding is
  'BAAI/bge-m3 1024 维向量；更换 Embedding 模型时必须同步修改 match_kb_entries 并重灌种子';

drop function if exists public.match_kb_entries(vector, public.kb_layer, double precision, integer);

create or replace function public.match_kb_entries(
  query_embedding vector(1024),
  target_layer    public.kb_layer default null,
  match_threshold float default 0.7,
  match_count     int default 10
)
returns table (
  id           uuid,
  layer        public.kb_layer,
  title        text,
  content      text,
  source_ref   text,
  community_id text,
  similarity   float
)
language sql
stable
as $$
  select e.id,
         e.layer,
         e.title,
         e.content,
         e.source_ref,
         e.community_id,
         1 - (e.embedding <=> query_embedding) as similarity
    from public.kb_entries e
   where e.approved = true
     and e.embedding is not null
     and (target_layer is null or e.layer = target_layer)
     and 1 - (e.embedding <=> query_embedding) > match_threshold
   order by e.embedding <=> query_embedding
   limit match_count;
$$;

grant execute on function public.match_kb_entries(vector, public.kb_layer, float, int) to authenticated;
