-- =============================================================
-- 议见 0003_stage3_prereq.sql —— 进入第三阶段前的制度性补丁
-- 1) 立场卡“已发布”必须有用户确认时间，数据库层强制（不只靠 API）
-- 2) 明确记录“主持人可见草稿”是显式设计，避免后续迭代误删
-- =============================================================

-- ---------- 1. 用户确认时间 ----------
alter table public.position_cards
  add column if not exists confirmed_by_user_at timestamptz;

-- 存量已发布卡片按创建时间回填（仅兼容历史数据，新发布必须由 API 写入确认时间）
update public.position_cards
   set confirmed_by_user_at = created_at
 where status = 'published'
   and confirmed_by_user_at is null;

do $$
begin
  alter table public.position_cards
    add constraint position_cards_published_requires_confirmation
    check (status <> 'published' or confirmed_by_user_at is not null);
exception when duplicate_object then null;
end $$;

comment on column public.position_cards.confirmed_by_user_at is
  '用户逐项确认立场卡内容的时间；status=published 时不可为空（数据库 CHECK 强制，防止任何写入口绕过确认步骤）';

-- ---------- 2. 草稿可见性为显式设计 ----------
comment on policy "position_cards_read_host" on public.position_cards is
  '显式策略（非 RLS 顺带放开）：本议题发起人与 admin 需要看到成员立场卡草稿以掌握议事进程、准备暂停报告；仅限该议题主持人，不向其他成员或非成员公开';
