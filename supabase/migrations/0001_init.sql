-- =============================================================
-- 议见（yijian） 0001_init.sql
-- 直接在 Supabase SQL Editor 执行（仅执行一次）
-- 修订说明：按第一阶段确认意见调整（矩阵配置表 / CLOSED 双类型 / PAUSED 冻结 / RLS）
-- =============================================================

create extension if not exists vector;

-- ---------- 枚举 ----------
create type public.user_role as enum ('resident', 'facilitator', 'admin', 'expert', 'observer');
create type public.age_mode as enum ('standard', 'senior');

-- 状态机唯一权威取值
create type public.issue_stage as enum (
  'DRAFT', 'FRAMING', 'POSITIONING', 'HYBRIDIZING', 'CONSOLIDATING',
  'PAUSED', 'PAUSED_REPORT', 'CLOSED'
);

-- 结案类型：closed_without_consensus 不计入谈拢率，但议题永久存档可检索
create type public.closure_type as enum ('closed_with_consensus', 'closed_without_consensus');

create type public.stakeholder_type as enum (
  'resident', 'owner', 'tenant', 'property_management', 'committee', 'government', 'expert', 'other'
);
create type public.room_type as enum ('main', 'breakout');
create type public.divergence_type as enum ('principle', 'distribution', 'missing_info');
create type public.position_status as enum ('draft', 'published');
create type public.bundle_evaluation as enum ('acceptable', 'discussable', 'unacceptable');
create type public.trade_status as enum ('proposed', 'accepted', 'rejected', 'expired');
create type public.consensus_status as enum ('draft', 'confirmed');
create type public.task_status as enum ('pending', 'in_progress', 'done', 'cancelled');
create type public.kb_layer as enum ('normative', 'case', 'procedural');
create type public.cited_in_type as enum ('position', 'pause_report', 'consensus_card');
create type public.message_type as enum (
  'text', 'voice', 'position_card', 'proposal_bundle', 'pause_report', 'consensus_card', 'system'
);
create type public.transition_kind as enum ('advance', 'pause', 'resume', 'rollback', 'close');

-- =============================================================
-- 状态机转换矩阵（唯一配置源，可直接查询）
-- =============================================================
create table public.issue_stage_transitions (
  from_stage public.issue_stage not null,
  to_stage   public.issue_stage not null,
  kind       public.transition_kind not null,
  description text not null,
  primary key (from_stage, to_stage)
);

insert into public.issue_stage_transitions (from_stage, to_stage, kind, description) values
  ('DRAFT',         'FRAMING',        'advance',  '发起人确认议题塑形结果后进入 FRAMING'),
  ('FRAMING',       'POSITIONING',    'advance',  '分歧层次对齐且主要相关方完成初始表达'),
  ('FRAMING',       'PAUSED',         'pause',    '临时冻结：事实缺失或情绪升级'),
  ('POSITIONING',   'HYBRIDIZING',    'advance',  '主要立场结构化表达且完成至少一轮交叉质询'),
  ('POSITIONING',   'PAUSED',         'pause',    '临时冻结：同一分歧点连续 N 轮无新增信息'),
  ('POSITIONING',   'PAUSED_REPORT',  'rollback', '生成阶段性分歧报告，等待决策'),
  ('HYBRIDIZING',   'CONSOLIDATING',  'advance',  '方案包达到共识阈值'),
  ('HYBRIDIZING',   'PAUSED',         'pause',    '临时冻结：条件交换僵持'),
  ('HYBRIDIZING',   'PAUSED_REPORT',  'rollback', '方案包均未达阈值，生成阶段性分歧报告'),
  ('CONSOLIDATING', 'CLOSED',         'close',    '谈拢卡逐项确认（或明确无共识结案）'),
  ('CONSOLIDATING', 'POSITIONING',    'rollback', '谈拢卡确认失败，退回立场阶段'),
  ('CONSOLIDATING', 'PAUSED_REPORT',  'rollback', '确认失败且无继续条件，转报告等待决策'),
  ('PAUSED',        'FRAMING',        'resume',   '恢复冻结：仅可恢复进入 PAUSED 前的阶段'),
  ('PAUSED',        'POSITIONING',    'resume',   '恢复冻结：仅可恢复进入 PAUSED 前的阶段'),
  ('PAUSED',        'HYBRIDIZING',    'resume',   '恢复冻结：仅可恢复进入 PAUSED 前的阶段'),
  ('PAUSED',        'CONSOLIDATING',  'resume',   '恢复冻结：仅可恢复进入 PAUSED 前的阶段'),
  ('PAUSED_REPORT', 'POSITIONING',    'rollback', '发起人或主持人决定回到立场阶段继续'),
  ('PAUSED_REPORT', 'HYBRIDIZING',    'rollback', '发起人或主持人决定回到方案阶段继续'),
  ('PAUSED_REPORT', 'CLOSED',         'close',    '发起人或主持人决定无共识结案');

