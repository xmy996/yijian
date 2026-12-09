-- 云端联调权限补丁：RLS 决定“能看哪些行”，GRANT 决定“能否访问表”。
-- 在 Supabase SQL Editor 以 postgres 执行；service_role 仅用于 Next.js 服务端。

-- 知识审核需要持久化“退回”状态；approved 仍决定条目是否进入智库。
alter table public.kb_entries
  add column if not exists review_status text not null default 'pending';

update public.kb_entries
   set review_status = 'approved'
 where approved = true
   and review_status = 'pending';

do $$
begin
  alter table public.kb_entries
    add constraint kb_entries_review_status_check
    check (review_status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null;
end $$;

grant usage on schema public to authenticated, service_role;

-- 浏览器只读业务数据，所有写操作仍由 Next.js API 使用 service_role 完成。
grant select on table
  public.profiles,
  public.issues,
  public.issue_stage_transitions,
  public.issue_members,
  public.meeting_rooms,
  public.room_messages,
  public.issue_framings,
  public.divergence_maps,
  public.position_cards,
  public.pause_reports,
  public.proposal_bundles,
  public.bundle_evaluations,
  public.trade_records,
  public.consensus_cards,
  public.tasks,
  public.kb_entries,
  public.kb_citations,
  public.audit_logs
  to authenticated;

-- 个人页只写本人画像；RLS policy 继续限制 user_id = auth.uid()。
grant select, insert, update, delete on table public.negotiation_profiles to authenticated;
grant update (display_name, age_mode) on table public.profiles to authenticated;

-- 服务端管理客户端需要读写全部业务表，并调用状态机函数。
grant all privileges on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
