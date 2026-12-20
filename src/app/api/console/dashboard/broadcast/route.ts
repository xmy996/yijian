import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunityAccess, getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { getMaskedModelConfig } from "@/lib/server/model-config";
import { communityName } from "@/lib/community";
import { chatJsonDetailed } from "@/lib/llm";
import { buildBroadcastFallback, normalizeBroadcast } from "@/lib/dashboard-visual";

const CACHE_TTL = 10 * 60 * 1000;
const cache = new Map<
  string,
  { at: number; fingerprint: string; text: string; ai: boolean; source: string; provider: string }
>();

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅主持人/管理员可查看大屏播报" }, { status: 403 });
  }
  if (!access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区" },
      { status: 403 }
    );
  }
  const communityId = access.communityId;
  const membership = await getCommunityMembership(admin, user.id, communityId);
  if (membership !== "joined") {
    return NextResponse.json(
      { error: "NOT_JOINED", message: "加入申请通过后才能查看本小区大屏播报" },
      { status: 403 }
    );
  }

  // 缓存与当前 BYOK 配置指纹绑定：切换/清空 BYOK 后立即失效，确保失败能如实提示
  const masked = await getMaskedModelConfig(communityId);
  const fingerprint = `${masked.updated_at ?? "none"}|${masked.llm_base_url ?? ""}|${masked.llm_model ?? ""}|${
    masked.has_llm_key ? "1" : "0"
  }`;
  const cached = cache.get(communityId);
  if (cached && cached.fingerprint === fingerprint && Date.now() - cached.at < CACHE_TTL) {
    return NextResponse.json({
      broadcast: cached.text,
      ai: cached.ai,
      source: cached.source,
      provider: cached.provider,
      cached: true,
    });
  }

  const { data: issueRows } = await admin
    .from("issues")
    .select("id, current_stage, closure_type, closed_at, created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  const map = await getIssueCommunityMap(admin, (issueRows ?? []).map((row) => row.id as string));
  const issues = (issueRows ?? []).filter((row) => resolveIssueCommunity(row.id as string, map) === communityId);
  const issueIds = issues.map((row) => row.id as string);

  const { data: messageRows } = issueIds.length
    ? await admin
        .from("room_messages")
        .select("issue_id, created_at")
        .in("issue_id", issueIds)
        .gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString())
        .limit(800)
    : { data: [] as Array<{ issue_id: string; created_at: string }> };

  const { data: warmRows } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "micro_wish_helped")
    .gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString())
    .limit(100);

  const todayStart = new Date().setHours(0, 0, 0, 0);
  const activeStages = ["DRAFT", "FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "PAUSED", "PAUSED_REPORT"];
  const active = issues.filter((row) => activeStages.includes(row.current_stage as string));
  const todayConsensus = issues.filter(
    (row) =>
      row.closure_type === "closed_with_consensus" &&
      row.closed_at &&
      new Date(row.closed_at as string).getTime() >= todayStart
  ).length;
  const todayMessages = (messageRows ?? []).length;
  const todayMeetings = new Set((messageRows ?? []).map((row) => row.issue_id as string)).size;
  const warmMoments = (warmRows ?? []).filter((row) => record(row.metadata).community_id === communityId).length;

  const fallback = buildBroadcastFallback({
    communityName: communityName(communityId),
    activeIssues: active.length,
    todayMeetings,
    todayMessages,
    todayConsensus,
    warmMoments,
    silentIssues: 0,
  });

  const result = await chatJsonDetailed(
    [
      "你是社区治理大屏的 AI 播报员，语气沉稳、克制、有人情味。",
      "只能使用用户给出的真实数字，不得编造领导到场、奖项、金额或成果。",
      "输出一段 50—110 字的中文播报，像新闻主播口播，不要 Markdown，不要分点。",
      'JSON 格式：{"broadcast": "……"}',
    ].join("\n"),
    [
      `社区：${communityName(communityId)}`,
      `进行中议题：${active.length} 个`,
      `今日有发言的议题：${todayMeetings} 场`,
      `今日发言：${todayMessages} 条`,
      `今日达成共识：${todayConsensus} 件（数字是多少就写多少，0 必须写“0 件”，不要写“零件”）`,
      `今日邻里搭把手：${warmMoments} 次`,
      "请生成今日社区播报。",
    ].join("\n"),
    AbortSignal.timeout(8000),
    communityId
  );

  const raw = result.data ? normalizeBroadcast(result.data, fallback) : fallback;
  // 拦住模型把“0 件”写成“零件”这类数字口误
  const text = raw.replace(/零件/g, "0 件").replace(/零次/g, "0 次");
  const ai = Boolean(result.data);
  // 第七十阶段：明确标注本次播报来源（AI 生成 / 社区 BYOK / 平台默认 / 规则兜底）
  const source = ai ? "ai" : "rule_fallback";
  const provider = ai ? (result.source === "community" ? "community" : result.source === "platform" ? "platform" : "rule") : "rule";
  // 仅缓存成功的 AI 播报；失败/兜底不缓存，避免掩盖故障或配置修复后的恢复
  if (ai) cache.set(communityId, { at: Date.now(), fingerprint, text, ai, source, provider });
  else cache.delete(communityId);
  return NextResponse.json({
    broadcast: text,
    ai,
    source,
    provider,
    notice: ai ? null : (result.notice ?? result.error ?? null),
  });
}
