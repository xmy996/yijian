/**
 * 社区基础信息的纯数据与校验（客户端安全、可单测）。
 * 真实存储复用 audit_logs（action=community_settings_updated），不新增数据表。
 */

export interface CommunitySettings {
  /** 小区名称（管理员可改；为空时回退到 communityName(id)） */
  name: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  /** 街道 / 乡镇 */
  street: string | null;
  /** 社区（村委会 / 居委会）名称 */
  community_label: string | null;
  /** 楼栋配置清单；为空时回退到默认楼栋 */
  buildings: string[];
  /** 第五十八阶段：公共维修严苛模式——必须先发现场照片才能发布立场卡 */
  require_photo_evidence: boolean;
  updated_at: string | null;
}

export const EMPTY_COMMUNITY_SETTINGS: CommunitySettings = {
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

export interface CommunitySettingsInput {
  name?: unknown;
  province?: unknown;
  city?: unknown;
  district?: unknown;
  street?: unknown;
  community_label?: unknown;
  buildings?: unknown;
  require_photo_evidence?: unknown;
}

export interface NormalizedCommunitySettings {
  name: string;
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  buildings: string[];
  require_photo_evidence: boolean;
}

export type CommunitySettingsValidation =
  | { ok: true; value: NormalizedCommunitySettings }
  | { ok: false; message: string };

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

/** 校验并归一化表单输入。字段均可为空；楼栋做去重与长度限制。 */
export function normalizeCommunitySettingsInput(raw: CommunitySettingsInput): CommunitySettingsValidation {
  const name = cleanText(raw.name, 40);
  const province = cleanText(raw.province, 30);
  const city = cleanText(raw.city, 30);
  const district = cleanText(raw.district, 30);
  const street = cleanText(raw.street, 30);
  const communityLabel = cleanText(raw.community_label, 30);

  if (name && name.length < 2) {
    return { ok: false, message: "小区名称至少 2 个字。" };
  }

  let buildings: string[] = [];
  if (raw.buildings !== undefined) {
    if (!Array.isArray(raw.buildings)) {
      return { ok: false, message: "楼栋配置格式不正确。" };
    }
    const cleaned = raw.buildings
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.length <= 20);
    const unique = [...new Set(cleaned)];
    if (unique.length > 60) {
      return { ok: false, message: "楼栋最多配置 60 个。" };
    }
    buildings = unique;
  }

  return {
    ok: true,
    value: {
      name,
      province,
      city,
      district,
      street,
      community_label: communityLabel,
      buildings,
      require_photo_evidence: raw.require_photo_evidence === true,
    },
  };
}

/** 把省市区街道拼成一个可读地址（用于治理台预览与导出） */
export function formatRegionAddress(settings: {
  province?: string | null;
  city?: string | null;
  district?: string | null;
  street?: string | null;
  community_label?: string | null;
}): string {
  return [settings.province, settings.city, settings.district, settings.street, settings.community_label]
    .filter((item): item is string => Boolean(item && item.trim()))
    .join(" ");
}

/**
 * 居民手动录入的定位字段（浏览器无法把经纬度转成街道/社区/小区，必须手填）。
 * 省 / 市 / 区 走真实级联；街道 / 社区 / 小区 为文本输入；楼栋选填。
 */
export interface UserLocationFields {
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  community_name: string;
  building: string;
}

export interface UserLocationInput {
  province?: unknown;
  city?: unknown;
  district?: unknown;
  street?: unknown;
  community_label?: unknown;
  community_name?: unknown;
  building?: unknown;
}

export type UserLocationValidation =
  | { ok: true; value: UserLocationFields }
  | { ok: false; message: string };

/** 校验并归一化居民定位：小区名必填且 ≥2 字；其余层级选填但会参与地址拼接。 */
export function normalizeUserLocationInput(raw: UserLocationInput): UserLocationValidation {
  const province = cleanText(raw.province, 30);
  const city = cleanText(raw.city, 30);
  const district = cleanText(raw.district, 30);
  const street = cleanText(raw.street, 30);
  const communityLabel = cleanText(raw.community_label, 30);
  const communityName = cleanText(raw.community_name, 40);
  const building = cleanText(raw.building, 20);

  if (!communityName) return { ok: false, message: "请填写您所在的小区名称。" };
  if (communityName.length < 2) return { ok: false, message: "小区名称至少 2 个字。" };

  return {
    ok: true,
    value: {
      province,
      city,
      district,
      street,
      community_label: communityLabel,
      community_name: communityName,
      building,
    },
  };
}

/** 完整地址：省 市 区 街道 社区 小区，空值跳过；楼栋追加在末尾。 */
export function formatUserLocationAddress(fields: {
  province?: string | null;
  city?: string | null;
  district?: string | null;
  street?: string | null;
  community_label?: string | null;
  community_name?: string | null;
  building?: string | null;
}): string {
  const base = [
    fields.province,
    fields.city,
    fields.district,
    fields.street,
    fields.community_label,
    fields.community_name,
  ]
    .filter((item): item is string => Boolean(item && item.trim()))
    .join(" ");
  const building = typeof fields.building === "string" ? fields.building.trim() : "";
  return building ? `${base} ${building}` : base;
}

/** 短标签：小区 · 楼栋（楼栋可选）。 */
export function formatUserLocationShort(fields: {
  community_name?: string | null;
  building?: string | null;
}): string {
  const name = typeof fields.community_name === "string" ? fields.community_name.trim() : "";
  const building = typeof fields.building === "string" ? fields.building.trim() : "";
  if (!name) return building;
  return building ? `${name} · ${building}` : name;
}
