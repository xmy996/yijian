-- =============================================================
-- 议见 0013_agent_jobs.sql —— 主任智能体后台巡检任务（设计文档 3.1）
-- 在 0012_agent_handoffs.sql 之后执行
-- =============================================================

create table if not exists public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  community_id text not null,
  job_type text not null
    check (job_type in ('daily_director_patrol', 'overdue_scan', 'silent_scan')),
  job_date date not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'done', 'failed')),
  result jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (community_id, job_type, job_date)
);

create index if not exists idx_agent_jobs_community_date
  on public.agent_jobs (community_id, job_date);

alter table public.agent_jobs enable row level security;

-- select：仅本社区管理员可见；沿用 0011 的 current_user_community_id() 与 0001 的管理角色判定
drop policy if exists "agent_jobs_read_own_community_admin" on public.agent_jobs;
create policy "agent_jobs_read_own_community_admin" on public.agent_jobs
  for select to authenticated
  using (
    community_id = public.current_user_community_id()
    and exists (
      select 1
      from public.profiles
      where profiles.id = auth.uid()
        and profiles.role in ('admin', 'facilitator')
    )
  );

-- 写入 / 更新只走 service_role（绕过 RLS）；浏览器角色只读
revoke insert, update, delete on table public.agent_jobs from authenticated, anon;
grant select on table public.agent_jobs to authenticated;
grant all privileges on table public.agent_jobs to service_role;

comment on table public.agent_jobs is
  '智能体后台巡检任务：每日主任巡检等按 (community_id, job_type, job_date) 幂等，只做规则计算不调用模型。';

-- =============================================================
-- 定时配置（当前交付为注释方案，未实际启用；完整版见 docs/巡检定时配置.md）
-- 数据库 pg_cron 默认按 UTC 计算：Asia/Shanghai 07:30 = UTC 前一日 23:30
-- 例：pg_cron + pg_net（需部署后公网可达的巡检接口与独立 PATROL_CRON_SECRET）：
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
--
-- select cron.schedule(
--   'yijian-daily-patrol-0730-shanghai',
--   '30 23 * * *', -- UTC 23:30 = 次日 07:30 Asia/Shanghai
--   $$
--     select net.http_post(
--       url := 'https://<部署域名>/api/agent/patrol',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-patrol-secret', current_setting('app.patrol_cron_secret', true)
--       ),
--       body := jsonb_build_object('community_id', 'sunshine_garden')
--     );
--   $$
-- );
--
-- 注意：不要使用 service_role key；服务端需配置同值 PATROL_CRON_SECRET 环境变量。
-- =============================================================
