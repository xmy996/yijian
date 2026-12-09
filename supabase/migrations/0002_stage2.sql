-- =============================================================
-- 议见 0002_stage2.sql —— 第二阶段：议见厅消息流 + 立场卡 + 知识库引用
-- 在 0001_init.sql 之后执行
-- =============================================================

-- ---------- 1. 知识库引用来源增加 chat（议见厅“查依据”） ----------
-- 由枚举改为 text + 约束，便于后续扩展且避免 ALTER TYPE 的事务限制
alter table public.kb_citations
  alter column cited_in_type type text using cited_in_type::text;

alter table public.kb_citations
  add constraint kb_citations_cited_in_type_check
  check (cited_in_type in ('position', 'pause_report', 'consensus_card', 'chat'));

create index if not exists idx_kb_citations_entry on public.kb_citations (entry_id);

-- ---------- 2. 议题主持人判定 ----------
create or replace function public.is_issue_host(p_issue_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
           select 1 from public.issues i
            where i.id = p_issue_id and i.created_by = auth.uid()
         )
      or exists (
           select 1 from public.profiles p
            where p.id = auth.uid() and p.role = 'admin'
         );
$$;

-- ---------- 3. 立场卡可见性：已发布对议题成员；草稿仅本人与主持人/管理员 ----------
drop policy if exists "position_cards_read" on public.position_cards;

create policy "position_cards_read_published" on public.position_cards
  for select to authenticated
  using (status = 'published' and public.is_issue_member(issue_id));

create policy "position_cards_read_own" on public.position_cards
  for select to authenticated
  using (user_id = auth.uid());

create policy "position_cards_read_host" on public.position_cards
  for select to authenticated
  using (public.is_issue_host(issue_id));

-- ---------- 4. 立场卡发布守卫：仅 POSITIONING 阶段允许 draft -> published ----------
create or replace function public.guard_position_card_update()
returns trigger
language plpgsql
as $$
declare
  v_stage public.issue_stage;
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    select current_stage into v_stage from public.issues where id = new.issue_id;
    if v_stage is distinct from 'POSITIONING' then
      raise exception 'POSITION_CARD_PUBLISH_NOT_ALLOWED_IN_STAGE: %', v_stage using errcode = 'P0001';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'POSITION_CARD_OWNER_MISMATCH' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_position_cards_publish_guard
  before update on public.position_cards
  for each row execute function public.guard_position_card_update();

-- ---------- 5. 审计：立场卡草稿 / 发布动作可追溯（写入端为 service_role） ----------
create index if not exists idx_audit_logs_action on public.audit_logs (action);
