/**
 * 个人头像（捏脸）配置：脸型 / 发型 / 肤色 / 表情 / 配饰 / 背景色。
 * 纯枚举组合，不存图片、不做上传，保证移动端加载轻、没有隐私风险。
 *
 * 持久化复用 audit_logs：每条 action=avatar_updated 的记录保存最新一次选择。
 * 旧版本只存 base/hair/bg，normalizeAvatar 会自动迁移成新结构，历史用户不丢头像。
 */

export type AvatarFace = "round" | "oval" | "square";
export type AvatarHairstyle = "short" | "long" | "bun" | "curly" | "bald";
export type AvatarSkin = "fair" | "wheat" | "tan" | "deep";
export type AvatarExpression = "happy" | "serious" | "neutral";
export type AvatarAccessory = "none" | "glasses" | "reading_glasses" | "helmet" | "red_vest";
export type AvatarBg = "orange" | "teal" | "sky" | "rose";

export interface AvatarConfig {
  face: AvatarFace;
  hairstyle: AvatarHairstyle;
  skin: AvatarSkin;
  expression: AvatarExpression;
  accessory: AvatarAccessory;
  bg: AvatarBg;
}

export const AVATAR_FACE_OPTIONS = [
  { value: "round", label: "圆脸", hint: "亲切、有福气" },
  { value: "oval", label: "鹅蛋脸", hint: "清秀、百搭" },
  { value: "square", label: "方脸", hint: "沉稳、有主见" },
] as const satisfies ReadonlyArray<{ value: AvatarFace; label: string; hint: string }>;

export const AVATAR_HAIRSTYLE_OPTIONS = [
  { value: "short", label: "短发", hint: "利落日常" },
  { value: "long", label: "长发", hint: "温柔随性" },
  { value: "bun", label: "盘发", hint: "干净利索" },
  { value: "curly", label: "卷发", hint: "活泼有型" },
  { value: "bald", label: "光头", hint: "清爽省事" },
] as const satisfies ReadonlyArray<{ value: AvatarHairstyle; label: string; hint: string }>;

export const AVATAR_SKIN_OPTIONS = [
  { value: "fair", label: "白皙", color: "#f7ddc9" },
  { value: "wheat", label: "小麦", color: "#ecc19c" },
  { value: "tan", label: "古铜", color: "#c88f63" },
  { value: "deep", label: "深棕", color: "#8d5a3b" },
] as const satisfies ReadonlyArray<{ value: AvatarSkin; label: string; color: string }>;

export const AVATAR_EXPRESSION_OPTIONS = [
  { value: "happy", label: "开心", hint: "眼带笑意" },
  { value: "serious", label: "严肃", hint: "认真在想" },
  { value: "neutral", label: "中立", hint: "平静倾听" },
] as const satisfies ReadonlyArray<{ value: AvatarExpression; label: string; hint: string }>;

export const AVATAR_ACCESSORY_OPTIONS = [
  { value: "none", label: "不戴", hint: "素净" },
  { value: "glasses", label: "眼镜", hint: "斯文" },
  { value: "reading_glasses", label: "老花镜", hint: "看得仔细" },
  { value: "helmet", label: "安全帽", hint: "跑现场" },
  { value: "red_vest", label: "红马甲", hint: "热心服务" },
] as const satisfies ReadonlyArray<{ value: AvatarAccessory; label: string; hint: string }>;

export const AVATAR_BG_OPTIONS = [
  { value: "orange", label: "暖橙", color: "#ffedd5", ring: "#fdba74" },
  { value: "teal", label: "青绿", color: "#ccfbf1", ring: "#5eead4" },
  { value: "sky", label: "天蓝", color: "#e0f2fe", ring: "#7dd3fc" },
  { value: "rose", label: "浅粉", color: "#ffe4e6", ring: "#fda4af" },
] as const satisfies ReadonlyArray<{ value: AvatarBg; label: string; color: string; ring: string }>;

const FACES = AVATAR_FACE_OPTIONS.map((item) => item.value);
const HAIRSTYLES = AVATAR_HAIRSTYLE_OPTIONS.map((item) => item.value);
const SKINS = AVATAR_SKIN_OPTIONS.map((item) => item.value);
const EXPRESSIONS = AVATAR_EXPRESSION_OPTIONS.map((item) => item.value);
const ACCESSORIES = AVATAR_ACCESSORY_OPTIONS.map((item) => item.value);
const BGS = AVATAR_BG_OPTIONS.map((item) => item.value);

export const DEFAULT_AVATAR: AvatarConfig = {
  face: "oval",
  hairstyle: "short",
  skin: "wheat",
  expression: "neutral",
  accessory: "none",
  bg: "orange",
};

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/** 旧版三字段头像（base/hair/bg）迁移到新结构，保留旧用户已选形象。 */
const LEGACY_BASE_MAP: Record<string, Omit<AvatarConfig, "bg">> = {
  elder: {
    face: "oval",
    hairstyle: "bun",
    skin: "wheat",
    expression: "neutral",
    accessory: "reading_glasses",
  },
  youth: {
    face: "oval",
    hairstyle: "short",
    skin: "fair",
    expression: "happy",
    accessory: "glasses",
  },
  worker: {
    face: "square",
    hairstyle: "short",
    skin: "tan",
    expression: "serious",
    accessory: "helmet",
  },
  committee: {
    face: "square",
    hairstyle: "short",
    skin: "wheat",
    expression: "neutral",
    accessory: "red_vest",
  },
};

