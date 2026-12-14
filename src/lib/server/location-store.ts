import type { createAdminClient } from "@/lib/supabase/admin";
import { communityName, createCustomCommunityId } from "@/lib/community";
import {
  formatUserLocationAddress,
  formatUserLocationShort,
  type UserLocationFields,
} from "@/lib/community-settings";
import {
  getCommunitySettings,
  getUserCommunity,
  setCommunitySettings,
  setUserCommunity,
} from "./community-store";
import { getUserBuilding, setUserBuilding } from "./grid-store";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 居民定位（不新增表，复用 audit_logs）：
 * - community_selected：用户所属小区 community_id（既有）
 * - user_building：用户绑定楼栋（既有）
 * - location_selected：居民手动录入的完整 6 层地址（本轮新增，metadata 含 province/city/district/street/community_label/community_name/building）
 * - community_settings_updated：社区的规范地址（管理员填写；居民新建小区时也会种子一条，使其可被检索）
 *
 * 展示优先级：居民自己录入的地址 > 社区配置 > 内置默认名。
 * 这样浏览器定位失败 / 没有逆地理编码时，居民手填的地址仍能完整、准确地展示。
 */

export interface ResolvedUserLocation {
  community_id: string;
  community_name: string;
  building: string;
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  /** user = 居民自己录入；settings = 社区配置；fallback = 内置默认 */
  source: "user" | "settings" | "fallback";
}

function strField(metadata: Record<string, unknown>, key: string): string {
  return typeof metadata[key] === "string" && metadata[key].trim()
    ? (metadata[key] as string).trim()
    : "";
}

/** 解析当前用户的完整定位（含 6 层地址），用于首页位置条与「我的」展示。 */
export async function getUserLocation(admin: Admin, userId: string): Promise<ResolvedUserLocation> {
  const communityId = await getUserCommunity(admin, userId);
  const building = await getUserBuilding(admin, userId);

  // 1) 居民最新一次手动录入的完整地址
  const { data: locRow } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "location_selected")
    .eq("actor_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const locMeta = (locRow?.metadata ?? {}) as Record<string, unknown>;
  const userCommunityName = strField(locMeta, "community_name");
  if (userCommunityName) {
    return {
      community_id: communityId,
      community_name: userCommunityName,
      building: strField(locMeta, "building") || building,
      province: strField(locMeta, "province"),
      city: strField(locMeta, "city"),
      district: strField(locMeta, "district"),
      street: strField(locMeta, "street"),
      community_label: strField(locMeta, "community_label"),
      source: "user",
    };
  }

  // 2) 社区配置（管理员在【系统设置 - 社区基础信息】填写）
  const settings = await getCommunitySettings(admin, communityId);
  const hasSettings = Boolean(
    settings.name ||
      settings.province ||
      settings.city ||
      settings.district ||
      settings.street ||
      settings.community_label
  );
  if (hasSettings) {
    return {
      community_id: communityId,
      community_name: settings.name || communityName(communityId),
      building,
      province: settings.province ?? "",
      city: settings.city ?? "",
      district: settings.district ?? "",
      street: settings.street ?? "",
      community_label: settings.community_label ?? "",
      source: settings.name ? "settings" : "fallback",
    };
  }

  // 3) 兜底：仅内置社区名
  return {
    community_id: communityId,
    community_name: communityName(communityId),
    building,
    province: "",
    city: "",
    district: "",
    street: "",
    community_label: "",
    source: "fallback",
  };
}

/** 首页 / 会话需要的地址展示字段（完整地址 + 短标签 + 回显用字段）。 */
export async function getUserLocationAddress(admin: Admin, userId: string) {
  const loc = await getUserLocation(admin, userId);
  const locationFull = formatUserLocationAddress(loc) || loc.community_name;
  const locationShort = formatUserLocationShort(loc) || loc.community_name;
  return {
    community_id: loc.community_id,
    community_name: loc.community_name,
    building: loc.building,
    location_full: locationFull,
    location_short: locationShort,
    location: {
      province: loc.province,
      city: loc.city,
      district: loc.district,
      street: loc.street,
      community_label: loc.community_label,
      community_name: loc.community_name,
      building: loc.building,
    },
  };
}

export interface CommunitySuggestion {
  community_id: string;
  community_name: string;
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  full_address: string;
  buildings: string[];
}

