/**
 * 站内通知聚合（纯函数）：
 * 通知不新增表，全部由真实业务数据推导（任务指派、议见厅关键事件、复议发起），
 * 已读状态单独存放在 audit_logs（action = notification_read）。
 */

export type NotificationType = "task" | "update" | "vote";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  href: string;
  issue_id: string;
  created_at: string;
  unread: boolean;
}

export interface NotificationMessageRow {
  id: string;
  issue_id: string;
  sender_id: string | null;
  body: string | null;
  payload: unknown;
  created_at: string;
}

export interface NotificationTaskRow {
  id: string;
  issue_id: string;
  description: string;
  due_date: string | null;
  status: string;
  created_at: string;
}

export interface NotificationReconsiderRow {
  id: string;
  issue_id: string;
  created_at: string;
}

export interface NotificationBuildInput {
  userId: string;
  messages: NotificationMessageRow[];
  tasks: NotificationTaskRow[];
  reconsiderations: NotificationReconsiderRow[];
  readIds: string[];
  maxItems?: number;
}

const MESSAGE_TITLES: Record<string, { type: NotificationType; title: string }> = {
  proposal_bundle: { type: "update", title: "有新的方案包等待评估" },
  pause_report: { type: "update", title: "议题进入休会报告" },
  poll_definition: { type: "vote", title: "议题即将表决，请留意截止时间" },
  announcement: { type: "update", title: "主持人发布了新公告" },
  nudge: { type: "update", title: "居委会提醒大家回到议题" },
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function shorten(value: string, max = 80): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function buildNotifications(input: NotificationBuildInput): {
  items: NotificationItem[];
  unread_count: number;
} {
  const readSet = new Set(input.readIds);
  const items: NotificationItem[] = [];

  for (const message of input.messages) {
    const payload = (message.payload ?? {}) as Record<string, unknown>;
    const kind = text(payload.kind);
    const rule = MESSAGE_TITLES[kind];
    if (!rule) continue;
    // 自己发的消息不提醒自己；系统消息（小议 / 居委会催办）正常提醒
    if (message.sender_id === input.userId && message.sender_id) continue;
    const body =
      shorten(
        text(payload.bundle_label) ||
          text(payload.trigger_reason) ||
          text(payload.question) ||
          text(message.body) ||
          rule.title
      ) || rule.title;
    const id = `msg:${message.id}`;
    items.push({
      id,
      type: rule.type,
      title: rule.title,
      body,
      href: `/issue/${message.issue_id}/room`,
      issue_id: message.issue_id,
      created_at: message.created_at,
      unread: !readSet.has(id),
    });
  }

  for (const task of input.tasks) {
    const id = `task:${task.id}`;
    items.push({
      id,
      type: "task",
      title: "你被指派了一项任务",
      body: shorten(task.description) + (task.due_date ? `（截止 ${task.due_date}）` : ""),
      href: `/issue/${task.issue_id}/minutes`,
      issue_id: task.issue_id,
      created_at: task.created_at,
      unread: !readSet.has(id),
    });
  }

  for (const row of input.reconsiderations) {
    const id = `reco:${row.id}`;
    items.push({
      id,
      type: "update",
      title: "有参与人发起复议，议题将重新讨论",
      body: "异议保护备忘录已置顶，请回到议见厅继续表达。",
      href: `/issue/${row.issue_id}/room`,
      issue_id: row.issue_id,
      created_at: row.created_at,
      unread: !readSet.has(id),
    });
  }

  const deduped = Array.from(new Map(items.map((item) => [item.id, item])).values())
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, input.maxItems ?? 30);

  return {
    items: deduped,
    unread_count: deduped.filter((item) => item.unread).length,
  };
}

/** 通知 id 白名单，避免把任意字符串写进审计表 */
export function isValidNotificationId(value: string): boolean {
  return /^(msg|task|reco):[0-9a-fA-F-]{8,40}$/.test(value);
}
