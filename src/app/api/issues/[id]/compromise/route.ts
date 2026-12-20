import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { chatJsonDetailed } from "@/lib/llm";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { computeGaps, extractInterestValues, formatMetric, normalizeMetricDefinitions } from "@/lib/interest-metrics";
import { detectLoop } from "@/lib/pause-rules";
import { loadRoundSnapshots } from "@/lib/server/stage3-data";
import {
  buildCompromiseBody,
  buildCompromiseOptions,
  compromiseFingerprint,
  normalizeCompromiseSuggestion,
  selectPrimaryGap,
  type CompromiseCase,
  type CompromiseSuggestion,
} from "@/lib/compromise";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;
  if (!["POSITIONING", "HYBRIDIZING"].includes(context.issue.current_stage)) {
    return NextResponse.json({ created: false, reason: "当前阶段不需要折中逼近提示" });
  }

  const admin = createAdminClient();
  const [{ data: metricMessage }, { data: cardRows }, rounds, { data: issue }, { data: kbRows }] = await Promise.all([
    admin
      .from("room_messages")
      .select("payload")
      .eq("issue_id", id)
      .contains("payload", { kind: "interest_metrics" })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("position_cards")
      .select("acceptable_boundaries")
      .eq("issue_id", id)
      .eq("status", "published"),
    loadRoundSnapshots(admin, id),
    admin.from("issues").select("title, template_type").eq("id", id).maybeSingle(),
    admin
      .from("kb_entries")
      .select("id, title, content, source_ref")
      .eq("layer", "case")
      .eq("approved", true)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const metrics = normalizeMetricDefinitions(((metricMessage?.payload ?? {}) as Record<string, unknown>).metrics);
  const cards = (cardRows ?? [])
    .map((row) => extractInterestValues(row.acceptable_boundaries))
    .filter((values) => values.length > 0);
  const gap = selectPrimaryGap(computeGaps(metrics, cards));
  if (!gap) {
    return NextResponse.json({ created: false, reason: "至少需要两份带数字的立场卡，并存在非零差距" });
  }

  const loop = detectLoop(rounds, 3);
  if (!loop.looped) {
    return NextResponse.json({
      created: false,
      reason: loop.reason,
      gap,
      deadlock: { triggered: false, repeated_rounds: loop.repeated_rounds, required_rounds: 3 },
    });
  }

  const fingerprint = compromiseFingerprint(gap);
  const { data: existing } = await admin
    .from("room_messages")
    .select("id, payload")
    .eq("issue_id", id)
    .contains("payload", { kind: "compromise_suggestion", fingerprint })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) {
    return NextResponse.json({
      created: false,
      reused: true,
      message_id: existing.id,
      suggestion: normalizeCompromiseSuggestion(existing.payload),
    });
  }

  const topic = /电梯/.test(String(issue?.title ?? ""))
    ? "电梯"
    : /停车|车位/.test(String(issue?.title ?? ""))
      ? "车位"
      : /噪音/.test(String(issue?.title ?? ""))
        ? "噪音"
        : "";
  const cases: CompromiseCase[] = (kbRows ?? [])
    .filter((row) => {
      const sourceRef = typeof row.source_ref === "string" ? row.source_ref : "";
      if (!sourceRef) return false;
      if (!topic) return true;
      return `${row.title ?? ""} ${row.content ?? ""}`.includes(topic);
    })
    .slice(0, 2)
    .map((row) => ({ id: String(row.id), title: String(row.title ?? "社区案例"), source_ref: String(row.source_ref) }));

  const opening = `系统检测到双方在「${gap.label}」上目前相差 ${formatMetric(gap.gap, gap.unit)}，且讨论连续三轮没有新增有效信息。`;
  const question = "大家是否愿意尝试其中一种？也可以都不选，或提出新的条件；最终仍由各方自己确认。";
  const options = buildCompromiseOptions(gap);
  let hostNote = "小议把当前数字变成几级台阶，方便大家不用从原点继续争。这里不评谁对谁错，也不存在系统推荐选项。";
  let source: CompromiseSuggestion["source"] = "rule_fallback";
  let fallbackReason: string | null = "生成模型不可用，已使用固定规则组织提示";

  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "折中台阶说明",
    profile: { display_name: context.displayName, role: context.role },
  });
  const llm = await chatJsonDetailed(
    "你是社区议事主持人小议。你只能把程序已经算好的折中台阶解释为温和、直白的居民话术，不评价谁对谁错，不推荐选项，不替任何一方接受。输出 JSON：{\"host_note\":\"80字以内说明\"}。不要创造新的金额、比例、补贴政策和历史事实，host_note 中不要出现阿拉伯数字。",
    `${promptContext.promptBlock}\n真实差距：${gap.label}，最低 ${gap.min}${gap.unit}，最高 ${gap.max}${gap.unit}，差距 ${gap.gap}${gap.unit}。\n僵局依据：${loop.reason}。\n可选台阶：${options.map((option) => `${option.title}：${option.detail}`).join("\n")}\n请只写一段说明：这些是可以拒绝的讨论台阶，各方可自行选择或另提条件。`,
    undefined,
    context.communityId
  );
  const candidate = typeof llm.data?.host_note === "string" ? llm.data.host_note.trim().replace(/\s+/g, " ").slice(0, 160) : "";
  if (candidate && !/\d/.test(candidate)) {
    hostNote = candidate;
    source = "llm";
    fallbackReason = null;
  } else if (llm.error) {
    fallbackReason = llm.notice ?? llm.error;
  } else {
    fallbackReason = "模型话术未通过校验，已使用固定规则提示";
  }

  const suggestion: CompromiseSuggestion = {
    gap,
    opening,
    host_note: hostNote,
    question,
    options,
    cases,
    source,
    fallback_reason: fallbackReason,
    fingerprint,
    deadlock_reason: loop.reason,
  };

  // AI 组织话术可能耗时；写入前再查一次，避免两个请求为同一组数字重复发卡。
  const { data: raced } = await admin
    .from("room_messages")
    .select("id, payload")
    .eq("issue_id", id)
    .contains("payload", { kind: "compromise_suggestion", fingerprint })
    .limit(1)
    .maybeSingle();
  if (raced) {
    return NextResponse.json({
      created: false,
      reused: true,
      message_id: raced.id,
      suggestion: normalizeCompromiseSuggestion(raced.payload),
    });
  }

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: buildCompromiseBody(suggestion),
      payload: { kind: "compromise_suggestion", author_name: "小议", host_ai: true, ...suggestion },
    })
    .select()
    .single();
  if (error) {
    return NextResponse.json({ error: "COMPROMISE_SAVE_FAILED", message: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "compromise_suggested",
    target_type: "issue",
    target_id: id,
    metadata: {
      message_id: message.id,
      fingerprint,
      metric_id: gap.id,
      gap: gap.gap,
      unit: gap.unit,
      source,
      deadlock: loop.evidence,
    },
  });

  return NextResponse.json({ created: true, message, suggestion }, { status: 201 });
}
