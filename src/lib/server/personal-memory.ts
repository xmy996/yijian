import type { createAdminClient } from "@/lib/supabase/admin";
import { getUserBuilding } from "@/lib/server/grid-store";
import { getUserOwnership } from "@/lib/server/ownership-store";
import { ownershipLabel } from "@/lib/ownership";
import { EXPRESSION_STYLE_OPTIONS } from "@/lib/app-options";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

export type MemoryItemKind =
  | "building"
  | "ownership"
  | "concern"
  | "value"
  | "expression"
  | "concession"
  | "adopted_stance"
  | "credit";

export interface MemoryItem {
  id: string;
  kind: MemoryItemKind;
  label: string;
  value: string;
  /** 真实来源说明；没有真实来源的记录不会出现在这里 */
  source: string;
  source_ref: string | null;
  removable: boolean;
}

export interface PersonalMemory {
  community_id: string | null;
  generated_at: string;
  items: MemoryItem[];
  summary: {
    building: string;
    ownership: string;
    concerns: string[];
    value_tags: string[];
    expression_style: string;
    concessions: number;
    adopted_stances: number;
    fidelity_credit: {
      total: number;
      done: number;
      in_progress: number;
      overdue: number;
      rate: number;
    };
  };
  note: string;
}

const MEMORY_DELETED_ACTION = "companion_memory_deleted";

function expressionLabel(value: string): string {
  return EXPRESSION_STYLE_OPTIONS.find((item) => item.value === value)?.label ?? value;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

async function loadDeletedMarkers(admin: Admin, userId: string): Promise<Set<string>> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("actor_id", userId)
    .eq("action", MEMORY_DELETED_ACTION)
    .order("created_at", { ascending: false })
    .limit(200);
  const deleted = new Set<string>();
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const itemId = typeof meta.item_id === "string" ? meta.item_id : "";
    if (itemId) deleted.add(itemId);
    const kind = typeof meta.kind === "string" ? meta.kind : "";
    if (kind === "all") deleted.add("all");
  }
  return deleted;
}

/**
 * 跨议题个人记忆：只从真实表读取（楼栋 / 产权 / 议见分身 / 交换记录 / 已确认谈拢卡）。
 * 没有记录就不生成条目，绝不编造未发生的让步或被采纳立场。
 */
