import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { providerFromOutcome } from "@/lib/agent-source";
import { chatConfigured, chatJsonDetailed, isAiUnavailable, AI_UNAVAILABLE_MESSAGE } from "@/lib/llm";
import { failureNotice } from "@/lib/agent-source";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { heatFromBodies, HEAT_META } from "@/lib/sentiment";

/** 划重点：只看最近这么多条，避免 prompt 过长，也贴合“刚发生了什么” */
const RECENT_LIMIT = 40;
const SUMMARY_SYSTEM = `你是社区议事平台「议见」的 AI 主持“小议”。你的任务是把最近的讨论浓缩成不超过 3 句中文，帮助刚进议见厅的居民快速跟上，不用从头爬楼。

严格规则：
1. 只能依据下方给定的真实消息记录，不得补充、猜测或编造任何人名、金额、立场、让步、决定。
2. 不评价谁对谁错，不宣布共识是否达成，不替任何一方表态。
3. 优先说清：最近在争什么、卡在哪个点、有没有新的事实/材料发布。
4. 语气中立、口语化，像邻居之间转述。
5. 只输出一个 JSON 对象：{"summary": "不超过3句话的中文总结"}。`;

interface MsgRow {
  id: string;
  body: string | null;
  created_at: string;
  sender_id: string | null;
  message_type: string;
  payload: Record<string, unknown> | null;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;

  const admin = createAdminClient();
  const [{ data: issueRow }, { data: rows }] = await Promise.all([
    admin.from("issues").select("title").eq("id", id).maybeSingle(),
    admin
      .from("room_messages")
      .select("id, body, created_at, sender_id, message_type, payload")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(RECENT_LIMIT),
  ]);

  const recent = ((rows ?? []) as MsgRow[]).slice().reverse();
  const bodies = recent.map((m) => m.body);
  const heat = heatFromBodies(bodies);

  // 取发送人昵称，让总结里出现的“谁”可追溯到真实成员
  const senderIds = [...new Set(recent.map((m) => m.sender_id).filter((v): v is string => Boolean(v)))];
  const nameMap = new Map<string, string>();
  if (senderIds.length > 0) {
    const { data: profiles } = await admin.from("profiles").select("id, display_name").in("id", senderIds);
    for (const p of profiles ?? []) nameMap.set(p.id as string, (p.display_name as string) ?? "邻居");
  }

  const lines = recent.map((m) => {
    const payload = m.payload ?? {};
    const author =
      m.message_type === "system"
        ? typeof payload.author_name === "string"
          ? payload.author_name
          : "系统"
        : (m.sender_id && nameMap.get(m.sender_id)) || "邻居";
    const body = (m.body ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    const kind = typeof payload.kind === "string" ? `（${payload.kind}）` : "";
    return `${author}${kind}: ${body}`;
  });

  const title = (issueRow?.title as string | undefined) ?? "本议题";
  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "议题讨论总结",
    profile: { display_name: context.displayName, role: context.role },
  });
  const user = `${promptContext.promptBlock}\n议题：${title}\n火药味：${HEAT_META[heat.heat].label}（健康度 ${heat.score}）\n最近讨论：\n${lines.join("\n")}`;

  const result = await chatJsonDetailed(SUMMARY_SYSTEM, user, undefined, context.communityId);
  if (result.configured && result.data) {
    const summary = typeof result.data.summary === "string" ? result.data.summary.trim() : "";
    if (summary) {
      return NextResponse.json({ summary, source: "llm" as const, provider: providerFromOutcome(result.source) });
    }
  }

  // 兜底：LLM 未配置或失败时，只用真实统计生成一段不越界的提示，绝不编造细节
  const fallback = buildFallback(title, recent.length, heat.heat, heat.score, recent);
  const unavailable = isAiUnavailable(result);
  return NextResponse.json({
    summary: fallback,
    source: "fallback" as const,
    error: result.error ?? null,
    notice: result.notice ?? null,
    ai_unavailable: unavailable,
    ai_message: unavailable
      ? (result.notice ?? failureNotice(result, { platformConfigured: chatConfigured() }) ?? AI_UNAVAILABLE_MESSAGE)
      : null,
  });
}

function buildFallback(
  title: string,
  count: number,
  heatLabelKey: string,
  score: number,
  recent: MsgRow[]
): string {
  const heatText = heatLabelKey === "hot" ? "火药味偏重" : heatLabelKey === "warm" ? "略有火药味" : "氛围平稳";
  const artifacts: string[] = [];
  for (const m of recent) {
    const kind = (m.payload as Record<string, unknown> | null)?.kind;
    if (kind === "pause_report" && !artifacts.includes("生成了阶段性分歧报告")) artifacts.push("生成了阶段性分歧报告");
    if (m.message_type === "proposal_bundle" && !artifacts.includes("出现了新的方案包")) artifacts.push("出现了新的方案包");
    if (kind === "consensus_card" && !artifacts.includes("谈拢卡进入确认")) artifacts.push("谈拢卡进入确认");
    if (kind === "divergence_map" && !artifacts.includes("更新了分歧地图")) artifacts.push("更新了分歧地图");
  }
  const artifactText = artifacts.length > 0 ? `期间${artifacts.join("、")}。` : "";
  return `最近「${title}」有 ${count} 条新讨论，${heatText}（健康度 ${score}）。${artifactText}建议先看最新几条系统消息与立场卡，再决定从哪里接话。`;
}
