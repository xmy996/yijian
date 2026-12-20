import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { deriveCaseTags } from "@/lib/kb-tags";
import { generateRoadmap } from "@/lib/icebreaker";

/** 破冰案例：返回带“利益妥协路线图”的谈判说明书，而不是干巴巴的法条列表。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  let body: { query?: unknown } = {};
  try {
    body = (await request.json()) as { query?: unknown };
  } catch {
    body = {};
  }

  const admin = createAdminClient();
  const communityId = context.communityId;
  const { data: issueMeta } = await admin
    .from("issues")
    .select("title, template_type")
    .eq("id", id)
    .maybeSingle();
  const title = (issueMeta?.title as string | null) ?? "社区议题";
  const templateType = (issueMeta?.template_type as string | null) ?? null;
  const tags = deriveCaseTags({ title, content: templateType });
  const keyword = tags[0] ?? title.slice(0, 6);

  let builder = admin
    .from("kb_entries")
    .select("id, title, content, source_ref, community_id")
    .eq("layer", "case")
    .eq("approved", true)
    .or(`title.ilike.%${keyword}%,content.ilike.%${keyword}%`)
    .limit(3);
  if (communityId) builder = builder.or(`community_id.eq.${communityId},community_id.is.null`);
  const { data } = await builder;
  const cases = (data ?? []).map((row) => ({
    id: row.id as string,
    title: (row.title as string) ?? "社区案例",
    content: (row.content as string) ?? "",
    source_ref: (row.source_ref as string) ?? "",
  }));

  // 第七十阶段：冷启动建议注入当前社区 / 用户身份 / 议题 / 阶段，LLM 优先（按社区 BYOK 解析）
  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId,
    issueId: id,
    surfaceLabel: "冷启动建议（他山之石）",
    profile: { display_name: context.displayName, role: context.role },
  });

  const result = await generateRoadmap(
    {
      templateType,
      title,
      cases: cases.map((item) => ({ title: item.title, content: item.content })),
      contextBlock: promptContext.promptBlock,
    },
    communityId
  );

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "icebreaker_roadmap_generated",
    target_type: "issue",
    target_id: id,
    metadata: {
      source: result.source,
      provider: result.provider,
      case_count: cases.length,
      keyword,
      community_id: communityId,
    },
  });

  return NextResponse.json({
    roadmap: result.roadmap,
    source: result.source,
    provider: result.provider,
    fallback_reason: result.reason,
    cases: cases.map(({ id: entryId, title: caseTitle, source_ref }) => ({ id: entryId, title: caseTitle, source_ref })),
    query: typeof body.query === "string" ? body.query.slice(0, 100) : `${title} 折中方案 案例`,
  });
}
