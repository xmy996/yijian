import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID, communityName } from "@/lib/community";
import { getUserCommunity, getUserCommunityAccess } from "@/lib/server/community-store";
import { isManagementRole } from "@/lib/roles";
import { extensionForMime, resolveAttachmentKind } from "@/lib/attachments";
import { matchNeighborsForWish } from "@/lib/server/micro-wish";

const BUCKET = "room-attachments";
const MAX_BODY = 300;
const MAX_TITLE = 40;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type CommunityPostKind = "announcement" | "mutual_aid";

function isKind(value: unknown): value is CommunityPostKind {
  return value === "announcement" || value === "mutual_aid";
}

interface PostRow {
  id: string;
  kind: CommunityPostKind;
  title: string | null;
  body: string;
  image_path: string | null;
  author_id: string | null;
  author_name: string;
  author_role: string | null;
  created_at: string;
}

function toPost(row: PostRow) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    image_url: row.image_path ? `/api/community/posts/${row.id}/image` : null,
    author_id: row.author_id,
    author_name: row.author_name,
    author_role: row.author_role,
    created_at: row.created_at,
  };
}

const POST_LOG_ACTION = "community_post_created";

function postFromLog(row: {
  id: string;
  actor_id: string | null;
  metadata: unknown;
  created_at: string;
}): PostRow | null {
  const metadata = (row.metadata ?? {}) as Record<string, unknown>;
  const kind = metadata.kind;
  if (kind !== "announcement" && kind !== "mutual_aid") return null;
  return {
    id: typeof metadata.post_id === "string" ? metadata.post_id : row.id,
    kind,
    title: typeof metadata.title === "string" && metadata.title ? metadata.title : null,
    body: typeof metadata.body === "string" ? metadata.body : "",
    image_path: null,
    author_id: (row.actor_id as string | null) ?? (metadata.author_id as string | null) ?? null,
    author_name: typeof metadata.author_name === "string" ? metadata.author_name : "邻居",
    author_role: typeof metadata.author_role === "string" ? metadata.author_role : null,
    created_at: typeof metadata.created_at === "string" ? metadata.created_at : row.created_at,
  };
}

/** 数据库权限异常时的兜底：把新动态写进 audit_logs，不让社区动态整页不可用 */
async function loadPostsFromLogs(
  admin: ReturnType<typeof createAdminClient>,
  communityId: string,
  kind?: CommunityPostKind
): Promise<PostRow[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("id, actor_id, metadata, created_at")
    .eq("action", POST_LOG_ACTION)
    .order("created_at", { ascending: false })
    .limit(60);
  return (data ?? [])
    .filter((row) => {
      const metadata = (row.metadata ?? {}) as Record<string, unknown>;
      return metadata.community_id === communityId;
    })
    .map((row) =>
      postFromLog(row as { id: string; actor_id: string | null; metadata: unknown; created_at: string })
    )
    .filter((row): row is PostRow => Boolean(row) && (!kind || row?.kind === kind));
}

function isPermissionError(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42501" || Boolean(error?.message?.includes("permission denied"));
}

/** 社区动态：公告与邻居互助的最新 30 条（按小区隔离，访客只读默认小区） */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();

  if (user) {
    const access = await getUserCommunityAccess(admin, user.id);
    if (!access.communityId) {
      return NextResponse.json({ posts: [], needs_community: true });
    }
  }
  const communityId = user ? await getUserCommunity(admin, user.id) : DEFAULT_COMMUNITY_ID;
  const role = user
    ? ((await admin.from("profiles").select("role").eq("id", user.id).maybeSingle()).data?.role as string | null)
    : null;

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  let query = admin
    .from("community_posts")
    .select("id, kind, title, body, image_path, author_id, author_name, author_role, created_at")
    .eq("community_id", communityId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (isKind(kind)) query = query.eq("kind", kind);

  const { data, error } = await query;
  if (error) {
    // 数据库权限异常时，退回 audit_logs 里保存的新动态，社区页不至于整块空白
    if (isPermissionError(error)) {
      const fallbackPosts = (await loadPostsFromLogs(admin, communityId, isKind(kind) ? kind : undefined)).map(toPost);
      const fallbackIds = fallbackPosts.map((post) => post.id);
      const { data: helpedRows } = user && fallbackIds.length
        ? await admin
            .from("audit_logs")
            .select("target_id")
            .eq("action", "micro_wish_helped")
            .eq("actor_id", user.id)
            .in("target_id", fallbackIds)
        : { data: [] as Array<{ target_id: string }> };
      return NextResponse.json({
        community_id: communityId,
        community_name: communityName(communityId),
        logged_in: Boolean(user),
        can_publish_announcement: Boolean(role && isManagementRole(role)),
        user_id: user?.id ?? null,
        helped_post_ids: (helpedRows ?? []).map((row) => row.target_id as string),
        posts: fallbackPosts,
        fallback_store: true,
      });
    }
    // 迁移尚未执行时不让整页崩掉：返回空列表 + 明确的初始化提示
    const missingTable =
      error.code === "PGRST205" || error.code === "42P01" || error.message.includes("schema cache");
    if (missingTable) {
      return NextResponse.json({
        community_id: communityId,
        community_name: communityName(communityId),
        logged_in: Boolean(user),
        can_publish_announcement: Boolean(role && isManagementRole(role)),
        user_id: user?.id ?? null,
        posts: [],
        setup_required: true,
      });
    }
    return NextResponse.json(
      { error: "COMMUNITY_POSTS_LOAD_FAILED", message: error.message },
      { status: 500 }
    );
  }

  const posts = ((data ?? []) as PostRow[]).map(toPost);
  const postIds = posts.map((post) => post.id);
  const { data: helpedRows } = user && postIds.length
    ? await admin
        .from("audit_logs")
        .select("target_id")
        .eq("action", "micro_wish_helped")
        .eq("actor_id", user.id)
        .in("target_id", postIds)
    : { data: [] as Array<{ target_id: string }> };
  return NextResponse.json({
    community_id: communityId,
    community_name: communityName(communityId),
    logged_in: Boolean(user),
    can_publish_announcement: Boolean(role && isManagementRole(role)),
    user_id: user?.id ?? null,
    helped_post_ids: (helpedRows ?? []).map((row) => row.target_id as string),
    posts,
  });
}

