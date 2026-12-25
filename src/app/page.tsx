import { ServiceLobby } from "@/components/service/service-lobby";

/**
 * 新首页：议见社区服务大厅。
 * 不再强制跳登录或消息页——未登录先由议管家在门厅接待，登录后再进入社区的议事厅。
 */
export default function HomePage() {
  return <ServiceLobby />;
}
