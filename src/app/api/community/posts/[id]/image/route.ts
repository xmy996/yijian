import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET = "room-attachments";

/** 社区动态配图转发（公告晒图 / 互助实拍），不做签名 URL，避免前端拿到过期链接。 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = createAdminClient();
  const { data: post } = await admin
    .from("community_posts")
    .select("image_path, image_mime")
    .eq("id", id)
    .maybeSingle();
  if (!post?.image_path) {
    return NextResponse.json({ error: "IMAGE_NOT_FOUND" }, { status: 404 });
  }

  const { data: blob, error } = await admin.storage.from(BUCKET).download(post.image_path as string);
  if (error || !blob) {
    return NextResponse.json({ error: "IMAGE_READ_FAILED" }, { status: 404 });
  }

  return new NextResponse(blob, {
    headers: {
      "Content-Type": (post.image_mime as string | null) ?? blob.type ?? "image/jpeg",
      "Content-Length": String(blob.size),
      "Cache-Control": "public, max-age=86400",
    },
  });
}
