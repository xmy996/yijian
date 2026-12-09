export interface UndercurrentIssue {
  id: string;
  title: string;
  current_stage: string;
  closure_type: string | null;
}

export interface UndercurrentMember {
  issue_id: string;
  user_id: string;
  display_name: string;
  stakeholder_type: string;
}

export interface UndercurrentStance {
  issue_id: string;
  user_id: string;
  stance: string;
  created_at: string;
}

export interface UndercurrentNotification {
  id: string;
  issue_id: string;
  recipient_id: string;
  created_at: string;
}

export interface UndercurrentRead {
  recipient_id: string;
  notification_id: string;
}

export interface UndercurrentResponse {
  issue_id: string;
  user_id: string;
  created_at: string;
}

export interface UndercurrentMemberSignal {
  user_id: string;
  display_name: string;
  stakeholder_type: string;
  abstained: boolean;
  unread_unanswered: number;
}

export interface UndercurrentItem {
  issue_id: string;
  issue_title: string;
  current_stage: string;
  closed_with_consensus: boolean;
  quick_stance_count: number;
  abstain_count: number;
  abstain_rate: number | null;
  notification_target_count: number;
  unread_unanswered_count: number;
  unread_unanswered_rate: number | null;
  notification_window_days: 14;
  members: UndercurrentMemberSignal[];
  suggestion: string;
  caveat: string;
}

export interface UndercurrentInput {
  issues: UndercurrentIssue[];
  members: UndercurrentMember[];
  stances: UndercurrentStance[];
  notifications: UndercurrentNotification[];
  reads: UndercurrentRead[];
  responses: UndercurrentResponse[];
}

function percent(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 100) : null;
}

/**
 * 透明的线下跟进线索：弃权取每位成员最后一次快速表态；
 * “未读未回应”仅指关键通知没有 notification_read 记录，且通知后没有公开回应。
 * 它不是逐条消息已读回执，更不能据此推断居民私下反对。
 */
export function buildUndercurrentRadar(input: UndercurrentInput): UndercurrentItem[] {
  const readSet = new Set(input.reads.map((row) => `${row.recipient_id}:${row.notification_id}`));
  const items: UndercurrentItem[] = [];

  for (const issue of input.issues) {
    const members = input.members.filter((row) => row.issue_id === issue.id);
    if (members.length === 0) continue;
    const memberById = new Map(members.map((row) => [row.user_id, row]));

    const latestStance = new Map<string, UndercurrentStance>();
    for (const stance of input.stances.filter((row) => row.issue_id === issue.id)) {
      const previous = latestStance.get(stance.user_id);
      if (!previous || stance.created_at > previous.created_at) latestStance.set(stance.user_id, stance);
    }
    const abstainedIds = new Set(
      [...latestStance.values()].filter((row) => row.stance === "abstain").map((row) => row.user_id)
    );

    const notifications = input.notifications.filter((row) => row.issue_id === issue.id);
    const responses = input.responses.filter((row) => row.issue_id === issue.id);
    const unreadByUser = new Map<string, number>();
    for (const notification of notifications) {
      if (readSet.has(`${notification.recipient_id}:${notification.id}`)) continue;
      const responded = responses.some(
        (row) => row.user_id === notification.recipient_id && row.created_at > notification.created_at
      );
      if (!responded) {
        unreadByUser.set(notification.recipient_id, (unreadByUser.get(notification.recipient_id) ?? 0) + 1);
      }
    }
    const unreadTotal = [...unreadByUser.values()].reduce((sum, count) => sum + count, 0);
    if (abstainedIds.size === 0 && unreadTotal === 0) continue;

    const signalIds = new Set<string>([...abstainedIds, ...unreadByUser.keys()]);
    const signals = [...signalIds].map((userId) => {
      const member = memberById.get(userId);
      return {
        user_id: userId,
        display_name: member?.display_name ?? "议题成员",
        stakeholder_type: member?.stakeholder_type ?? "相关方",
        abstained: abstainedIds.has(userId),
        unread_unanswered: unreadByUser.get(userId) ?? 0,
      };
    }).sort((a, b) => Number(b.abstained) - Number(a.abstained) || b.unread_unanswered - a.unread_unanswered);

    const abstainNames = signals.filter((row) => row.abstained).map((row) => row.display_name);
    const lowFloor = signals.some((row) => /(低层|一楼|1楼|二层|二楼|2楼)/.test(row.stakeholder_type));
    const advice: string[] = [];
    if (abstainedIds.size > 0) {
      advice.push(
        `可先私下走访${abstainNames.slice(0, 3).join("、")}${abstainNames.length > 3 ? "等居民" : ""}，${lowFloor ? "带点水果到家里坐坐，" : ""}先听他们最担心哪项后续影响，不急着劝服或要求改票。`
      );
    }
    if (unreadTotal > 0) {
      advice.push("对关键通知后仍未读、未回应的成员，可电话或上门确认是否收到信息，并给不方便线上表达的人留一个私下说话的机会。");
    }
    const closedWithConsensus = issue.closure_type === "closed_with_consensus";
    if (closedWithConsensus) {
      advice.unshift("方案虽已在系统里通过，线下仍值得再听一圈；不要把弃权或未回应直接当成反对。 ");
    }

    items.push({
      issue_id: issue.id,
      issue_title: issue.title,
      current_stage: issue.current_stage,
      closed_with_consensus: closedWithConsensus,
      quick_stance_count: latestStance.size,
      abstain_count: abstainedIds.size,
      abstain_rate: percent(abstainedIds.size, latestStance.size),
      notification_target_count: notifications.length,
      unread_unanswered_count: unreadTotal,
      unread_unanswered_rate: percent(unreadTotal, notifications.length),
      notification_window_days: 14,
      members: signals.slice(0, 12),
      suggestion: advice.join(""),
      caveat: "以上只是基于弃权、关键通知已读记录和公开回应的线下工作线索，不是情绪识别，也不代表居民私下反对。",
    });
  }

  return items.sort(
    (a, b) =>
      Number(b.closed_with_consensus) - Number(a.closed_with_consensus) ||
      b.abstain_count + b.unread_unanswered_count - (a.abstain_count + a.unread_unanswered_count)
  );
}
