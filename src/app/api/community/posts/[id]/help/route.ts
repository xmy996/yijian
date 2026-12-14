import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { WISH_HELPED_ACTION, WISH_HELPED_NOTICE } from "@/lib/server/micro-wish";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", message: "登录后才能搭把手" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: storedPost, error: postError }, { data: profile }, communityId] = await Promise.all([
    admin
      .from("community_posts")
      .select("id, kind, title, body, author_id, author_name, community_id")
      .eq("id", id)
      .maybeSingle(),
    admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);

  let post = storedPost as {
    id: string;
    kind: string;
    title: string | null;
    body: string;
    author_id: string;
    author_name: string;
    community_id: string;
  } | null;

  // community_posts 权限异常时，从 audit_logs 兜底读取
  if (!post && postError) {
    const { data: logRow } = await admin
      .from("audit_logs")
      .select("id, actor_id, metadata, created_at")
      .eq("action", "community_post_created")
      .eq("target_id", id)
      .maybeSingle();
    const metadata = (logRow?.metadata ?? {}) as Record<string, unknown>;
    if (logRow && (metadata.kind === "mutual_aid" || metadata.kind === "announcement")) {
      post = {
        id,
        kind: String(metadata.kind),
        title: typeof metadata.title === "string" ? metadata.title : null,
        body: typeof metadata.body === "string" ? metadata.body : "",
        author_id: String(metadata.author_id ?? logRow.actor_id ?? ""),
        author_name: String(metadata.author_name ?? "邻居"),
        community_id: String(metadata.community_id ?? communityId),
      };
    }
  }

  if (!post) return NextResponse.json({ error: "NOT_FOUND", message: "这条互助已经找不到了" }, { status: 404 });
  if (post.kind !== "mutual_aid") {
    return NextResponse.json({ error: "NOT_MUTUAL_AID", message: "这条动态不是邻居互助" }, { status: 400 });
  }
  if (post.community_id !== communityId) {
    return NextResponse.json({ error: "FORBIDDEN", message: "不能响应其他社区的互助" }, { status: 403 });
  }
  if (post.author_id === user.id) {
    return NextResponse.json({ error: "SELF_HELP", message: "这是您自己发的求助" }, { status: 400 });
  }

  const { data: existing } = await admin
    .from("audit_logs")
    .select("id, actor_id, metadata")
    .eq("action", WISH_HELPED_ACTION)
    .eq("target_id", id)
    .limit(20);
  if ((existing ?? []).length > 0) {
    const mine = (existing ?? []).some((row) => (row.actor_id as string | null) === user.id);
    if (mine) return NextResponse.json({ ok: true, already: true, warmth_points: 5 });
    return NextResponse.json(
      { error: "ALREADY_HELPED", message: "已经有邻居接了这件事，您可以去看看还有没有别的互助" },
      { status: 409 }
    );
  }

  const helperName = (profile?.display_name as string) ?? "一位邻居";
  const title = (post.title as string) || ((post.body as string) ?? "").slice(0, 20);
  const metadata = {
    community_id: communityId,
    post_id: id,
    post_title: title,
    post_body: ((post.body as string) ?? "").slice(0, 160),
    author_id: post.author_id as string,
    author_name: (post.author_name as string) ?? "邻居",
    helper_id: user.id,
    helper_name: helperName,
  };

  const results = await Promise.all([
    admin.from("audit_logs").insert({
      actor_id: user.id,
      action: WISH_HELPED_ACTION,
      target_type: "community_post",
      target_id: id,
      metadata,
    }),
    admin.from("audit_logs").insert({
      actor_id: user.id,
      action: WISH_HELPED_NOTICE,
      target_type: "profile",
      target_id: post.author_id as string,
      metadata: {
        community_id: communityId,
        post_id: id,
        post_title: title,
        author_name: metadata.author_name,
        helper_name: helperName,
      },
    }),
  ]);
  const failed = results.find((result) => result.error);
  if (failed?.error) {
    return NextResponse.json({ error: failed.error.message }, { status: 500 });
  }

  // 给求助者的温度积分通过 metadata.author_id 计入贡献值；响应者按 actor_id 计入
  return NextResponse.json({ ok: true, warmth_points: 5, helper_name: helperName });
}
