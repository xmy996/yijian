-- 第四十三阶段：议见厅富媒体附件 + 社区动态（社区公告 / 邻居互助）。
-- 附件与社区贴图都进私有 bucket，浏览器不直连 Storage，统一由服务端鉴权后转发。

-- 消息类型枚举补上 attachment（PG 12+ 支持 if not exists）
alter type public.message_type add value if not exists 'attachment';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'room-attachments',
  'room-attachments',
  false,
  20971520,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  community_id text not null default 'sunshine_garden',
  kind text not null check (kind in ('announcement', 'mutual_aid')),
  title text,
  body text not null,
  image_path text,
  image_mime text,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null default '邻居',
  author_role text,
  created_at timestamptz not null default now()
);

create index if not exists community_posts_feed_idx
  on public.community_posts (community_id, created_at desc);

alter table public.community_posts enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'community_posts'
      and policyname = 'community_posts_public_read'
  ) then
    create policy community_posts_public_read
      on public.community_posts
      for select
      using (true);
  end if;
end $$;
