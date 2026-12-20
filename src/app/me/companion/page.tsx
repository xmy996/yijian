import { redirect } from "next/navigation";

/**
 * 第六十四阶段：议小伴不再是独立并列页面，而是统一「消息」工作区的置顶私聊会话。
 * 兼容旧链接 /me/companion?tool=xxx → /messages?c=companion&tool=xxx
 */
export default async function CompanionRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const tool = typeof params?.tool === "string" ? params.tool : Array.isArray(params?.tool) ? params.tool[0] : "";
  const target = tool
    ? `/messages?c=companion&tool=${encodeURIComponent(tool)}`
    : "/messages?c=companion";
  redirect(target);
}
