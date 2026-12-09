import type { Metadata } from "next";
import { cache } from "react";
import { AppNav } from "@/components/app-nav";
import { RoomClient } from "@/components/room/room-client";
import { PollRoom } from "@/components/room/poll-room";
import { createAdminClient } from "@/lib/supabase/admin";

/** 同一次请求内复用议题查询：generateMetadata 与页面渲染不再重复往返 Supabase */
const getIssueHead = cache(async (id: string) => {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("issues").select("title, description, template_type").eq("id", id).maybeSingle();
    return data;
  } catch {
    return null;
  }
});

/** 服务端生成分享卡片信息，便于在微信里显示议题标题与简介 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = await getIssueHead(id);
  const title = data?.title ? `${data.title} · 议见` : "议见 · 让分歧有个着落";
  const description = (data?.description as string | null) || "议见，直到谈拢。邀请你参与社区议事。";
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary", title, description },
  };
}

export default async function IssueRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const head = await getIssueHead(id);
  const isPoll = head?.template_type === "quick_poll";
  return (
    <>
      <AppNav />
      {isPoll ? <PollRoom issueId={id} /> : <RoomClient issueId={id} />}
    </>
  );
}
