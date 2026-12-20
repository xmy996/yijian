import type { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { logBelongsToCommunity } from "@/lib/community-isolation";
import { resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

export const DISTRESS_ACTION = "companion_distress_signal";

export interface CareCandidate {
  user_id: string;
  name: string;
  age_mode: string | null;
  days_inactive: number | null;
  distress_signals: number;
  reason: string;
  suggested_action: string;
  level: "urgent" | "watch";
}

export interface CareRadarResult {
  candidates: CareCandidate[];
  summary: {
    checked: number;
    inactive_seniors: number;
    distressed: number;
    total: number;
  };
  generated_at: string;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * 关怀雷达：只读真实行为，不读私聊内容。
 * - 长者模式 + 30 天未登录 + 30 天无公开发言
 * - 私域情绪信号（只记录是否触发，不记录原话）30 天内 ≥3 次
 */
export async function loadCareRadar(admin: Admin, communityId: string): Promise<CareRadarResult> {
  const { data: issueRows } = await admin.from("issues").select("id").limit(800);
  const issueIds = (issueRows ?? []).map((row) => row.id as string);
  const { data: memberRows } = issueIds.length
    ? await admin.from("issue_members").select("user_id, issue_id").in("issue_id", issueIds).limit(3000)
    : { data: [] as Array<{ user_id: string; issue_id: string }> };

  // 社区归属：只保留本社区议题的成员
  const { data: communityRows } = await admin
    .from("audit_logs")
    .select("target_id, metadata")
    .eq("action", "issue_community")
    .in("target_id", issueIds.length ? issueIds : ["00000000-0000-0000-0000-000000000000"])
    .limit(3000);
  const issueCommunity = new Map<string, string>();
  for (const row of communityRows ?? []) {
    const metadata = record(row.metadata);
    if (typeof metadata.community_id === "string") issueCommunity.set(row.target_id as string, metadata.community_id);
  }
  // 第七十阶段修复：历史遗留（无显式归属）只归默认社区，不能算作任意新社区的本地议题
  const localIssues = new Set(issueIds.filter((id) => resolveIssueCommunity(id, issueCommunity) === communityId));
  const userIds = [
    ...new Set((memberRows ?? []).filter((row) => localIssues.has(row.issue_id)).map((row) => row.user_id as string)),
  ];
  if (userIds.length === 0) {
    return {
      candidates: [],
      summary: { checked: 0, inactive_seniors: 0, distressed: 0, total: 0 },
      generated_at: new Date().toISOString(),
    };
  }

  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const localIssueIds = [...localIssues];
  const [{ data: profiles }, { data: recentMessages }, { data: distressRows }, usersResult] = await Promise.all([
    admin.from("profiles").select("id, display_name, age_mode, role").in("id", userIds),
    admin
      .from("room_messages")
      .select("sender_id")
      .in("sender_id", userIds)
      .in("issue_id", localIssueIds)
      .gte("created_at", since)
      .limit(2000),
    admin
      .from("audit_logs")
      .select("actor_id, metadata")
      .eq("action", DISTRESS_ACTION)
      .in("actor_id", userIds)
      .gte("created_at", since)
      .limit(1000),
    admin.auth.admin.listUsers({ page: 1, perPage: 200 }),
  ]);

  const activeUsers = new Set((recentMessages ?? []).map((row) => row.sender_id as string));
  const distressCount = new Map<string, number>();
  for (const row of distressRows ?? []) {
    const actor = row.actor_id as string | null;
    if (!actor) continue;
    // 情绪信号只统计本社区（或历史默认社区）内产生的记录
    if (!logBelongsToCommunity(row.metadata, communityId, DEFAULT_COMMUNITY_ID)) continue;
    distressCount.set(actor, (distressCount.get(actor) ?? 0) + 1);
  }
  const lastSeen = new Map<string, string | null>();
  for (const user of usersResult.data?.users ?? []) {
    lastSeen.set(user.id, user.last_sign_in_at ?? null);
  }

  const candidates: CareCandidate[] = [];
  let inactiveSeniors = 0;
  let distressed = 0;

  for (const profile of profiles ?? []) {
    const userId = profile.id as string;
    const name = (profile.display_name as string) ?? "一位邻居";
    const ageMode = (profile.age_mode as string | null) ?? null;
    const last = lastSeen.get(userId) ?? null;
    const daysInactive = last ? Math.max(0, Math.floor((Date.now() - new Date(last).getTime()) / 86400000)) : null;
    const signals = distressCount.get(userId) ?? 0;
    const silentSenior =
      ageMode === "senior" && !activeUsers.has(userId) && (daysInactive === null || daysInactive >= 30);
    const lonely = signals >= 3;

    if (silentSenior) {
      inactiveSeniors += 1;
      candidates.push({
        user_id: userId,
        name,
        age_mode: ageMode,
        days_inactive: daysInactive,
        distress_signals: signals,
        reason:
          daysInactive === null
            ? "长者模式用户，系统里没有近期登录记录，也未参与最近 30 天的议题。"
            : `长者模式用户，已 ${daysInactive} 天未登录，且最近 30 天没有公开发言。`,
        suggested_action: "建议居委会电话问候一次；若无人接听，安排两位邻居上门看看，不要单独承诺政策。",
        level: "urgent",
      });
      continue;
    }
    if (lonely) {
      distressed += 1;
      candidates.push({
        user_id: userId,
        name,
        age_mode: ageMode,
        days_inactive: daysInactive,
        distress_signals: signals,
        reason: `最近 30 天在私域议小伴里 ${signals} 次表达沮丧或孤立无援（只记录信号，未保存原话）。`,
        suggested_action: "建议先由熟悉的邻居私下一句问候，再由居委会跟进；不要在群里公开点名。",
        level: signals >= 5 ? "urgent" : "watch",
      });
    }
  }

  candidates.sort((a, b) => {
    if (a.level !== b.level) return a.level === "urgent" ? -1 : 1;
    return b.distress_signals - a.distress_signals || (b.days_inactive ?? 0) - (a.days_inactive ?? 0);
  });

  return {
    candidates: candidates.slice(0, 30),
    summary: { checked: userIds.length, inactive_seniors: inactiveSeniors, distressed, total: candidates.length },
    generated_at: new Date().toISOString(),
  };
}
