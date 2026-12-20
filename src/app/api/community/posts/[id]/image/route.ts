import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { getUserCommunity } from "@/lib/server/community-store";

const BUCKET = "room-attachments";

/** 社区动态配图转发（公告晒图 / 互助实拍），不做签名 URL，避免前端拿到过期链接。 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();

  const { data: post } = await admin
    .from("community_posts")
    .select("image_path, image_mime, community_id")
    .eq("id", id)
    .maybeSingle();
  if (!post?.image_path) {
    return NextResponse.json({ error: "IMAGE_NOT_FOUND" }, { status: 404 });
  }

  // 第七十阶段：图片按所属社区隔离；未登录访客只能看默认社区公开演示内容
  if (user) {
    const communityId = await getUserCommunity(admin, user.id);
    if (post.community_id !== communityId) {
      return NextResponse.json({ error: "IMAGE_NOT_FOUND" }, { status: 404 });
    }
  } else if (post.community_id !== DEFAULT_COMMUNITY_ID) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { data: blob, error } = await admin.storage.from(BUCKET).download(post.image_path as string);
  if (error || !blob) {
    return NextResponse.json({ error: "IMAGE_READ_FAILED" }, { status: 404 });
  }

  return new NextResponse(blob, {
    headers: {
      "Content-Type": (post.image_mime as string | null) ?? blob.type ?? "image/jpeg",
      "Content-Length": String(blob.size),
      "Cache-Control": "private, max-age=3600",
    },
  });
}
