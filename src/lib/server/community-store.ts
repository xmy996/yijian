import type { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID, communityName } from "@/lib/community";
import type { CommunitySettings } from "@/lib/community-settings";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 多社区租户隔离（简化版）：
 * 为避免额外建表阻塞上线，复用 audit_logs 存储“用户所属社区”和“议题所属社区”。
 * - 用户：最新一条 action=community_selected、actor_id=用户 的记录决定其社区（默认阳光花园）。
 * - 议题：action=issue_community、target_id=议题 的记录决定其社区；缺省时回落到发起人社区。
 * 所有分配都服务端读写，前端不可伪造，保证“各回各家”。
 */
export async function getUserCommunity(admin: Admin, userId: string): Promise<string> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "community_selected")
    .eq("actor_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const communityId = (data?.metadata as Record<string, unknown> | null)?.community_id;
  return typeof communityId === "string" && communityId ? communityId : DEFAULT_COMMUNITY_ID;
}

export async function setUserCommunity(admin: Admin, userId: string, communityId: string) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: userId,
    action: "community_selected",
    target_type: "user",
    target_id: userId,
    metadata: { community_id: communityId },
  });
  if (error) throw error;
}

export async function setIssueCommunity(admin: Admin, issueId: string, actorId: string, communityId: string) {
  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "issue_community",
    target_type: "issue",
    target_id: issueId,
    metadata: { community_id: communityId },
  });
}

/** 批量读取议题的显式社区归属 */
export async function getIssueCommunityMap(admin: Admin, issueIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (issueIds.length === 0) return map;
  const { data } = await admin
    .from("audit_logs")
    .select("target_id, metadata")
    .eq("action", "issue_community")
    .in("target_id", issueIds);
  for (const row of data ?? []) {
    const communityId = (row.metadata as Record<string, unknown> | null)?.community_id;
    if (typeof communityId === "string" && communityId) map.set(row.target_id as string, communityId);
  }
  return map;
}

/**
 * 计算议题归属社区：以创建时写入的显式分配为准；历史遗留（无分配）议题固定归默认社区，
 * 不跟随发起人后续切换社区而“搬走”，保证隔离稳定。
 */
export function resolveIssueCommunity(issueId: string, issueCommunityMap: Map<string, string>): string {
  return issueCommunityMap.get(issueId) ?? DEFAULT_COMMUNITY_ID;
}

/**
 * 议题级 AI 调用应使用“议题所属社区”的模型配置（BYOK）。
 * 优先取议题显式归属；未设置时回落到当前用户所属社区，保证一定能解析到一个社区。
 */
export async function resolveCommunityForIssue(
  admin: Admin,
  issueId: string,
  userId: string
): Promise<string> {
  const map = await getIssueCommunityMap(admin, [issueId]);
  const explicit = map.get(issueId);
  if (explicit) return explicit;
  return getUserCommunity(admin, userId);
}

export interface CommunityProfile {
  description: string;
  tags: string[];
  updated_at: string | null;
}

const EMPTY_PROFILE: CommunityProfile = { description: "", tags: [], updated_at: null };

/**
 * 社区名片（Community DNA）：描述本小区的现实条件与人群特征。
 * 为不新增表，复用 audit_logs：最新一条 action=community_profile_updated 且 metadata.community_id 匹配的记录为准。
 */
export async function getCommunityProfile(admin: Admin, communityId: string): Promise<CommunityProfile> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", "community_profile_updated")
    .order("created_at", { ascending: false })
    .limit(50);
  for (const row of data ?? []) {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    if (metadata.community_id !== communityId) continue;
    return {
      description: typeof metadata.description === "string" ? metadata.description : "",
      tags: Array.isArray(metadata.tags)
        ? metadata.tags.filter((tag): tag is string => typeof tag === "string")
        : [],
      updated_at: (row.created_at as string) ?? null,
    };
  }
  return EMPTY_PROFILE;
}

export async function setCommunityProfile(
  admin: Admin,
  communityId: string,
  actorId: string,
  input: { description: string; tags: string[] }
) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "community_profile_updated",
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, description: input.description, tags: input.tags },
  });
  if (error) throw error;
}

/**
 * 社区基础信息（管理员在【系统设置 - 社区基础信息】里填写）：
 * 小区名称、全国省市区、街道/社区名、楼栋配置。
 * 同样复用 audit_logs：最新一条 action=community_settings_updated 且 community_id 匹配的记录为准。
 */
export async function getCommunitySettings(
  admin: Admin,
  communityId: string
): Promise<CommunitySettings> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", "community_settings_updated")
    .order("created_at", { ascending: false })
    .limit(50);
  for (const row of data ?? []) {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    if (metadata.community_id !== communityId) continue;
    const str = (key: string): string | null =>
      typeof metadata[key] === "string" && (metadata[key] as string).trim() ? (metadata[key] as string).trim() : null;
    return {
      name: str("name"),
      province: str("province"),
      city: str("city"),
      district: str("district"),
      street: str("street"),
      community_label: str("community_label"),
      buildings: Array.isArray(metadata.buildings)
        ? (metadata.buildings as unknown[]).filter((item): item is string => typeof item === "string")
        : [],
      require_photo_evidence: metadata.require_photo_evidence === true,
      updated_at: (row.created_at as string) ?? null,
    };
  }
  return {
    name: null,
    province: null,
    city: null,
    district: null,
    street: null,
    community_label: null,
    buildings: [],
    require_photo_evidence: false,
    updated_at: null,
  };
}

export async function setCommunitySettings(
  admin: Admin,
  communityId: string,
  actorId: string,
  input: {
    name: string;
    province: string;
    city: string;
    district: string;
    street: string;
    community_label: string;
    buildings: string[];
    require_photo_evidence: boolean;
  }
) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "community_settings_updated",
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, ...input },
  });
  if (error) throw error;
}

/** 社区展示名：管理员配置的名称优先，否则回退到内置社区名。 */
export async function resolveCommunityName(admin: Admin, communityId: string): Promise<string> {
  const settings = await getCommunitySettings(admin, communityId);
  return settings.name || communityName(communityId);
}

