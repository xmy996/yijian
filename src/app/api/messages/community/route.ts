import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess, resolveCommunityName } from "@/lib/server/community-store";
import { getCommunityJoinState } from "@/lib/server/community-membership";
import { logPostcheck, precheckOutgoingContent } from "@/lib/server/content-safety-server";

const ACTION = "community_group_message";
const MAX_BODY = 300;

interface GroupMessage {
  id: string;
  body: string;
  author_id: string | null;
  author_name: string;
  author_role: string | null;
  created_at: string;
  kind?: string | null;
  issue_id?: string | null;
  issue_title?: string | null;
}

/**
 * 第六十四阶段：社区大群的普通群聊消息。
 * 不新增表，沿用 audit_logs(action=community_group_message) 存储，与社区动态兜底一致。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("display_name, role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  const userInfo = {
    id: user.id,
    display_name: (profile?.display_name as string | undefined) ?? "我",
    role: (profile?.role as string | undefined) ?? "resident",
  };

  // 第七十一阶段：未选小区的新用户不展示默认演示社区，返回 needs_community 供前端显示选择/申请引导
  if (!access.communityId) {
    return NextResponse.json({
      group: {
        id: "community",
        name: "社区大群",
        community_id: null,
        community_name: null,
        needs_community: true,
      },
      user: userInfo,
      membership: { status: "none", member_count: 0, needs_community: true },
      messages: [],
    });
  }
  const communityId = access.communityId;
  const joinState = await getCommunityJoinState(admin, user.id, communityId);
  const cnamePublic = await resolveCommunityName(admin, communityId);

  // 未加入 / 待审批：只能看公开公告，不返回群聊消息与成员信息
  if (joinState.status !== "joined") {
    return NextResponse.json({
      group: { id: "community", name: `${cnamePublic}大群`, community_id: communityId, community_name: cnamePublic },
      user: userInfo,
      membership: { status: joinState.status, member_count: joinState.member_count, needs_community: false },
      messages: [],
    });
  }

  const { data } = await admin
    .from("audit_logs")
    .select("id, actor_id, metadata, created_at")
    .eq("action", ACTION)
    .order("created_at", { ascending: false })
    .limit(120);

  const messages: GroupMessage[] = [];
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    const body = typeof meta.body === "string" ? meta.body : "";
    if (!body.trim()) continue;
    const kind = typeof meta.kind === "string" ? meta.kind : null;
    messages.push({
      id: row.id as string,
      body,
      author_id: kind === "issue_launch" ? null : ((row.actor_id as string | null) ?? null),
      author_name: typeof meta.author_name === "string" ? meta.author_name : "邻居",
      author_role: typeof meta.author_role === "string" ? meta.author_role : null,
      created_at: row.created_at as string,
      kind,
      issue_id: typeof meta.issue_id === "string" ? meta.issue_id : null,
      issue_title: typeof meta.issue_title === "string" ? meta.issue_title : null,
    });
  }
  messages.reverse();

  return NextResponse.json({
    group: { id: "community", name: `${cnamePublic}大群`, community_id: communityId, community_name: cnamePublic },
    user: userInfo,
    membership: { status: joinState.status, member_count: joinState.member_count, needs_community: false },
    messages,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { body?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const text = typeof body.body === "string" ? body.body.replace(/\s+/g, " ").trim() : "";
  if (!text) return NextResponse.json({ error: "EMPTY_MESSAGE" }, { status: 400 });
  if (text.length > MAX_BODY) {
    return NextResponse.json({ error: "MESSAGE_TOO_LONG", message: `群消息请控制在 ${MAX_BODY} 字以内` }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("display_name, role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择并申请加入小区，通过后再在大群发言", membership: "none" },
      { status: 403 }
    );
  }
  const communityId = access.communityId;
  const joinState = await getCommunityJoinState(admin, user.id, communityId);
  if (joinState.status !== "joined") {
    return NextResponse.json(
      {
        error: "NOT_JOINED",
        message: joinState.status === "pending" ? "加入申请还在审批中，暂时不能在大群发言" : "请先申请加入社区大群再发言",
        membership: joinState.status,
      },
      { status: 403 }
    );
  }
  const authorName = (profile?.display_name as string | undefined) ?? "邻居";
  const authorRole = (profile?.role as string | undefined) ?? "resident";

  // 第七十五阶段：内容安全监管智能体（大群发送前预检）
  const precheck = await precheckOutgoingContent(admin, {
    userId: user.id,
    communityId,
    surface: "community_group",
    kind: "message",
    text,
    authorName,
  });
  if (precheck.decision === "reject") {
    return NextResponse.json(
      {
        error: "CONTENT_REJECTED",
        category: precheck.safety.category,
        category_label: precheck.safety.categoryLabel,
        message: precheck.message,
      },
      { status: 422 }
    );
  }
  if (precheck.decision === "queue") {
    return NextResponse.json(
      {
        pending: true,
        moderation_id: precheck.queueId ?? null,
        category: precheck.safety.category,
        category_label: precheck.safety.categoryLabel,
        message: precheck.message,
      },
      { status: 202 }
    );
  }

  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: user.id,
      action: ACTION,
      target_type: "community_group",
      target_id: null,
      metadata: {
        community_id: communityId,
        body: text,
        author_id: user.id,
        author_name: authorName,
        author_role: authorRole,
      },
    })
    .select("id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await logPostcheck(admin, {
    userId: user.id,
    communityId,
    surface: "community_group",
    kind: "message",
    text,
  });

  return NextResponse.json(
    {
      message: {
        id: data.id as string,
        body: text,
        author_id: user.id,
        author_name: authorName,
        author_role: authorRole,
        created_at: data.created_at as string,
      },
    },
    { status: 201 }
  );
}
