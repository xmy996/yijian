import { redirect } from "next/navigation";

/**
 * 第六十四阶段：旧「议题广场」卡片网格不再作为主导航页面。
 * 兼容重定向到统一「消息」工作区；?new=1 时自动打开发起议题。
 */
export default async function IssuesRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = params?.new === "1" || params?.new === "true";
  redirect(next ? "/messages?new=1" : "/messages");
}