-- ---------- 用户与画像 ----------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  role        public.user_role not null default 'resident',
  age_mode    public.age_mode not null default 'standard',
  created_at  timestamptz not null default now()
);

-- 新用户注册时自动建立 profile（Supabase Auth 触发器）
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, '居民'), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.negotiation_profiles (
  user_id              uuid primary key references public.profiles (id) on delete cascade,
  value_tags           jsonb not null default '[]'::jsonb,
  concern_domains      text[] not null default '{}',
  expression_style     text,
  proxy_signal_enabled boolean not null default false,
  updated_at           timestamptz not null default now()
);

-- ---------- 议题与会议室 ----------
create table public.issues (
  id                  uuid primary key default gen_random_uuid(),
  title               text not null,
  description         text,
  template_type       text not null,          -- elevator / parking / pet / noise / public_space / property_fee
  created_by          uuid references public.profiles (id) on delete set null,
  current_stage       public.issue_stage not null default 'DRAFT',
  consensus_threshold numeric(3, 2) not null default 0.70
                      check (consensus_threshold > 0 and consensus_threshold <= 1),
  paused_from         public.issue_stage,    -- 进入 PAUSED 前的阶段，用于恢复校验
  closure_type        public.closure_type,    -- 仅 CLOSED 时有值
  closed_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint closed_requires_closure_type
    check (current_stage <> 'CLOSED' or closure_type is not null)
);

