import { redirect } from "next/navigation";

/** 第六十四阶段：首页即统一「消息」工作区（微信式主从结构），不再跳旧议题广场。 */
export default function HomePage() {
  redirect("/messages");
}
