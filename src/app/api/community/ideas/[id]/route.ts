import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity, setIssueCommunity } from "@/lib/server/community-store";
import { isManagementRole } from "@/lib/roles";
import { IDEA_LIKED, IDEA_POSTED, IDEA_THRESHOLD, IDEA_UPGRADED, loadIdeas } from "@/lib/server/community-ideas";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", message: "登录后才能操作金点子" }, { status: 401 });

  let payload: { action?: unknown } = {};
  try {
    payload = (await request.json()) as { action?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = payload.action;
  if (action !== "like" && action !== "unlike" && action !== "upgrade") {
    return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: ideaRow }, { data: profile }, communityId] = await Promise.all([
    admin.from("audit_logs").select("id, actor_id, metadata, created_at").eq("id", id).eq("action", IDEA_POSTED).maybeSingle(),
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!ideaRow) return NextResponse.json({ error: "NOT_FOUND", message: "这个金点子不存在" }, { status: 404 });

  const metadata = record(ideaRow.metadata);
  if (metadata.community_id !== communityId) {
    return NextResponse.json({ error: "FORBIDDEN", message: "不能操作其他社区的金点子" }, { status: 403 });
  }

  if (action === "like" || action === "unlike") {
    const { error } = await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: IDEA_LIKED,
      target_type: "community_idea",
      target_id: id,
      metadata: { community_id: communityId, liked: action === "like" },
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const ideas = await loadIdeas(admin, communityId, user.id);
    const idea = ideas.find((item) => item.id === id) ?? null;
    return NextResponse.json({ idea, threshold: IDEA_THRESHOLD });
  }

  // 升级为正式议题：发起人或居委会可操作，且需达到点赞阈值
  const isAuthor = (ideaRow.actor_id as string | null) === user.id;
  const mayManage = isManagementRole(profile?.role as string | undefined);
  if (!isAuthor && !mayManage) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只有点子发起人或居委会可以升级为议题" }, { status: 403 });
  }

  const ideas = await loadIdeas(admin, communityId, user.id);
  const idea = ideas.find((item) => item.id === id);
  if (!idea) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  if (idea.upgraded_issue_id) {
    return NextResponse.json({ error: "ALREADY_UPGRADED", issue_id: idea.upgraded_issue_id }, { status: 409 });
  }
  if (idea.likes < IDEA_THRESHOLD) {
    return NextResponse.json(
      { error: "THRESHOLD_NOT_REACHED", message: `还差 ${IDEA_THRESHOLD - idea.likes} 个赞才能升级`, likes: idea.likes },
      { status: 400 }
    );
  }

  const title = `【金点子】${idea.title}`.slice(0, 120);
  const description = [
    `由社区动态金点子升级：${idea.title}`,
    "",
    idea.body,
    "",
    `已在社区动态获得 ${idea.likes} 位邻居点赞，提议人：${idea.author_name}。`,
    "议事目标：确认这条规则是否要改、怎么改、由谁先试行。",
  ].join("\n");

  const { data: issue, error: issueError } = await admin
    .from("issues")
    .insert({
      title,
      description,
      template_type: "behavior_norms",
      created_by: user.id,
      current_stage: "DRAFT",
      consensus_threshold: 0.7,
    })
    .select()
    .single();
  if (issueError) {
    return NextResponse.json({ error: issueError.message, message: `升级失败：${issueError.message}` }, { status: 500 });
  }

  await Promise.all([
    admin.from("issue_members").insert({ issue_id: issue.id, user_id: user.id, stakeholder_type: "resident" }),
    admin.from("meeting_rooms").insert({ issue_id: issue.id, room_type: "main" }),
  ]);
  await setIssueCommunity(admin, issue.id, user.id, communityId);

  await admin.from("room_messages").insert({
    issue_id: issue.id,
    sender_id: user.id,
    message_type: "system",
    body: `这条议题来自社区动态的「金点子」：${idea.title}，已有 ${idea.likes} 位邻居点赞。议题由 ${profile?.display_name ?? "邻居"} 升级创建。`,
    payload: {
      kind: "idea_origin",
      idea_id: idea.id,
      idea_title: idea.title,
      likes: idea.likes,
      author_name: idea.author_name,
    },
  });

  await Promise.all([
    admin.from("audit_logs").insert({
      actor_id: user.id,
      action: IDEA_UPGRADED,
      target_type: "community_idea",
      target_id: idea.id,
      metadata: { community_id: communityId, issue_id: issue.id, likes: idea.likes },
    }),
    admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "issue_created",
      target_type: "issue",
      target_id: issue.id,
      metadata: { template_type: "behavior_norms", initial_stage: "DRAFT", from_idea: idea.id, idea_likes: idea.likes },
    }),
  ]);

  return NextResponse.json(
    { issue_id: issue.id as string, idea: { ...idea, upgraded_issue_id: issue.id as string, can_upgrade: false } },
    { status: 201 }
  );
}
