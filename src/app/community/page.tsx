import { redirect } from "next/navigation";

/**
 * 第六十四阶段：社区公告/互助/金点子不再三列铺满主屏。
 * 旧路由兼容重定向到统一「消息」工作区里的社区大群会话。
 */
export default function CommunityRedirectPage() {
  redirect("/messages?c=community");
}
