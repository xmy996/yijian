import type { createAdminClient } from "@/lib/supabase/admin";
import { chatConfigured, chatJsonDetailed } from "@/lib/llm";
import {
  buildFidelityNudge,
  FALLBACK_ISSUE_TITLE,
  issueMessageSummary,
  normalizeIssueTitle,
} from "@/lib/fidelity-ledger";
import { resolveCommunityName } from "@/lib/server/community-store";
import { failureNotice, providerFromOutcome, type AgentReplyProvider, type AgentReplySource } from "@/lib/agent-source";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 催办话术的议题标题兜底：
 * 传入标题为空 / “未命名议题” / 找不到议题时，依次取 issues.title、
 * 议题最近一条消息摘要（≤20 字），最后兜底“本议题”。
 */
export async function resolveFidelityIssueTitle(
  admin: Admin,
  input: { issueId?: string | null; issueTitle?: string | null }
): Promise<string> {
  const direct = normalizeIssueTitle(input.issueTitle);
  if (direct) return direct;
  if (!input.issueId) return FALLBACK_ISSUE_TITLE;
  try {
    const { data: issue } = await admin
      .from("issues")
      .select("title")
      .eq("id", input.issueId)
      .maybeSingle();
    const dbTitle = normalizeIssueTitle((issue?.title as string | null | undefined) ?? null);
    if (dbTitle) return dbTitle;
    const { data: messages } = await admin
      .from("room_messages")
      .select("body")
      .eq("issue_id", input.issueId)
      .order("created_at", { ascending: false })
      .limit(8);
    for (const row of (messages ?? []) as Array<{ body?: string | null }>) {
      const summary = issueMessageSummary(row.body, 20);
      if (summary) return summary;
    }
  } catch {
    // 查询失败时走兜底标题，不影响催办主流程
  }
  return FALLBACK_ISSUE_TITLE;
}

export interface GeneratedNudge {
  text: string;
  source: AgentReplySource;
  provider: AgentReplyProvider;
  notice: string | null;
}

/**
 * 履约催办话术：LLM 优先，规则兜底。
 * - 先按当前社区解析 BYOK / 平台默认模型；
 * - 模型成功：返回真实生成话术并标注来源（本社区模型 / 平台默认模型）；
 * - 模型失败/未配置：明确返回兜底提示，由上层在 UI 上标注“规则版兜底”。
 */
export async function generateFidelityNudge(
  admin: Admin,
  input: {
    communityId: string;
    issueId?: string | null;
    issueTitle: string;
    description: string;
    daysOverdue: number;
    assigneeLabel: string | null;
  }
): Promise<GeneratedNudge> {
  const [communityName, issueTitle] = await Promise.all([
    resolveCommunityName(admin, input.communityId),
    resolveFidelityIssueTitle(admin, { issueId: input.issueId, issueTitle: input.issueTitle }),
  ]);
  const fallback = buildFidelityNudge({
    issueTitle,
    description: input.description,
    daysOverdue: input.daysOverdue,
    assigneeLabel: input.assigneeLabel,
  });
  const system = [
    "你是社区议事平台的“履约催办话术助手”。",
    "任务：为一条已逾期的承诺项起草一条可由主持人确认后发出的温和催办消息。",
    "铁律：",
    "1. 先共情、再陈述事实与期限，不羞辱、不威胁、不做惩罚性评价。",
    "2. 不编造政策、金额或惩罚后果；允许对方说明困难并重新约定时间。",
    "3. 只输出 JSON：{\"nudge\":\"一段 60—140 字的中文催办话术\"}。",
  ].join("\n");
  const userPrompt = [
    `当前社区：${communityName}`,
    `涉及议题：${issueTitle}`,
    `承诺事项：${input.description || "承诺项"}`,
    `已逾期天数：${input.daysOverdue} 天`,
    `承担方：${input.assigneeLabel || "相关方"}`,
    "请生成这条催办话术。",
  ].join("\n");

  const outcome = await chatJsonDetailed(system, userPrompt, AbortSignal.timeout(12000), input.communityId);
  const raw = typeof outcome.data?.nudge === "string" ? outcome.data.nudge.trim() : "";
  if (raw.length >= 12) {
    return {
      text: raw.slice(0, 320),
      source: "ai",
      provider: providerFromOutcome(outcome.source),
      notice: null,
    };
  }
  return {
    text: fallback,
    source: "rule_fallback",
    provider: "rule",
    notice: outcome.notice ?? failureNotice(outcome, { platformConfigured: chatConfigured() }),
  };
}
