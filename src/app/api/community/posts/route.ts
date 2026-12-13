import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID, communityName } from "@/lib/community";
import { getUserCommunity } from "@/lib/server/community-store";
import { isManagementRole } from "@/lib/roles";
import { extensionForMime, resolveAttachmentKind } from "@/lib/attachments";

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
    author_name: row.author_name,
    author_role: row.author_role,
    created_at: row.created_at,
  };
}

/** 社区动态：公告与邻居互助的最新 30 条（按小区隔离，访客只读默认小区） */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();

  const communityId = user ? await getUserCommunity(admin, user.id) : DEFAULT_COMMUNITY_ID;
  const role = user
    ? ((await admin.from("profiles").select("role").eq("id", user.id).maybeSingle()).data?.role as string | null)
    : null;

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  let query = admin
    .from("community_posts")
    .select("id, kind, title, body, image_path, author_name, author_role, created_at")
    .eq("community_id", communityId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (isKind(kind)) query = query.eq("kind", kind);

  const { data, error } = await query;
  if (error) {
    // 迁移尚未执行时不让整页崩掉：返回空列表 + 明确的初始化提示
    const missingTable =
      error.code === "PGRST205" || error.code === "42P01" || error.message.includes("schema cache");
    if (missingTable) {
      return NextResponse.json({
        community_id: communityId,
        community_name: communityName(communityId),
        logged_in: Boolean(user),
        can_publish_announcement: Boolean(role && isManagementRole(role)),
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
  return NextResponse.json({
    community_id: communityId,
    community_name: communityName(communityId),
    logged_in: Boolean(user),
    can_publish_announcement: Boolean(role && isManagementRole(role)),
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
      author_name: profile?.display_name ?? "邻居",
      author_role: role,
    })
    .select("id, kind, title, body, image_path, author_name, author_role, created_at")
    .single();

  if (error) {
    if (imagePath) await admin.storage.from(BUCKET).remove([imagePath]);
    return NextResponse.json({ error: "POST_INSERT_FAILED", message: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: kind === "announcement" ? "community_announcement_published" : "community_mutual_aid_published",
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, post_id: row.id, has_image: Boolean(imagePath) },
  });

  return NextResponse.json({ post: toPost(row as PostRow) }, { status: 201 });
}