/** 发布社区公告 / 邻居互助（公告仅居委会与物业协管员可发，互助登录居民皆可） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED", message: "登录后才能发布社区动态" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "INVALID_MULTIPART_FORM" }, { status: 400 });
  }

  const kind = form.get("kind");
  if (!isKind(kind)) {
    return NextResponse.json({ error: "INVALID_KIND", message: "请选择公告或邻居互助" }, { status: 400 });
  }

  const body = String(form.get("body") ?? "").replace(/\s+/g, " ").trim();
  const title = String(form.get("title") ?? "").replace(/\s+/g, " ").trim();
  if (!body) {
    return NextResponse.json({ error: "EMPTY_BODY", message: "写一句话再发布吧" }, { status: 400 });
  }
  if (body.length > MAX_BODY) {
    return NextResponse.json({ error: "BODY_TOO_LONG", message: `内容请控制在 ${MAX_BODY} 字以内` }, { status: 400 });
  }
  if (title.length > MAX_TITLE) {
    return NextResponse.json({ error: "TITLE_TOO_LONG", message: `标题请控制在 ${MAX_TITLE} 字以内` }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role, display_name")
    .eq("id", user.id)
    .maybeSingle();
  const role = (profile?.role as string | null) ?? "resident";
  if (kind === "announcement" && !isManagementRole(role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "社区公告仅居委会 / 物业协管员可以发布，居民请使用邻居互助" },
      { status: 403 }
    );
  }

  const image = form.get("image");
  let imagePath: string | null = null;
  let imageMime: string | null = null;
  if (image instanceof File && image.size > 0) {
    const imageKind = resolveAttachmentKind(image.type);
    const extension = extensionForMime(image.type);
    if (imageKind !== "image" || !extension) {
      return NextResponse.json(
        { error: "INVALID_IMAGE", message: "请上传 JPG / PNG / WebP / GIF 图片" },
        { status: 400 }
      );
    }
    if (image.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "IMAGE_TOO_LARGE", message: "图片不能超过 8MB" }, { status: 400 });
    }
    const communityId = await getUserCommunity(admin, user.id);
    const path = `community/${communityId}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage
      .from(BUCKET)
      .upload(path, image, { contentType: image.type, upsert: false });
    if (uploadError) {
      return NextResponse.json(
        { error: "IMAGE_UPLOAD_FAILED", message: `图片上传失败：${uploadError.message}` },
        { status: 500 }
      );
    }
    imagePath = path;
    imageMime = image.type;
  }

  const communityId = await getUserCommunity(admin, user.id);
  const authorName = (profile?.display_name as string | undefined) ?? "邻居";
  const { data: row, error } = await admin
    .from("community_posts")
    .insert({
      community_id: communityId,
      kind,
      title: title || null,
      body,
      image_path: imagePath,
      image_mime: imageMime,
      author_id: user.id,
      author_name: authorName,
      author_role: role,
    })
    .select("id, kind, title, body, image_path, author_id, author_name, author_role, created_at")
    .single();

  let savedPost: PostRow;
  if (error) {
    if (!isPermissionError(error)) {
      if (imagePath) await admin.storage.from(BUCKET).remove([imagePath]);
      return NextResponse.json({ error: "POST_INSERT_FAILED", message: error.message }, { status: 500 });
    }
    // 数据库权限异常时，动态落 audit_logs，保证邻里互助与微心愿撮合可用
    if (imagePath) await admin.storage.from(BUCKET).remove([imagePath]);
    const postId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const { error: logError } = await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: POST_LOG_ACTION,
      target_type: "community_post",
      target_id: postId,
      metadata: {
        community_id: communityId,
        post_id: postId,
        kind,
        title: title || null,
        body,
        author_id: user.id,
        author_name: authorName,
        author_role: role,
        created_at: createdAt,
      },
    });
    if (logError) {
      return NextResponse.json({ error: "POST_INSERT_FAILED", message: logError.message }, { status: 500 });
    }
    savedPost = {
      id: postId,
      kind,
      title: title || null,
      body,
      image_path: null,
      author_id: user.id,
      author_name: authorName,
      author_role: role,
      created_at: createdAt,
    };
  } else {
    savedPost = row as PostRow;
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: kind === "announcement" ? "community_announcement_published" : "community_mutual_aid_published",
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, post_id: savedPost.id, has_image: Boolean(imagePath) },
  });

  // 微心愿撮合：只对邻居互助生效；撮合失败不影响发帖本身
  if (kind === "mutual_aid") {
    try {
      await matchNeighborsForWish(admin, {
        communityId,
        authorId: user.id,
        authorName,
        postId: savedPost.id,
        postTitle: title || body.slice(0, 20),
        postBody: body,
      });
    } catch {
      // 撮合是增强能力，失败时保持静默，不打断发帖
    }
  }

  return NextResponse.json({ post: toPost(savedPost) }, { status: 201 });
}
