import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity } from "@/lib/server/community-store";
import { getCommunityPool, getIssueBudgets } from "@/lib/server/resource-store";
import { createIssueRelation, listIssueRelations } from "@/lib/server/coordination-store";
import { detectCoordinationClusters, type CoordinationIssue } from "@/lib/cross-issue";

const ACTIVE_STAGES = ["DRAFT", "FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "PAUSED", "PAUSED_REPORT"];

async function loadCommunityIssues(admin: ReturnType<typeof createAdminClient>, communityId: string) {
  const { data: rows } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage, created_at")
    .order("created_at", { ascending: false })
    .limit(600);
  const map = await getIssueCommunityMap(admin, (rows ?? []).map((row) => row.id as string));
  return (rows ?? []).filter((row) => resolveIssueCommunity(row.id as string, map) === communityId);
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "跨议题统筹仅对居委会 / 物业开放" }, { status: 403 });
  }

  const rows = await loadCommunityIssues(admin, communityId);
  const budgets = await getIssueBudgets(admin, rows.map((row) => row.id as string));
  const pool = await getCommunityPool(admin, communityId);
  const issues: CoordinationIssue[] = rows
    .filter((row) => ACTIVE_STAGES.includes(row.current_stage as string))
    .map((row) => ({
      id: row.id as string,
      title: (row.title as string) ?? "未命名议题",
      description: (row.description as string | null) ?? null,
      template_type: (row.template_type as string | null) ?? null,
      current_stage: (row.current_stage as string | null) ?? null,
      budget: budgets.get(row.id as string) ?? null,
    }));

  const clusters = detectCoordinationClusters(issues, { poolTotal: pool.total > 0 ? pool.total : null });
  return NextResponse.json({
    community_id: communityId,
    pool_total: pool.total > 0 ? pool.total : null,
    active_issue_count: issues.length,
    clusters,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { action?: unknown; issue_ids?: unknown; note?: unknown; joint_title?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = body.action === "merge" ? "merge" : body.action === "link" ? "link" : null;
  if (!action) return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  const issueIds = Array.isArray(body.issue_ids)
    ? [...new Set(body.issue_ids.filter((id): id is string => typeof id === "string" && id.length > 0))]
    : [];
  if (issueIds.length < 2) {
    return NextResponse.json({ error: "NEED_TWO_ISSUES", message: "至少选择两个议题才能统筹。" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "跨议题统筹仅对居委会 / 物业开放" }, { status: 403 });
  }

  const map = await getIssueCommunityMap(admin, issueIds);
  const foreign = issueIds.filter((id) => resolveIssueCommunity(id, map) !== communityId);
  if (foreign.length > 0) {
    return NextResponse.json({ error: "OTHER_COMMUNITY" }, { status: 403 });
  }
  const { data: issueRows } = await admin.from("issues").select("id, title, current_stage").in("id", issueIds);
  if ((issueRows ?? []).length !== issueIds.length) {
    return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  }
  const titles = (issueRows ?? []).map((row) => (row.title as string) ?? "未命名议题");
  const jointTitle =
    typeof body.joint_title === "string" && body.joint_title.trim()
      ? body.joint_title.trim().slice(0, 120)
      : `联合议事：${titles.slice(0, 3).join(" + ")}`;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";

  const relation = await createIssueRelation(admin, {
    communityId,
    actorId: user.id,
    issueIds,
    kind: action,
    jointTitle: action === "merge" ? jointTitle : null,
    note,
  });

  const titleList = titles.join("、");
  const bodyText =
    action === "merge"
      ? `【跨议题统筹】已合并为联合议题《${jointTitle}》，涉及：${titleList}。原议题时间线与全部记录保留，后续可统一采买、统一议事。`
      : `【跨议题统筹】已与《${titleList}》建立关联，双方时间线独立保留，相关材料互相引用。`;

  await admin.from("room_messages").insert(
    issueIds.map((id) => ({
      issue_id: id,
      sender_id: null,
      message_type: "system",
      body: bodyText,
      payload: {
        kind: "issue_coordination",
        host_ai: false,
        author_name: "居委会 · 跨议题统筹",
        action,
        joint_id: relation.joint_id,
        joint_title: action === "merge" ? jointTitle : null,
        related_issue_ids: issueIds.filter((item) => item !== id),
      },
    }))
  );

  return NextResponse.json(
    {
      relation: {
        id: relation.id,
        joint_id: relation.joint_id,
        kind: action,
        joint_title: action === "merge" ? jointTitle : null,
        issue_ids: issueIds,
      },
      relations: await listIssueRelations(admin, issueIds[0]),
    },
    { status: 201 }
  );
}
