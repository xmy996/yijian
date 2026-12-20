import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { getUserCommunity, getUserCommunityAccess } from "@/lib/server/community-store";
import { isManagementRole } from "@/lib/roles";
import { IDEA_POSTED, IDEA_THRESHOLD, loadIdeas } from "@/lib/server/community-ideas";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();
  if (user) {
    const access = await getUserCommunityAccess(admin, user.id);
    if (!access.communityId) {
      return NextResponse.json({
        ideas: [],
        threshold: IDEA_THRESHOLD,
        can_post: false,
        can_manage: false,
        user_id: user.id,
        needs_community: true,
      });
    }
  }
  const communityId = user ? await getUserCommunity(admin, user.id) : DEFAULT_COMMUNITY_ID;
  const { data: profile } = user
    ? await admin.from("profiles").select("role").eq("id", user.id).maybeSingle()
    : { data: null };

  const ideas = await loadIdeas(admin, communityId, user?.id ?? null);
  return NextResponse.json({
    ideas,
    threshold: IDEA_THRESHOLD,
    can_post: Boolean(user),
    can_manage: isManagementRole(profile?.role as string | undefined),
    user_id: user?.id ?? null,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", message: "登录后才能提金点子" }, { status: 401 });

  let body: { title?: unknown; body?: unknown } = {};
  try {
    body = (await request.json()) as { title?: unknown; body?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim() : "";
  const content = typeof body.body === "string" ? body.body.replace(/\s+/g, " ").trim() : "";
  if (title.length < 4 || title.length > 40) {
    return NextResponse.json({ error: "INVALID_TITLE", message: "标题请控制在 4–40 字" }, { status: 400 });
  }
  if (content.length < 5 || content.length > 200) {
    return NextResponse.json({ error: "INVALID_BODY", message: "说明请控制在 5–200 字" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区后再提金点子" },
      { status: 403 }
    );
  }
  const communityId = access.communityId;

  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: user.id,
      action: IDEA_POSTED,
      target_type: "community_idea",
      target_id: null,
      metadata: {
        community_id: communityId,
        title,
        body: content,
        author_name: (profile?.display_name as string) ?? "邻居",
        author_role: (profile?.role as string) ?? "resident",
      },
    })
    .select("id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(
    {
      idea: {
        id: data.id as string,
        title,
        body: content,
        author_id: user.id,
        author_name: (profile?.display_name as string) ?? "邻居",
        created_at: data.created_at as string,
        likes: 0,
        liked: false,
        threshold: IDEA_THRESHOLD,
        upgraded_issue_id: null,
        can_upgrade: false,
      },
    },
    { status: 201 }
  );
}
