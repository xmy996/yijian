-- =============================================================
-- 议见 0004_stage3.sql —— 第三阶段结构约束
-- 核心思路：制度底线用 schema 兜住，不靠提示词自觉。
-- =============================================================

-- ---------- 1. 分歧地图：节点结构校验 + 禁止排序/推荐字段 ----------
create or replace function public.is_valid_divergence_nodes(p_nodes jsonb)
returns boolean
language plpgsql
immutable
as $$
declare
  v_node jsonb;
  v_key  text;
begin
  if p_nodes is null or jsonb_typeof(p_nodes) <> 'array' then
    return false;
  end if;

  for v_node in select value from jsonb_array_elements(p_nodes) loop
    if jsonb_typeof(v_node) <> 'object' then
      return false;
    end if;
    if not (v_node ? 'description' and v_node ? 'involved_parties' and v_node ? 'divergence_type') then
      return false;
    end if;
    if coalesce(v_node ->> 'description', '') = '' then
      return false;
    end if;
    if coalesce(v_node ->> 'divergence_type', '') not in ('principle', 'distribution', 'missing_info') then
      return false;
    end if;
    -- 禁止“哪个分歧最关键”这类排序字段进入数据库
    for v_key in select jsonb_object_keys(v_node) loop
      if v_key in ('priority', 'rank', 'key', 'recommended', 'recommendation', 'importance', 'order', 'score') then
        return false;
      end if;
    end loop;
  end loop;

  return true;
end;
$$;

comment on function public.is_valid_divergence_nodes(jsonb) is
  '分歧节点只允许 description / involved_parties / divergence_type 及中性扩展字段；出现 priority/rank/recommended 等排序字段直接拒绝写入';

alter table public.divergence_maps
  add constraint divergence_maps_nodes_guard
  check (public.is_valid_divergence_nodes(nodes));

-- ---------- 2. 方案包：条件必须可溯源，禁止推荐/评分字段 ----------
create or replace function public.has_forbidden_bundle_keys(p_value jsonb)
returns boolean
language sql
immutable
as $$
  select coalesce(
    jsonb_path_exists(
      p_value,
      '$.** ? (exists(@.priority) || exists(@.rank) || exists(@.recommended)
                || exists(@.recommendation) || exists(@.score) || exists(@.best)
                || exists(@.importance))'
    ),
    false
  );
$$;

create or replace function public.is_valid_proposal_bundle(p_satisfies jsonb, p_unmet jsonb, p_basis jsonb)
returns boolean
language plpgsql
immutable
as $$
declare
  v_item jsonb;
begin
  if jsonb_typeof(p_satisfies) <> 'array'
     or jsonb_typeof(p_unmet) <> 'array'
     or jsonb_typeof(p_basis) <> 'array' then
    return false;
  end if;

  if public.has_forbidden_bundle_keys(p_satisfies)
     or public.has_forbidden_bundle_keys(p_unmet)
     or public.has_forbidden_bundle_keys(p_basis) then
    return false;
  end if;

  -- satisfies / unmet 每项必须能追溯到某张立场卡的具体条件原文
  for v_item in select value from jsonb_array_elements(p_satisfies) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'card_id', '') = ''
       or coalesce(v_item ->> 'condition', '') = '' then
      return false;
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_unmet) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'card_id', '') = ''
       or coalesce(v_item ->> 'condition', '') = '' then
      return false;
    end if;
  end loop;

  -- basis 必须指向知识库条目
  for v_item in select value from jsonb_array_elements(p_basis) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'entry_id', '') = '' then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

comment on function public.is_valid_proposal_bundle(jsonb, jsonb, jsonb) is
  '方案包的 satisfies/unmet 必须携带 card_id 与条件原文；basis 必须携带 entry_id；任何 recommended/score/best 字段直接拒绝';

alter table public.proposal_bundles
  add constraint proposal_bundles_guard
  check (public.is_valid_proposal_bundle(satisfies, unmet, basis));

-- ---------- 3. 暂停报告：少数意见强制非空 ----------
alter table public.pause_reports
  add column if not exists minority_opinions jsonb not null default '[]'::jsonb;

alter table public.pause_reports
  add constraint pause_reports_minority_required
  check (jsonb_typeof(minority_opinions) = 'array' and jsonb_array_length(minority_opinions) >= 1);

comment on column public.pause_reports.minority_opinions is
  '暂停报告必须记录未采纳的少数意见及理由；空数组不允许写入（CHECK 强制），与谈拢卡同一制度底线';

-- ---------- 4. 盲评：评价者身份默认不可见 ----------
alter table public.bundle_evaluations
  add column if not exists is_public boolean not null default false;

drop policy if exists "evaluations_read" on public.bundle_evaluations;

create policy "evaluations_read_own_or_public" on public.bundle_evaluations
  for select to authenticated
  using (user_id = auth.uid() or is_public = true);

comment on column public.bundle_evaluations.is_public is
  '默认 false：仅本人可见自己的评价；主持人只能通过 bundle_evaluation_stats 看聚合，看不到身份。用户主动公开后才可被其他成员看到';

-- 聚合结果：只返回计数，不返回任何用户标识
create or replace function public.bundle_evaluation_stats(p_bundle_id uuid)
returns table (acceptable int, discussable int, unacceptable int, total int)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
      from public.proposal_bundles b
     where b.id = p_bundle_id
       and public.is_issue_member(b.issue_id)
  ) then
    return;
  end if;

  return query
    select count(*) filter (where e.evaluation = 'acceptable')::int,
           count(*) filter (where e.evaluation = 'discussable')::int,
           count(*) filter (where e.evaluation = 'unacceptable')::int,
           count(*)::int
      from public.bundle_evaluations e
     where e.bundle_id = p_bundle_id;
end;
$$;

grant execute on function public.bundle_evaluation_stats(uuid) to authenticated;

-- ---------- 5. 引用精度：第三阶段起按消息粒度记录 ----------
alter table public.kb_citations
  drop constraint if exists kb_citations_cited_in_type_check;

alter table public.kb_citations
  add constraint kb_citations_cited_in_type_check
  check (cited_in_type in ('position', 'pause_report', 'consensus_card', 'chat', 'message'));
