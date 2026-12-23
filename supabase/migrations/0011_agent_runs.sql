-- =============================================================
-- 议见 0011_agent_runs.sql —— 统一入口运行记录（设计文档 1.3）
-- 在 0010_rich_media.sql 之后执行
-- =============================================================

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  community_id text not null,
  issue_id uuid references public.issues(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  surface text not null,
  source text not null,
  text_excerpt text,
  intent text not null,
  scene text not null,
  agent text not null,
  confidence numeric,
  steps jsonb not null default '[]'::jsonb,
  card_kinds text[] not null default '{}',
  needs_confirm boolean not null default false,
  confirmed boolean not null default false,
  latency_ms int,
  fallback boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_runs_community_created
  on public.agent_runs (community_id, created_at desc);

alter table public.agent_runs enable row level security;

-- 社区归属写法沿用 audit_logs：最新一条 community_selected 决定当前用户社区，
-- 未显式选择时按历史兼容规则归默认社区 sunshine_garden。
-- security definer：避免普通居民查询 agent_runs 时被 audit_logs 的 RLS 拦住。
create or replace function public.current_user_community_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select nullif(metadata ->> 'community_id', '')
        from public.audit_logs
       where action = 'community_selected'
         and actor_id = auth.uid()
       order by created_at desc
       limit 1
    ),
    'sunshine_garden'
  );
$$;

drop policy if exists "agent_runs_read_own_community" on public.agent_runs;
create policy "agent_runs_read_own_community" on public.agent_runs
  for select to authenticated
  using (community_id = public.current_user_community_id());

-- 浏览器只读本社区运行记录；写入只允许服务端 service role（绕过 RLS）
revoke insert, update, delete on table public.agent_runs from authenticated, anon;
grant select on table public.agent_runs to authenticated;
grant all privileges on table public.agent_runs to service_role;

comment on table public.agent_runs is
  '统一入口 POST /api/agent/entry 的运行记录：只存结构化字段与摘要，不存模型原文；写入走 service role。';
