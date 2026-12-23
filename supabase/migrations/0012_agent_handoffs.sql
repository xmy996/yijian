-- =============================================================
-- 议见 0012_agent_handoffs.sql —— 智能体交接单（设计文档 2.1）
-- 在 0011_agent_runs.sql 之后执行
-- =============================================================

create table if not exists public.agent_handoffs (
  id uuid primary key default gen_random_uuid(),
  community_id text not null,
  issue_id uuid references public.issues(id) on delete cascade,
  run_id uuid references public.agent_runs(id) on delete set null,
  seq int not null default 1,
  from_agent text not null,
  to_agent text not null,
  trigger_event text not null,
  reason text not null,
  payload jsonb not null default '{}'::jsonb,
  requires_confirm boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected', 'executed', 'skipped')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  executed_at timestamptz
);

create index if not exists idx_agent_handoffs_issue
  on public.agent_handoffs (issue_id, created_at);

alter table public.agent_handoffs enable row level security;

-- select：同社区成员可见（复用 0011 的 current_user_community_id()）；写入仅服务端 service role
drop policy if exists "agent_handoffs_read_own_community" on public.agent_handoffs;
create policy "agent_handoffs_read_own_community" on public.agent_handoffs
  for select to authenticated
  using (community_id = public.current_user_community_id());

revoke insert, update, delete on table public.agent_handoffs from authenticated, anon;
grant select on table public.agent_handoffs to authenticated;
grant all privileges on table public.agent_handoffs to service_role;

comment on table public.agent_handoffs is
  '智能体交接单：记录 from_agent → to_agent 的协同轨迹，一条议题链最多 6 步；写入走 service role。';
