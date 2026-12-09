-- =============================================================
-- 议见 0006_stage3_flow.sql —— 第三阶段：分歧地图 / 暂停规则 / 方案包盲评
-- 在 0005_embedding_1024.sql 之后执行
-- 核心思路：
--   1) 轮次由应用层显式推进，消息自动归属当前轮次；
--   2) 暂停触发必须留下应用层判定记录，AI 建议单独不得记为已执行；
--   3) 知识库引用扩展到分歧地图与方案包。
-- =============================================================

-- ---------- 1. 引用类型扩展 ----------
alter table public.kb_citations
  drop constraint if exists kb_citations_cited_in_type_check;

alter table public.kb_citations
  add constraint kb_citations_cited_in_type_check
  check (cited_in_type in (
    'position', 'pause_report', 'consensus_card', 'chat', 'message',
    'divergence_map', 'proposal_bundle'
  ));

-- ---------- 2. 轮次 ----------
alter table public.issues
  add column if not exists positioning_round int not null default 1;

do $$
begin
  alter table public.issues
    add constraint issues_positioning_round_positive check (positioning_round >= 1);
exception when duplicate_object then null;
end $$;

alter table public.room_messages
  add column if not exists round_number int not null default 1;

comment on column public.issues.positioning_round is
  'POSITIONING / HYBRIDIZING 的当前轮次；由主持人在应用层显式推进，AI 不得自行加轮';

comment on column public.room_messages.round_number is
  '消息所属轮次，由触发器从 issues.positioning_round 写入，保证循环检测有确定性依据';

create or replace function public.set_room_message_round()
returns trigger
language plpgsql
as $$
begin
  select positioning_round into new.round_number
    from public.issues
   where id = new.issue_id;
  if new.round_number is null then
    new.round_number := 1;
  end if;
  return new;
end;
$$;

create trigger trg_room_messages_round
  before insert on public.room_messages
  for each row execute function public.set_room_message_round();

-- ---------- 3. 暂停触发记录：AI 建议与人工/规则触发分离 ----------
create table if not exists public.pause_trigger_events (
  id            uuid primary key default gen_random_uuid(),
  issue_id      uuid not null references public.issues (id) on delete cascade,
  trigger_type  text not null,
  initiated_by  uuid references public.profiles (id) on delete set null,
  evidence      jsonb not null default '{}'::jsonb,
  acted         boolean not null default false,
  created_at    timestamptz not null default now(),
  constraint pause_trigger_type_check
    check (trigger_type in (
      'manual_pause', 'loop_detected', 'missing_info_timeout',
      'emotional_escalation', 'ai_suggested'
    )),
  -- 制度底线：AI 建议可以记录，但永远不能单独记为“已执行暂停”
  constraint ai_suggestion_never_acts
    check (not (trigger_type = 'ai_suggested' and acted = true))
);

create index if not exists idx_pause_trigger_events_issue
  on public.pause_trigger_events (issue_id, created_at desc);

alter table public.pause_trigger_events enable row level security;

drop policy if exists "pause_trigger_events_read" on public.pause_trigger_events;
create policy "pause_trigger_events_read" on public.pause_trigger_events
  for select to authenticated
  using (public.is_issue_member(issue_id));

comment on table public.pause_trigger_events is
  '应用层暂停判定留痕：manual_pause / loop_detected / missing_info_timeout 可 acted=true；ai_suggested 由 CHECK 强制 acted=false，AI 建议不单独触发暂停';

-- ---------- 4. 便于循环检测与审计的索引 ----------
create index if not exists idx_room_messages_issue_round
  on public.room_messages (issue_id, round_number, created_at);

create index if not exists idx_bundle_evaluations_user
  on public.bundle_evaluations (user_id);