function migrateLegacy(raw: Record<string, unknown>): AvatarConfig {
  const base = typeof raw.base === "string" ? raw.base : "";
  const mapped = LEGACY_BASE_MAP[base] ?? LEGACY_BASE_MAP.youth;
  return {
    ...mapped,
    bg: includes(BGS, raw.bg) ? raw.bg : DEFAULT_AVATAR.bg,
  };
}

/** 宽松解析：读取历史记录时兼容旧格式，非法值回落到默认 */
export function normalizeAvatar(value: unknown): AvatarConfig {
  if (!value || typeof value !== "object") return DEFAULT_AVATAR;
  const raw = value as Record<string, unknown>;
  // 旧格式没有 face 字段，但有 base
  if (!("face" in raw) && typeof raw.base === "string") {
    return migrateLegacy(raw);
  }
  return {
    face: includes(FACES, raw.face) ? raw.face : DEFAULT_AVATAR.face,
    hairstyle: includes(HAIRSTYLES, raw.hairstyle) ? raw.hairstyle : DEFAULT_AVATAR.hairstyle,
    skin: includes(SKINS, raw.skin) ? raw.skin : DEFAULT_AVATAR.skin,
    expression: includes(EXPRESSIONS, raw.expression) ? raw.expression : DEFAULT_AVATAR.expression,
    accessory: includes(ACCESSORIES, raw.accessory) ? raw.accessory : DEFAULT_AVATAR.accessory,
    bg: includes(BGS, raw.bg) ? raw.bg : DEFAULT_AVATAR.bg,
  };
}

/** 保存接口校验：六个字段都必须是允许的枚举值 */
export function isValidAvatarInput(value: unknown): value is AvatarConfig {
  if (!value || typeof value !== "object") return false;
  const raw = value as Record<string, unknown>;
  return (
    includes(FACES, raw.face) &&
    includes(HAIRSTYLES, raw.hairstyle) &&
    includes(SKINS, raw.skin) &&
    includes(EXPRESSIONS, raw.expression) &&
    includes(ACCESSORIES, raw.accessory) &&
    includes(BGS, raw.bg)
  );
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 没有设置过头像时，用 user id 稳定地生成一个，避免所有人长得一样 */
export function avatarFromSeed(seed: string): AvatarConfig {
  const value = hashSeed(seed);
  return {
    face: FACES[value % FACES.length],
    hairstyle: HAIRSTYLES[Math.floor(value / 7) % HAIRSTYLES.length],
    skin: SKINS[Math.floor(value / 13) % SKINS.length],
    expression: EXPRESSIONS[Math.floor(value / 29) % EXPRESSIONS.length],
    accessory: ACCESSORIES[Math.floor(value / 47) % ACCESSORIES.length],
    bg: BGS[Math.floor(value / 31) % BGS.length],
  };
}

/**
 * 官方身份覆盖配饰：居委会用红马甲、物业用安全帽。
 * 居民自行选的配饰不会带官方红色标识，避免冒充。
 */
export function officialAccessory(officialRole: string | null | undefined): AvatarAccessory | null {
  if (officialRole === "committee") return "red_vest";
  if (officialRole === "property_management") return "helmet";
  return null;
}

export function resolveAvatar(
  avatar: AvatarConfig | null | undefined,
  officialRole?: string | null
): AvatarConfig {
  const normalized = normalizeAvatar(avatar ?? DEFAULT_AVATAR);
  const accessory = officialAccessory(officialRole);
  return accessory ? { ...normalized, accessory } : normalized;
}

export function avatarLabel(config: AvatarConfig): string {
  const face = AVATAR_FACE_OPTIONS.find((item) => item.value === config.face)?.label ?? "圆脸";
  const hair = AVATAR_HAIRSTYLE_OPTIONS.find((item) => item.value === config.hairstyle)?.label ?? "短发";
  const expression = AVATAR_EXPRESSION_OPTIONS.find((item) => item.value === config.expression)?.label ?? "中立";
  return `${face}${hair}${expression}头像`;
}

export function skinColor(value: AvatarSkin): string {
  return AVATAR_SKIN_OPTIONS.find((item) => item.value === value)?.color ?? "#ecc19c";
}

/** 发色随肤色深浅变化，省去单独挑发色的步骤，又不会所有人一个色。 */
export function hairColor(value: AvatarSkin): string {
  const map: Record<AvatarSkin, string> = {
    fair: "#5b4636",
    wheat: "#3b302a",
    tan: "#2b241f",
    deep: "#1c1917",
  };
  return map[value] ?? "#3b302a";
}

export function bgColor(value: AvatarBg): { color: string; ring: string } {
  const option = AVATAR_BG_OPTIONS.find((item) => item.value === value);
  return { color: option?.color ?? "#ffedd5", ring: option?.ring ?? "#fdba74" };
}
