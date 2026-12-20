import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { chatJsonDetailed } from "@/lib/llm";
import { guardAiRequest } from "@/lib/server/ai-quota";
import {
  computeGaps,
  extractInterestValues,
  metricsForTemplate,
  normalizeMetricDefinitions,
  type InterestMetric,
} from "@/lib/interest-metrics";

async function latestMetrics(admin: ReturnType<typeof createAdminClient>, issueId: string) {
  const { data } = await admin
    .from("room_messages")
    .select("id, payload, created_at")
    .eq("issue_id", issueId)
    .contains("payload", { kind: "interest_metrics" })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const payload = (data?.payload ?? {}) as Record<string, unknown>;
  return {
    messageId: (data?.id as string | undefined) ?? null,
    metrics: normalizeMetricDefinitions(payload.metrics),
    source: typeof payload.source === "string" ? payload.source : null,
  };
}

async function publishedValues(admin: ReturnType<typeof createAdminClient>, issueId: string) {
  const { data } = await admin
    .from("position_cards")
    .select("acceptable_boundaries")
    .eq("issue_id", issueId)
    .eq("status", "published");
  return (data ?? []).map((row) => extractInterestValues(row.acceptable_boundaries)).filter((values) => values.length > 0);
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  const [{ metrics, messageId, source }, cards] = await Promise.all([
    latestMetrics(admin, id),
    publishedValues(admin, id),
  ]);
  return NextResponse.json({ metrics, message_id: messageId, source, gaps: computeGaps(metrics, cards), card_count: cards.length });
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;

  const admin = createAdminClient();
  const existing = await latestMetrics(admin, id);
  if (existing.metrics.length > 0) {
    return NextResponse.json({ metrics: existing.metrics, source: existing.source, message_id: existing.messageId, reused: true });
  }

  // 并发兜底：同一议题同时触发时，以先写入的指标为准，避免重复刷屏
  const { data: raced } = await admin
    .from("room_messages")
    .select("id, payload")
    .eq("issue_id", id)
    .contains("payload", { kind: "interest_metrics" })
    .limit(1)
    .maybeSingle();
  if (raced) {
    const racedMetrics = normalizeMetricDefinitions(((raced.payload ?? {}) as Record<string, unknown>).metrics);
    if (racedMetrics.length > 0) {
      return NextResponse.json({ metrics: racedMetrics, source: "concurrent", message_id: raced.id, reused: true });
    }
  }

  const { data: issueMeta } = await admin
    .from("issues")
    .select("title, template_type")
    .eq("id", id)
    .maybeSingle();

  const title = (issueMeta?.title as string | null) ?? "社区议题";
  const templateType = (issueMeta?.template_type as string | null) ?? null;
  const fallback = metricsForTemplate(templateType, title);
  let metrics: InterestMetric[] = fallback;
  let source = "rule_fallback";
  let fallbackReason: string | null = "生成模型未配置，已使用本议题类型的标准指标";

  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "利益指标整理",
    profile: { display_name: context.displayName, role: context.role },
  });
  const result = await chatJsonDetailed(
    "你是社区议事的信息整理助手。只把议题中需要博弈的利益点整理成 4 个可量化指标，不评价谁对谁错、不给方案。输出 JSON：{\"metrics\":[{\"id\":\"英文蛇形\",\"label\":\"中文指标名\",\"unit\":\"元|%|天|小时|分贝|个|年\",\"min\":数字,\"max\":数字,\"step\":数字,\"default_value\":数字,\"description\":\"一句话说明\"}]}。指标必须具体到金额、比例、天数或年限。",
    `${promptContext.promptBlock}\n议题：${title}\n模板：${templateType ?? "通用"}\n请给出 4 个最能体现双方利益差距的量化指标，单位只能从给定集合中选择。`,
    undefined,
    context.communityId
  );
  if (result.data) {
    const parsed = normalizeMetricDefinitions(result.data.metrics);
    if (parsed.length >= 3) {
      metrics = parsed;
      source = "llm";
      fallbackReason = null;
    } else {
      fallbackReason = "模型返回的指标不完整，已使用标准指标";
    }
  } else if (result.error) {
    fallbackReason = result.notice ?? result.error;
  }

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: `小议把大家可能争执的利益点，整理成了 ${metrics.length} 个可以量化的指标。提交立场卡时，请把滑块拉到你真实的底线。`,
      payload: { kind: "interest_metrics", author_name: "小议", host_ai: true, source, fallback_reason: fallbackReason, metrics },
    })
    .select("id")
    .single();
  if (error) {
    return NextResponse.json({ error: "METRICS_SAVE_FAILED", message: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "interest_metrics_generated",
    target_type: "issue",
    target_id: id,
    metadata: { source, metric_count: metrics.length, fallback_reason: fallbackReason },
  });

  return NextResponse.json({ metrics, source, fallback_reason: fallbackReason, message_id: message.id });
}
