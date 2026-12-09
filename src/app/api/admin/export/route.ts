import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity } from "@/lib/server/community-store";
import { buildCommunityExport, type ExportConsensusRow, type ExportIssueRow, type ExportTaskRow } from "@/lib/export-data";

/**
 * 一键导出社区数据：仅居委会主持人 / 管理员可用，按社区隔离。
 * 导出议题、谈拢卡、红头纪要核心、任务与证据指纹，供居委会归档或迁移。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", message: "请先登录" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只有居委会主持人或管理员可以导出社区数据" }, { status: 403 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, template_type, current_stage, closure_type, created_at, closed_at")
    .order("created_at", { ascending: true })
    .limit(1000);

  const rows = issueRows ?? [];
  const communityMap = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  const scopedIssues = rows.filter((row) => resolveIssueCommunity(row.id as string, communityMap) === communityId);
  const issueIds = scopedIssues.map((row) => row.id as string);

  const [consensusResult, tasksResult, evidenceResult] = await Promise.all([
    issueIds.length
      ? admin
          .from("consensus_cards")
          .select("issue_id, status, confirmed_at, content")
          .in("issue_id", issueIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    issueIds.length
      ? admin.from("tasks").select("issue_id, description, assignee, due_date, status").in("issue_id", issueIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    issueIds.length
      ? admin
          .from("audit_logs")
          .select("target_id, metadata")
          .eq("action", "evidence_fingerprint")
          .eq("target_type", "issue")
          .in("target_id", issueIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const payload = buildCommunityExport(
    {
      community: { id: communityId, name: communityName(communityId) },
      issues: scopedIssues as unknown as ExportIssueRow[],
      consensus: (consensusResult.data ?? []) as unknown as ExportConsensusRow[],
      tasks: (tasksResult.data ?? []) as unknown as ExportTaskRow[],
      evidence: (evidenceResult.data ?? []) as unknown as Array<{ target_id: string; metadata: unknown }>,
    },
    new Date().toISOString()
  );

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="yijian-community-${communityId}-${stamp}.json"`,
      "cache-control": "no-store",
    },
  });
}