create table public.issue_members (
  id               uuid primary key default gen_random_uuid(),
  issue_id         uuid not null references public.issues (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  stakeholder_type public.stakeholder_type not null default 'resident',
  joined_at        timestamptz not null default now(),
  unique (issue_id, user_id)
);

create table public.meeting_rooms (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues (id) on delete cascade,
  room_type  public.room_type not null default 'main',
  created_at timestamptz not null default now()
);

-- 议见厅消息流：payload 承载结构化消息（立场卡/方案包/暂停卡/谈拢卡引用）
create table public.room_messages (
  id           uuid primary key default gen_random_uuid(),
  issue_id     uuid not null references public.issues (id) on delete cascade,
  sender_id    uuid references public.profiles (id) on delete set null,
  message_type public.message_type not null default 'text',
  body         text,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

-- ---------- 阶段产出 ----------
-- DRAFT 阶段产出：历史按 stage_version 递增保存，不覆盖
create table public.issue_framings (
  id               uuid primary key default gen_random_uuid(),
  issue_id         uuid not null references public.issues (id) on delete cascade,
  stage_version    int not null default 1,
  stakeholders     jsonb not null default '[]'::jsonb,
  suggested_rules  jsonb not null default '{}'::jsonb,
  framing_summary  text,
  created_at       timestamptz not null default now(),
  unique (issue_id, stage_version)
);

create table public.divergence_maps (
  id            uuid primary key default gen_random_uuid(),
  issue_id      uuid not null references public.issues (id) on delete cascade,
  stage_version int not null default 1,
  nodes         jsonb not null default '[]'::jsonb,  -- [{description, involved_parties, divergence_type}]
  created_at    timestamptz not null default now(),
  unique (issue_id, stage_version)
);

create table public.position_cards (
  id                    uuid primary key default gen_random_uuid(),
  issue_id              uuid not null references public.issues (id) on delete cascade,
  user_id               uuid not null references public.profiles (id) on delete cascade,
  position              text not null,
  reasons               text not null,
  acceptable_boundaries jsonb not null default '[]'::jsonb,
  status                public.position_status not null default 'draft',
  round_number          int not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table public.pause_reports (
  id                uuid primary key default gen_random_uuid(),
  issue_id          uuid not null references public.issues (id) on delete cascade,
  trigger_reason    text not null,
  reached_consensus jsonb not null default '[]'::jsonb,
  unresolved        jsonb not null default '[]'::jsonb,
  missing_info      text,
  created_at        timestamptz not null default now()
);

-- ---------- 方案与共识 ----------
create table public.proposal_bundles (
  id           uuid primary key default gen_random_uuid(),
  issue_id     uuid not null references public.issues (id) on delete cascade,
  bundle_label text not null,
  satisfies    jsonb not null default '[]'::jsonb,
  unmet        jsonb not null default '[]'::jsonb,
  basis        jsonb not null default '[]'::jsonb,
  created_at   timestamptz not null default now()
);

create table public.bundle_evaluations (
  id         uuid primary key default gen_random_uuid(),
  bundle_id  uuid not null references public.proposal_bundles (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  evaluation public.bundle_evaluation not null,
  reason     text,
  created_at timestamptz not null default now(),
  unique (bundle_id, user_id)
);

create table public.trade_records (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues (id) on delete cascade,
  from_user  uuid not null references public.profiles (id) on delete cascade,
  concession text not null,
  to_user    uuid not null references public.profiles (id) on delete cascade,
  exchange   text not null,
  status     public.trade_status not null default 'proposed',
  created_at timestamptz not null default now()
);

create table public.consensus_cards (
  id           uuid primary key default gen_random_uuid(),
  issue_id     uuid not null references public.issues (id) on delete cascade,
  content      jsonb not null,   -- {consensus_items, agreeing_parties, conditions, minority_opinions, review_plan}
  status       public.consensus_status not null default 'draft',
  confirmed_at timestamptz,
  created_at   timestamptz not null default now(),
  -- 少数意见字段必须在结构上存在；为空数组仅允许“确实无少数意见”，由应用层校验
  constraint consensus_card_has_minority_field check (content ? 'minority_opinions')
);

create table public.tasks (
  id                uuid primary key default gen_random_uuid(),
  issue_id          uuid not null references public.issues (id) on delete cascade,
  consensus_card_id uuid references public.consensus_cards (id) on delete set null,
  assignee          uuid references public.profiles (id) on delete set null,
  assignee_type     text,
  description       text not null,
  due_date          date,
  status            public.task_status not null default 'pending',
  created_at        timestamptz not null default now()
);

-- ---------- 知识库 ----------
create table public.kb_entries (
  id           uuid primary key default gen_random_uuid(),
  layer        public.kb_layer not null,
  title        text not null,
  content      text not null,
  source_ref   text not null,           -- 可点击溯源的原始出处
  community_id text,
  approved     boolean not null default false,
  embedding    vector(1536),
  created_at   timestamptz not null default now()
);

create table public.kb_citations (
  id            uuid primary key default gen_random_uuid(),
  entry_id      uuid not null references public.kb_entries (id) on delete cascade,
  cited_in_type public.cited_in_type not null,
  cited_in_id   uuid not null,
  created_at    timestamptz not null default now()
);

-- ---------- 审计 ----------
create table public.audit_logs (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null,
  target_type text,
  target_id   uuid,
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- ---------- 索引 ----------
create index idx_issues_stage          on public.issues (current_stage);
create index idx_issues_closure        on public.issues (closure_type) where closure_type is not null;
create index idx_issue_members_issue   on public.issue_members (issue_id);
create index idx_issue_members_user    on public.issue_members (user_id);
create index idx_room_messages_issue   on public.room_messages (issue_id, created_at);
create index idx_position_cards_issue  on public.position_cards (issue_id, status);
create index idx_divergence_maps_issue on public.divergence_maps (issue_id);
create index idx_bundles_issue         on public.proposal_bundles (issue_id);
create index idx_evaluations_bundle    on public.bundle_evaluations (bundle_id);
create index idx_tasks_issue           on public.tasks (issue_id);
create index idx_kb_entries_layer      on public.kb_entries (layer, approved);
create index idx_kb_entries_embedding  on public.kb_entries using ivfflat (embedding vector_cosine_ops) with (lists = 100);
create index idx_kb_citations_target   on public.kb_citations (cited_in_type, cited_in_id);
create index idx_audit_logs_target     on public.audit_logs (target_type, target_id);
create index idx_audit_logs_created    on public.audit_logs (created_at desc);

-- ---------- updated_at ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_issues_touch before update on public.issues
  for each row execute function public.touch_updated_at();
create trigger trg_position_cards_touch before update on public.position_cards
  for each row execute function public.touch_updated_at();
create trigger trg_negotiation_profiles_touch before update on public.negotiation_profiles
  for each row execute function public.touch_updated_at();

-- =============================================================
-- PAUSED 冻结约束（数据库层兜底）
--   - PAUSED：消息只读（仅允许 system 消息）、不能提交新立场卡
--   - 非 POSITIONING：不能提交立场卡
-- =============================================================
create or replace function public.guard_position_card_insert()
returns trigger language plpgsql as $$
declare
  v_stage public.issue_stage;
begin
  select current_stage into v_stage from public.issues where id = new.issue_id;
  if v_stage is distinct from 'POSITIONING' then
    raise exception 'POSITION_CARD_NOT_ALLOWED_IN_STAGE: %', v_stage using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger trg_position_cards_stage_guard before insert on public.position_cards
  for each row execute function public.guard_position_card_insert();

create or replace function public.guard_room_message_insert()
returns trigger language plpgsql as $$
declare
  v_stage public.issue_stage;
begin
  select current_stage into v_stage from public.issues where id = new.issue_id;
  if v_stage in ('PAUSED', 'CLOSED') and new.message_type <> 'system' then
    raise exception 'ISSUE_FROZEN_READ_ONLY: %', v_stage using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger trg_room_messages_freeze before insert on public.room_messages
  for each row execute function public.guard_room_message_insert();

-- =============================================================
-- 状态机：唯一合法转换由 issue_stage_transitions 驱动，不写 if-else 矩阵
-- =============================================================
create or replace function public.advance_issue_stage(
  p_issue_id     uuid,
  p_next_stage   public.issue_stage,
  p_actor        uuid default null,
  p_closure_type public.closure_type default null,
  p_metadata     jsonb default '{}'::jsonb
) returns public.issues
language plpgsql
security definer
set search_path = public
as $$
declare
  v_issue public.issues;
  v_rule  public.issue_stage_transitions;
  v_from  public.issue_stage;
begin
  select * into v_issue from public.issues where id = p_issue_id for update;
  if not found then
    raise exception 'ISSUE_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_from := v_issue.current_stage;

  select * into v_rule
    from public.issue_stage_transitions
   where from_stage = v_from and to_stage = p_next_stage;

  if not found then
    raise exception 'ILLEGAL_STAGE_TRANSITION: % -> %（该转换不在 issue_stage_transitions 允许集中）', v_from, p_next_stage
      using errcode = 'P0001';
  end if;

  if v_rule.kind = 'resume' and v_issue.paused_from is distinct from p_next_stage then
    raise exception 'INVALID_RESUME_TARGET: 当前 PAUSED 只能恢复至 %，请求为 %', v_issue.paused_from, p_next_stage
      using errcode = 'P0001';
  end if;

  if p_next_stage = 'CLOSED' and p_closure_type is null then
    raise exception 'CLOSURE_TYPE_REQUIRED: 结案必须声明 closed_with_consensus 或 closed_without_consensus'
      using errcode = 'P0001';
  end if;

  -- 阶段推进入口只允许议题发起人 / 主持人 / 管理员
  if p_actor is not null
     and p_actor <> coalesce(v_issue.created_by, '00000000-0000-0000-0000-000000000000'::uuid)
     and not exists (
       select 1 from public.profiles
        where id = p_actor and role in ('facilitator', 'admin')
     ) then
    raise exception 'FORBIDDEN_STAGE_TRANSITION: 仅议题发起人、主持人或管理员可推进阶段'
      using errcode = '42501';
  end if;

  update public.issues
     set current_stage = p_next_stage,
         paused_from   = case
                           when p_next_stage = 'PAUSED' then v_from
                           when v_from = 'PAUSED' then null
                           else null
                         end,
         closure_type  = case when p_next_stage = 'CLOSED' then p_closure_type else null end,
         closed_at     = case when p_next_stage = 'CLOSED' then now() else null end
   where id = p_issue_id
   returning * into v_issue;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    p_actor,
    'stage_transition',
    'issue',
    p_issue_id,
    jsonb_build_object(
      'from', v_from,
      'to', p_next_stage,
      'kind', v_rule.kind,
      'closure_type', p_closure_type
    ) || coalesce(p_metadata, '{}'::jsonb)
  );

  return v_issue;
end;
$$;

-- 谈拢率：closed_without_consensus 不计入分子，但议题永久存档（issues 表 + closure_type 索引）
create or replace view public.v_consensus_rate as
select
  count(*) filter (where current_stage = 'CLOSED')                              as closed_total,
  count(*) filter (where closure_type = 'closed_with_consensus')                as closed_with_consensus,
  count(*) filter (where closure_type = 'closed_without_consensus')             as closed_without_consensus,
  case
    when count(*) filter (where current_stage = 'CLOSED') = 0 then null
    else round(
      (count(*) filter (where closure_type = 'closed_with_consensus'))::numeric
      / (count(*) filter (where current_stage = 'CLOSED'))::numeric, 4)
  end                                                                            as consensus_rate
from public.issues;

-- =============================================================
-- 知识库三层相似度检索
-- =============================================================
create or replace function public.match_kb_entries(
  query_embedding vector(1536),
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

-- =============================================================
-- RLS：前端只读，写操作统一走 Edge Functions（service_role 绕过 RLS）
-- =============================================================
alter table public.profiles                 enable row level security;
alter table public.negotiation_profiles     enable row level security;
alter table public.issues                   enable row level security;
alter table public.issue_stage_transitions  enable row level security;
alter table public.issue_members            enable row level security;
alter table public.meeting_rooms            enable row level security;
alter table public.room_messages            enable row level security;
alter table public.issue_framings           enable row level security;
alter table public.divergence_maps          enable row level security;
alter table public.position_cards           enable row level security;
alter table public.pause_reports            enable row level security;
alter table public.proposal_bundles         enable row level security;
alter table public.bundle_evaluations       enable row level security;
alter table public.trade_records            enable row level security;
alter table public.consensus_cards          enable row level security;
alter table public.tasks                    enable row level security;
alter table public.kb_entries               enable row level security;
alter table public.kb_citations             enable row level security;
alter table public.audit_logs               enable row level security;

create or replace function public.is_issue_member(p_issue_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.issue_members
     where issue_id = p_issue_id and user_id = auth.uid()
  );
$$;

-- negotiation_profiles：本人 + 与本人同议题的主持人（议题发起人）/ 管理员
create or replace function public.can_view_negotiation_profile(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.uid() = p_user_id, false)
      or exists (
        select 1
          from public.issues i
          join public.issue_members m
            on m.issue_id = i.id and m.user_id = p_user_id
         where i.created_by = auth.uid()
      )
      or exists (
        select 1 from public.profiles p
         where p.id = auth.uid() and p.role = 'admin'
      );
$$;

-- profiles：基础字段对登录用户可读
create policy "profiles_read" on public.profiles
  for select to authenticated using (true);
create policy "profiles_self_update" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "negotiation_profiles_self" on public.negotiation_profiles
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "negotiation_profiles_host_read" on public.negotiation_profiles
  for select to authenticated using (public.can_view_negotiation_profile(user_id));

create policy "stage_transitions_read" on public.issue_stage_transitions
  for select to authenticated using (true);

create policy "issues_read" on public.issues
  for select to authenticated using (true);
create policy "issues_insert" on public.issues
  for insert to authenticated with check (created_by = auth.uid());

create policy "issue_members_read" on public.issue_members
  for select to authenticated using (true);
create policy "issue_members_join" on public.issue_members
  for insert to authenticated with check (user_id = auth.uid());

create policy "rooms_read" on public.meeting_rooms
  for select to authenticated using (public.is_issue_member(issue_id));

-- 议见厅消息：按议题成员隔离
create policy "messages_read" on public.room_messages
  for select to authenticated using (public.is_issue_member(issue_id));

create policy "issue_framings_read" on public.issue_framings
  for select to authenticated using (public.is_issue_member(issue_id));
create policy "divergence_maps_read" on public.divergence_maps
  for select to authenticated using (public.is_issue_member(issue_id));
create policy "position_cards_read" on public.position_cards
  for select to authenticated using (public.is_issue_member(issue_id));
create policy "pause_reports_read" on public.pause_reports
  for select to authenticated using (public.is_issue_member(issue_id));
create policy "bundles_read" on public.proposal_bundles
  for select to authenticated using (public.is_issue_member(issue_id));
-- 方案评价：只有同议题成员可见
create policy "evaluations_read" on public.bundle_evaluations
  for select to authenticated using (
    exists (select 1 from public.proposal_bundles b
             where b.id = bundle_id and public.is_issue_member(b.issue_id))
  );
create policy "trades_read" on public.trade_records
  for select to authenticated using (public.is_issue_member(issue_id));
-- 谈拢卡（含草稿）：只有同议题成员可见
create policy "cards_read" on public.consensus_cards
  for select to authenticated using (public.is_issue_member(issue_id));
create policy "tasks_read" on public.tasks
  for select to authenticated using (public.is_issue_member(issue_id));

create policy "kb_read_approved" on public.kb_entries
  for select to authenticated using (approved = true);
create policy "kb_citations_read" on public.kb_citations
  for select to authenticated using (true);
create policy "audit_read_admin" on public.audit_logs
  for select to authenticated using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'facilitator'))
  );

-- Realtime（议见厅消息流 / 阶段变更推送）
do $$
begin
  alter publication supabase_realtime add table
    public.room_messages, public.issues, public.position_cards;
exception when others then
  raise notice 'supabase_realtime publication 不可用，跳过（本地验收环境）';
end;
$$;