/**
 * 历史小区模糊联想：检索已有的同区县小区（来自 community_settings_updated）。
 * 没有结果时返回空数组，前端让用户直接手打，绝不编造。
 */
export async function suggestCommunities(
  admin: Admin,
  query: { province?: string; city?: string; district?: string; q?: string }
): Promise<CommunitySuggestion[]> {
  const q = (query.q ?? "").trim();
  const district = (query.district ?? "").trim();
  const city = (query.city ?? "").trim();
  const province = (query.province ?? "").trim();
  // 没有任何筛选条件时不返回，避免把全量小区倒给前端
  if (!q && !district) return [];

  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", "community_settings_updated")
    .order("created_at", { ascending: false })
    .limit(500);

  const seen = new Map<string, CommunitySuggestion>();
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const id = typeof meta.community_id === "string" ? meta.community_id : "";
    if (!id || seen.has(id)) continue;
    const name = strField(meta, "name");
    if (!name) continue;

    const rowProvince = strField(meta, "province");
    const rowCity = strField(meta, "city");
    const rowDistrict = strField(meta, "district");

    // 区县 / 城市 / 省份逐级收窄（用户选到哪层就匹配到哪层）
    if (district && rowDistrict !== district) continue;
    if (city && rowCity && rowCity !== city) continue;
    if (province && rowProvince && rowProvince !== province) continue;
    // 小区名模糊匹配
    if (q && !name.includes(q)) continue;

    const fields = {
      province: rowProvince,
      city: rowCity,
      district: rowDistrict,
      street: strField(meta, "street"),
      community_label: strField(meta, "community_label"),
      community_name: name,
      building: "",
    };
    seen.set(id, {
      community_id: id,
      community_name: name,
      province: rowProvince,
      city: rowCity,
      district: rowDistrict,
      street: fields.street,
      community_label: fields.community_label,
      full_address: formatUserLocationAddress(fields),
      buildings: Array.isArray(meta.buildings)
        ? (meta.buildings as unknown[]).filter((item): item is string => typeof item === "string")
        : [],
    });
    if (seen.size >= 12) break;
  }
  return [...seen.values()];
}

/**
 * 按省市区 + 小区名查找已有社区，让同一真实小区的居民收敛到同一个 community_id。
 * 同名但不同区县的小区不复用（避免异地冲突）。
 */
export async function findCommunityByAddress(
  admin: Admin,
  fields: { province: string; city: string; district: string; community_name: string }
): Promise<string | null> {
  const name = fields.community_name.trim();
  if (!name) return null;

  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "community_settings_updated")
    .order("created_at", { ascending: false })
    .limit(500);

  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (strField(meta, "name") !== name) continue;
    // 区县不一致时不复用（用户选了区县才校验）
    if (fields.district && strField(meta, "district") && strField(meta, "district") !== fields.district) continue;
    if (fields.city && strField(meta, "city") && strField(meta, "city") !== fields.city) continue;
    const id = typeof meta.community_id === "string" ? meta.community_id : "";
    if (id) return id;
  }
  return null;
}

/**
 * 保存居民定位：复用同地址社区或新建 custom 社区，写入完整地址，
 * 新建社区时种子一条 community_settings 使其可被其他居民检索到。
 */
export async function saveUserLocation(
  admin: Admin,
  userId: string,
  fields: UserLocationFields
): Promise<ResolvedUserLocation> {
  let communityId = await findCommunityByAddress(admin, fields);
  const isNewCommunity = !communityId;
  if (!communityId) {
    communityId = createCustomCommunityId(fields.community_name);
  }

  await setUserCommunity(admin, userId, communityId);
  if (fields.building) {
    await setUserBuilding(admin, userId, fields.building);
  }

  // 新建小区：把居民手填的地址沉淀为社区配置，后续同小区居民可被联想命中
  if (isNewCommunity) {
    await setCommunitySettings(admin, communityId, userId, {
      name: fields.community_name,
      province: fields.province,
      city: fields.city,
      district: fields.district,
      street: fields.street,
      community_label: fields.community_label,
      buildings: [],
      require_photo_evidence: false,
    });
  }

  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: "location_selected",
    target_type: "user",
    target_id: userId,
    metadata: {
      community_id: communityId,
      province: fields.province,
      city: fields.city,
      district: fields.district,
      street: fields.street,
      community_label: fields.community_label,
      community_name: fields.community_name,
      building: fields.building || null,
    },
  });

  return getUserLocation(admin, userId);
}