export async function loadPersonalMemory(
  admin: Admin,
  userId: string,
  communityId: string | null
): Promise<PersonalMemory> {
  const [building, ownership, profileRes, negotiationRes, deletedMarkers] = await Promise.all([
    getUserBuilding(admin, userId),
    getUserOwnership(admin, userId),
    admin.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
    admin
      .from("negotiation_profiles")
      .select("value_tags, concern_domains, expression_style")
      .eq("user_id", userId)
      .maybeSingle(),
    loadDeletedMarkers(admin, userId),
  ]);

  const displayName = (profileRes.data?.display_name as string | null) ?? "";
  const valueTags = asStringArray(negotiationRes.data?.value_tags);
  const concerns = asStringArray(negotiationRes.data?.concern_domains);
  const expression = typeof negotiationRes.data?.expression_style === "string" ? negotiationRes.data.expression_style : "";

  const items: MemoryItem[] = [];
  if (building && !deletedMarkers.has("all") && !deletedMarkers.has("building")) {
    items.push({
      id: "building",
      kind: "building",
      label: "楼栋",
      value: building,
      source: "个人档案 · 你填写的楼栋",
      source_ref: "/api/me",
      removable: true,
    });
  }
  if (ownership && !deletedMarkers.has("all") && !deletedMarkers.has("ownership")) {
    items.push({
      id: "ownership",
      kind: "ownership",
      label: "产权",
      value: ownershipLabel(ownership),
      source: "个人档案 · 你设置的产权状态",
      source_ref: "/api/me",
      removable: true,
    });
  }
  for (const domain of concerns) {
    const id = `concern:${domain}`;
    if (deletedMarkers.has("all") || deletedMarkers.has(id)) continue;
    items.push({
      id,
      kind: "concern",
      label: "关注领域",
      value: domain,
      source: "议见分身设置",
      source_ref: "/api/me",
      removable: true,
    });
  }
  for (const tag of valueTags) {
    const id = `value:${tag}`;
    if (deletedMarkers.has("all") || deletedMarkers.has(id)) continue;
    items.push({
      id,
      kind: "value",
      label: "价值偏好",
      value: tag,
      source: "议见分身设置",
      source_ref: "/api/me",
      removable: true,
    });
  }
  if (expression && !deletedMarkers.has("all") && !deletedMarkers.has("expression")) {
    items.push({
      id: "expression",
      kind: "expression",
      label: "表达风格",
      value: expressionLabel(expression),
      source: "议见分身设置",
      source_ref: "/api/me",
      removable: true,
    });
  }

  // 历史让步 / 被采纳立场 / 履约信用：只在当前社区内、只认真实记录
  let concessionsCount = 0;
  let adoptedCount = 0;
  let fidelityCredit = { total: 0, done: 0, in_progress: 0, overdue: 0, rate: 0 };
  if (communityId) {
    const scopedIssues = await loadIssuesForUser(admin, userId, communityId);
    const issueIds = scopedIssues.map((issue) => issue.id);
    const titleById = new Map(scopedIssues.map((issue) => [issue.id, issue.title]));
    if (issueIds.length > 0) {
      const [{ data: tradeRows }, { data: consensusRows }, { data: positionRows }] = await Promise.all([
        admin
          .from("trade_records")
          .select("id, issue_id, concession, exchange, status, created_at")
          .eq("from_user", userId)
          .in("issue_id", issueIds)
          .order("created_at", { ascending: false })
          .limit(12),
        admin
          .from("consensus_cards")
          .select("issue_id, status, confirmed_at, content")
          .in("issue_id", issueIds)
          .eq("status", "confirmed")
          .order("confirmed_at", { ascending: false })
          .limit(12),
        admin
          .from("position_cards")
          .select("issue_id, position, status, created_at")
          .eq("user_id", userId)
          .eq("status", "published")
          .in("issue_id", issueIds)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      for (const row of tradeRows ?? []) {
        const id = `concession:${row.id as string}`;
        if (deletedMarkers.has("all") || deletedMarkers.has(id)) continue;
        const concession = String(row.concession ?? "").trim();
        if (!concession) continue;
        const exchange = String(row.exchange ?? "").trim();
        const issueTitle = titleById.get(row.issue_id as string) ?? "未命名议题";
        concessionsCount += 1;
        items.push({
          id,
          kind: "concession",
          label: "历史让步",
          value: exchange ? `${concession}（换取：${exchange}）` : concession,
          source: `议题《${issueTitle}》的真实条件交换记录`,
          source_ref: `/messages?c=${row.issue_id as string}`,
          removable: true,
        });
      }

      const positionByIssue = new Map<string, string>();
      for (const row of positionRows ?? []) {
        if (!positionByIssue.has(row.issue_id as string) && String(row.position ?? "").trim()) {
          positionByIssue.set(row.issue_id as string, String(row.position).trim());
        }
      }
      for (const row of consensusRows ?? []) {
        const id = `adopted:${row.issue_id as string}`;
        if (deletedMarkers.has("all") || deletedMarkers.has(id)) continue;
        const content = (row.content ?? {}) as Record<string, unknown>;
        const parties = asStringArray(content.agreeing_parties);
        if (!displayName || !parties.includes(displayName)) continue;
        const issueTitle = titleById.get(row.issue_id as string) ?? "未命名议题";
        adoptedCount += 1;
        items.push({
          id,
          kind: "adopted_stance",
          label: "被采纳立场",
          value: positionByIssue.get(row.issue_id as string) ?? "你的立场写入了已确认的谈拢卡同意方",
          source: `议题《${issueTitle}》的已确认谈拢卡`,
          source_ref: `/messages?c=${row.issue_id as string}`,
          removable: true,
        });
      }
    }

    // 履约信用：只统计当前社区内真实分配给你的任务（不编造没有发生的履约）
    if (issueIds.length > 0) {
      const { data: taskRows } = await admin
        .from("tasks")
        .select("id, status, due_date")
        .eq("assignee", userId)
        .in("issue_id", issueIds)
        .limit(200);
      const today = new Date().toISOString().slice(0, 10);
      let done = 0;
      let inProgress = 0;
      let overdue = 0;
      for (const row of taskRows ?? []) {
        const status = String(row.status ?? "");
        const due = typeof row.due_date === "string" ? row.due_date.slice(0, 10) : "";
        if (status === "done" || status === "completed" || status === "verified") {
          done += 1;
        } else if (due && due < today) {
          overdue += 1;
        } else {
          inProgress += 1;
        }
      }
      const total = done + inProgress + overdue;
      const rate = total > 0 ? Math.round((done / total) * 100) : 0;
      fidelityCredit = { total, done, in_progress: inProgress, overdue, rate };
      if (total > 0 && !deletedMarkers.has("all") && !deletedMarkers.has("credit")) {
        items.push({
          id: "credit",
          kind: "credit",
          label: "履约信用",
          value: `已完成 ${done} 项、进行中 ${inProgress} 项、逾期 ${overdue} 项（兑现率 ${rate}%）`,
          source: "履约台账 · 当前社区真实任务记录",
          source_ref: "/me",
          removable: true,
        });
      }
    }
  }

  const visible = (id: string) => !deletedMarkers.has("all") && !deletedMarkers.has(id);
  const visibleConcerns = concerns.filter((domain) => visible(`concern:${domain}`));
  const visibleValueTags = valueTags.filter((tag) => visible(`value:${tag}`));

  return {
    community_id: communityId,
    generated_at: new Date().toISOString(),
    items,
    summary: {
      building: visible("building") ? building || "" : "",
      ownership: visible("ownership") && ownership ? ownershipLabel(ownership) : "",
      concerns: visibleConcerns,
      value_tags: visibleValueTags,
      expression_style: visible("expression") && expression ? expressionLabel(expression) : "",
      concessions: concessionsCount,
      adopted_stances: adoptedCount,
      fidelity_credit: deletedMarkers.has("all") || deletedMarkers.has("credit")
        ? { total: 0, done: 0, in_progress: 0, overdue: 0, rate: 0 }
        : fidelityCredit,
    },
    note: "这里只显示你真实填写或真实发生过的记录；没有记录时不会补造。",
  };
}

async function loadIssuesForUser(
  admin: Admin,
  userId: string,
  communityId: string
): Promise<Array<{ id: string; title: string }>> {
  const { data: memberRows } = await admin.from("issue_members").select("issue_id").eq("user_id", userId).limit(300);
  const memberIds = new Set((memberRows ?? []).map((row) => row.issue_id as string));
  const { data: createdRows } = await admin.from("issues").select("id, title").eq("created_by", userId).limit(300);
  const createdIds = new Set((createdRows ?? []).map((row) => row.id as string));
  const allIds = [...new Set([...memberIds, ...createdIds])];
  if (allIds.length === 0) return [];
  const { data: issueRows } = await admin.from("issues").select("id, title").in("id", allIds).limit(300);
  const map = await getIssueCommunityMap(admin, allIds);
  return (issueRows ?? [])
    .filter((row) => resolveIssueCommunity(row.id as string, map) === communityId)
    .map((row) => ({ id: row.id as string, title: (row.title as string | null) ?? "未命名议题" }));
}

/** 删除一条个人记忆：资料类直接清字段/写空值；历史类写入删除标记，不再被议小伴读取。 */
export async function deletePersonalMemoryItem(
  admin: Admin,
  userId: string,
  input: { communityId: string | null; kind: string; itemId?: string | null }
): Promise<{ deleted: boolean; kind: string; item_id: string | null }> {
  const kind = input.kind.trim();
  const itemId = input.itemId?.trim() || kind;
  const { data: existing } = await admin
    .from("negotiation_profiles")
    .select("value_tags, concern_domains, expression_style")
    .eq("user_id", userId)
    .maybeSingle();

  if (kind === "building") {
    await admin.from("audit_logs").insert({
      actor_id: userId,
      action: "user_building",
      target_type: "profile",
      target_id: null,
      metadata: { building: "", reason: "companion_memory_deleted" },
    });
  } else if (kind === "ownership") {
    await admin.from("audit_logs").insert({
      actor_id: userId,
      action: "user_ownership",
      target_type: "profile",
      target_id: null,
      metadata: { ownership: null, reason: "companion_memory_deleted" },
    });
  } else if (kind === "concern" && itemId.startsWith("concern:")) {
    const domain = itemId.slice("concern:".length);
    const next = asStringArray(existing?.concern_domains).filter((item) => item !== domain);
    await admin
      .from("negotiation_profiles")
      .upsert({ user_id: userId, concern_domains: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  } else if (kind === "value" && itemId.startsWith("value:")) {
    const tag = itemId.slice("value:".length);
    const next = asStringArray(existing?.value_tags).filter((item) => item !== tag);
    await admin
      .from("negotiation_profiles")
      .upsert({ user_id: userId, value_tags: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  } else if (kind === "expression") {
    await admin
      .from("negotiation_profiles")
      .upsert({ user_id: userId, expression_style: "", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  }

  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: MEMORY_DELETED_ACTION,
    target_type: "companion_memory",
    target_id: null,
    metadata: { kind, item_id: itemId, community_id: input.communityId },
  });
  return { deleted: true, kind, item_id: itemId };
}

/** 供 prompt 注入的一行真实记忆摘要；没有任何记录时返回 null。 */
export async function loadMemoryPromptLine(
  admin: Admin,
  userId: string,
  communityId: string | null
): Promise<string | null> {
  const memory = await loadPersonalMemory(admin, userId, communityId);
  const parts: string[] = [];
  if (memory.summary.building) parts.push(`楼栋 ${memory.summary.building}`);
  if (memory.summary.ownership) parts.push(`产权 ${memory.summary.ownership}`);
  if (memory.summary.concerns.length > 0) parts.push(`关注 ${memory.summary.concerns.slice(0, 4).join("、")}`);
  if (memory.summary.value_tags.length > 0) parts.push(`价值偏好 ${memory.summary.value_tags.slice(0, 4).join("、")}`);
  if (memory.summary.expression_style) parts.push(`表达风格 ${memory.summary.expression_style}`);
  const concessions = memory.items.filter((item) => item.kind === "concession").slice(0, 2);
  if (concessions.length > 0) {
    parts.push(`历史让步：${concessions.map((item) => item.value).join("；")}`);
  }
  const adopted = memory.items.filter((item) => item.kind === "adopted_stance").slice(0, 2);
  if (adopted.length > 0) {
    parts.push(`被采纳立场：${adopted.map((item) => item.value).join("；")}`);
  }
  const credit = memory.items.find((item) => item.kind === "credit");
  if (credit) parts.push(`履约信用：${credit.value}`);
  if (parts.length === 0) return null;
  return `议小伴记住的真实个人记忆（仅来自档案与真实记录，禁止编造）：${parts.join("；")}`;
}
