/**
 * 个人头像（捏脸 2.0）配置。
 * 纯枚举组合，不存图片、不做上传，保证移动端加载轻、没有隐私风险。
 *
 * 维度：脸型 / 肤色 / 发型 / 眼型 / 眼镜 / 胡须 / 服装 / 头饰 / 道具 / 佩戴物 / 背景。
 * 全部由 SVG 组件化渲染（见 components/avatar.tsx），同一套坐标即可自由组合。
 *
 * 持久化复用 audit_logs：每条 action=avatar_updated 的记录保存最新一次选择。
 * 旧版本（base/hair/bg 或 accessory 六字段）会自动迁移，历史用户不丢形象。
 */

export type AvatarFace = "round" | "square" | "oval";
export type AvatarSkin = "fair" | "wheat" | "tan" | "deep";
export type AvatarHairstyle = "short" | "long" | "curly" | "receding" | "bun" | "twintail" | "bald";
export type AvatarExpression = "happy" | "serious" | "neutral";
export type AvatarEyewear = "none" | "glasses" | "reading_glasses" | "sunglasses" | "black_frame";
export type AvatarFacialHair = "none" | "mustache" | "white_beard";
export type AvatarOutfit = "tshirt" | "shirt" | "taichi" | "red_vest" | "suit" | "security";
export type AvatarHeadwear = "none" | "cap" | "helmet";
export type AvatarProp = "none" | "fan" | "cart" | "leash" | "thermos";
export type AvatarWorn = "none" | "armband" | "badge" | "earbuds";
export type AvatarBg = "orange" | "teal" | "sky" | "rose" | "sand" | "mint" | "dusk" | "plum";

export interface AvatarConfig {
  face: AvatarFace;
  hairstyle: AvatarHairstyle;
  skin: AvatarSkin;
  expression: AvatarExpression;
  eyewear: AvatarEyewear;
  facial_hair: AvatarFacialHair;
  outfit: AvatarOutfit;
  headwear: AvatarHeadwear;
  prop: AvatarProp;
  worn: AvatarWorn;
  bg: AvatarBg;
}

export const AVATAR_FACE_OPTIONS = [
  { value: "round", label: "圆脸", hint: "亲切、有福气" },
  { value: "square", label: "方脸", hint: "沉稳、有主见" },
  { value: "oval", label: "瓜子脸", hint: "清秀、百搭" },
] as const satisfies ReadonlyArray<{ value: AvatarFace; label: string; hint: string }>;

export const AVATAR_SKIN_OPTIONS = [
  { value: "fair", label: "白皙", color: "#f8ddc8", shade: "#eabfa2" },
  { value: "wheat", label: "健康", color: "#efc49e", shade: "#d9a276" },
  { value: "tan", label: "古铜", color: "#c98f63", shade: "#a87047" },
  { value: "deep", label: "深色", color: "#8d5a3b", shade: "#6f4229" },
] as const satisfies ReadonlyArray<{ value: AvatarSkin; label: string; color: string; shade: string }>;

export const AVATAR_HAIRSTYLE_OPTIONS = [
  { value: "short", label: "短发", hint: "利落日常" },
  { value: "long", label: "长发", hint: "温柔随性" },
  { value: "curly", label: "卷发", hint: "活泼有型" },
  { value: "receding", label: "地中海", hint: "资深前辈" },
  { value: "bun", label: "盘发", hint: "干净利索" },
  { value: "twintail", label: "双马尾", hint: "元气满满" },
  { value: "bald", label: "光头", hint: "清爽省事" },
] as const satisfies ReadonlyArray<{ value: AvatarHairstyle; label: string; hint: string }>;

export const AVATAR_EXPRESSION_OPTIONS = [
  { value: "happy", label: "开心眼", hint: "眼带笑意" },
  { value: "serious", label: "严肃眼", hint: "认真在想" },
  { value: "neutral", label: "普通眼", hint: "平静倾听" },
] as const satisfies ReadonlyArray<{ value: AvatarExpression; label: string; hint: string }>;

export const AVATAR_EYEWEAR_OPTIONS = [
  { value: "none", label: "不戴", hint: "素净" },
  { value: "glasses", label: "细框镜", hint: "斯文" },
  { value: "black_frame", label: "黑框镜", hint: "年轻态" },
  { value: "reading_glasses", label: "老花镜", hint: "看得仔细" },
  { value: "sunglasses", label: "墨镜", hint: "有点酷" },
] as const satisfies ReadonlyArray<{ value: AvatarEyewear; label: string; hint: string }>;

export const AVATAR_FACIAL_HAIR_OPTIONS = [
  { value: "none", label: "没有", hint: "干净" },
  { value: "mustache", label: "八字胡", hint: "有派头" },
  { value: "white_beard", label: "白胡子", hint: "德高望重" },
] as const satisfies ReadonlyArray<{ value: AvatarFacialHair; label: string; hint: string }>;

export const AVATAR_OUTFIT_OPTIONS = [
  { value: "tshirt", label: "T恤", hint: "日常休闲" },
  { value: "shirt", label: "衬衫", hint: "精神利落" },
  { value: "taichi", label: "太极服", hint: "晨练标配" },
  { value: "red_vest", label: "红马甲", hint: "居委会" },
  { value: "suit", label: "物业西装", hint: "专业服务" },
  { value: "security", label: "保安制服", hint: "守护家园" },
] as const satisfies ReadonlyArray<{ value: AvatarOutfit; label: string; hint: string }>;

export const AVATAR_HEADWEAR_OPTIONS = [
  { value: "none", label: "不戴", hint: "清爽" },
  { value: "cap", label: "鸭舌帽", hint: "年轻休闲" },
  { value: "helmet", label: "安全帽", hint: "跑现场" },
] as const satisfies ReadonlyArray<{ value: AvatarHeadwear; label: string; hint: string }>;

export const AVATAR_PROP_OPTIONS = [
  { value: "none", label: "不带", hint: "轻装" },
  { value: "fan", label: "蒲扇", hint: "纳凉唠嗑" },
  { value: "cart", label: "买菜车", hint: "生活气" },
  { value: "leash", label: "遛狗绳", hint: "铲屎官" },
  { value: "thermos", label: "保温杯", hint: "养生局" },
] as const satisfies ReadonlyArray<{ value: AvatarProp; label: string; hint: string }>;

export const AVATAR_WORN_OPTIONS = [
  { value: "none", label: "不戴", hint: "素净" },
  { value: "armband", label: "红袖标", hint: "志愿服务" },
  { value: "badge", label: "工牌挂绳", hint: "在岗在位" },
  { value: "earbuds", label: "蓝牙耳机", hint: "随时在线" },
] as const satisfies ReadonlyArray<{ value: AvatarWorn; label: string; hint: string }>;

export const AVATAR_BG_OPTIONS = [
  { value: "orange", label: "暖阳橙", from: "#ffe9cf", to: "#ffd0a1", ring: "#fdba74", glow: "#fff7ed" },
  { value: "teal", label: "青竹绿", from: "#d8f5ee", to: "#a9e7da", ring: "#5eead4", glow: "#f0fdfa" },
  { value: "sky", label: "晴空蓝", from: "#dcefff", to: "#b4dcff", ring: "#7dd3fc", glow: "#f0f9ff" },
  { value: "rose", label: "晚霞粉", from: "#ffe3e8", to: "#ffc3cd", ring: "#fda4af", glow: "#fff1f2" },
  { value: "sand", label: "米砂黄", from: "#f6ecd8", to: "#ead7b4", ring: "#d6b98c", glow: "#fdf8ee" },
  { value: "mint", label: "薄荷青", from: "#e2f8e9", to: "#c1efd3", ring: "#86efac", glow: "#f0fdf4" },
  { value: "dusk", label: "暮色紫", from: "#e8e2fb", to: "#cfc3f7", ring: "#a78bfa", glow: "#f5f3ff" },
  { value: "plum", label: "青梅酒", from: "#f6e3ee", to: "#eec3dc", ring: "#dc9dbd", glow: "#fdf2f8" },
] as const satisfies ReadonlyArray<{
  value: AvatarBg;
  label: string;
  from: string;
  to: string;
  ring: string;
  glow: string;
}>;

const FACES = AVATAR_FACE_OPTIONS.map((item) => item.value);
const HAIRSTYLES = AVATAR_HAIRSTYLE_OPTIONS.map((item) => item.value);
const SKINS = AVATAR_SKIN_OPTIONS.map((item) => item.value);
const EXPRESSIONS = AVATAR_EXPRESSION_OPTIONS.map((item) => item.value);
const EYEWEAR = AVATAR_EYEWEAR_OPTIONS.map((item) => item.value);
const FACIAL_HAIR = AVATAR_FACIAL_HAIR_OPTIONS.map((item) => item.value);
const OUTFITS = AVATAR_OUTFIT_OPTIONS.map((item) => item.value);
const HEADWEAR = AVATAR_HEADWEAR_OPTIONS.map((item) => item.value);
const PROPS = AVATAR_PROP_OPTIONS.map((item) => item.value);
const WORN = AVATAR_WORN_OPTIONS.map((item) => item.value);
const BGS = AVATAR_BG_OPTIONS.map((item) => item.value);

export const DEFAULT_AVATAR: AvatarConfig = {
  face: "oval",
  hairstyle: "short",
  skin: "wheat",
  expression: "neutral",
  eyewear: "none",
  facial_hair: "none",
  outfit: "tshirt",
  headwear: "none",
  prop: "none",
  worn: "none",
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
    eyewear: "reading_glasses",
    facial_hair: "none",
    outfit: "taichi",
    headwear: "none",
    prop: "thermos",
    worn: "none",
  },
  youth: {
    face: "oval",
    hairstyle: "short",
    skin: "fair",
    expression: "happy",
    eyewear: "glasses",
    facial_hair: "none",
    outfit: "tshirt",
    headwear: "cap",
    prop: "none",
    worn: "earbuds",
  },
  worker: {
    face: "square",
    hairstyle: "short",
    skin: "tan",
    expression: "serious",
    eyewear: "none",
    facial_hair: "none",
    outfit: "security",
    headwear: "helmet",
    prop: "none",
    worn: "badge",
  },
  committee: {
    face: "square",
    hairstyle: "short",
    skin: "wheat",
    expression: "neutral",
    eyewear: "none",
    facial_hair: "none",
    outfit: "red_vest",
    headwear: "none",
    prop: "fan",
    worn: "armband",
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

/** 第一代六字段头像（accessory）迁移到 2.0 结构。 */
function migrateV1(raw: Record<string, unknown>): Partial<AvatarConfig> {
  const accessory = typeof raw.accessory === "string" ? raw.accessory : "none";
  const patch: Partial<AvatarConfig> = {};
  if (accessory === "glasses") patch.eyewear = "glasses";
  if (accessory === "reading_glasses") patch.eyewear = "reading_glasses";
  if (accessory === "helmet") patch.headwear = "helmet";
  if (accessory === "red_vest") {
    patch.outfit = "red_vest";
    patch.worn = "armband";
  }
  return patch;
}

/** 宽松解析：读取历史记录时兼容旧格式，非法值回落到默认 */
export function normalizeAvatar(value: unknown): AvatarConfig {
  if (!value || typeof value !== "object") return DEFAULT_AVATAR;
  const raw = value as Record<string, unknown>;
  // 旧格式没有 face 字段，但有 base
  if (!("face" in raw) && typeof raw.base === "string") {
    return migrateLegacy(raw);
  }
  const legacyPatch = "eyewear" in raw ? {} : migrateV1(raw);
  return {
    face: includes(FACES, raw.face) ? raw.face : DEFAULT_AVATAR.face,
    hairstyle: includes(HAIRSTYLES, raw.hairstyle) ? raw.hairstyle : DEFAULT_AVATAR.hairstyle,
    skin: includes(SKINS, raw.skin) ? raw.skin : DEFAULT_AVATAR.skin,
    expression: includes(EXPRESSIONS, raw.expression) ? raw.expression : DEFAULT_AVATAR.expression,
    eyewear: includes(EYEWEAR, raw.eyewear)
      ? raw.eyewear
      : (legacyPatch.eyewear ?? DEFAULT_AVATAR.eyewear),
    facial_hair: includes(FACIAL_HAIR, raw.facial_hair) ? raw.facial_hair : DEFAULT_AVATAR.facial_hair,
    outfit: includes(OUTFITS, raw.outfit) ? raw.outfit : (legacyPatch.outfit ?? DEFAULT_AVATAR.outfit),
    headwear: includes(HEADWEAR, raw.headwear)
      ? raw.headwear
      : (legacyPatch.headwear ?? DEFAULT_AVATAR.headwear),
    prop: includes(PROPS, raw.prop) ? raw.prop : DEFAULT_AVATAR.prop,
    worn: includes(WORN, raw.worn) ? raw.worn : (legacyPatch.worn ?? DEFAULT_AVATAR.worn),
    bg: includes(BGS, raw.bg) ? raw.bg : DEFAULT_AVATAR.bg,
  };
}

/** 保存接口校验：十一个字段都必须是允许的枚举值 */
export function isValidAvatarInput(value: unknown): value is AvatarConfig {
  if (!value || typeof value !== "object") return false;
  const raw = value as Record<string, unknown>;
  return (
    includes(FACES, raw.face) &&
    includes(HAIRSTYLES, raw.hairstyle) &&
    includes(SKINS, raw.skin) &&
    includes(EXPRESSIONS, raw.expression) &&
    includes(EYEWEAR, raw.eyewear) &&
    includes(FACIAL_HAIR, raw.facial_hair) &&
    includes(OUTFITS, raw.outfit) &&
    includes(HEADWEAR, raw.headwear) &&
    includes(PROPS, raw.prop) &&
    includes(WORN, raw.worn) &&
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
    eyewear: EYEWEAR[Math.floor(value / 47) % EYEWEAR.length],
    facial_hair: FACIAL_HAIR[Math.floor(value / 61) % FACIAL_HAIR.length],
    outfit: OUTFITS[Math.floor(value / 17) % OUTFITS.length],
    headwear: HEADWEAR[Math.floor(value / 37) % HEADWEAR.length],
    prop: PROPS[Math.floor(value / 23) % PROPS.length],
    worn: WORN[Math.floor(value / 43) % WORN.length],
    bg: BGS[Math.floor(value / 31) % BGS.length],
  };
}

/**
 * 官方身份覆盖服装与标识：居委会红马甲+红袖标，物业保安制服+安全帽。
 * 居民自行选的服装不会带官方标识，避免冒充。
 */
export function resolveAvatar(
  avatar: AvatarConfig | null | undefined,
  officialRole?: string | null
): AvatarConfig {
  const normalized = normalizeAvatar(avatar ?? DEFAULT_AVATAR);
  if (officialRole === "committee") {
    return { ...normalized, outfit: "red_vest", worn: "armband", headwear: "none" };
  }
  if (officialRole === "property_management") {
    return { ...normalized, outfit: "security", headwear: "helmet", worn: "badge" };
  }
  return normalized;
}

export function avatarLabel(config: AvatarConfig): string {
  const face = AVATAR_FACE_OPTIONS.find((item) => item.value === config.face)?.label ?? "圆脸";
  const hair = AVATAR_HAIRSTYLE_OPTIONS.find((item) => item.value === config.hairstyle)?.label ?? "短发";
  const expression = AVATAR_EXPRESSION_OPTIONS.find((item) => item.value === config.expression)?.label ?? "普通眼";
  return `${face}${hair}${expression}头像`;
}

export function skinColor(value: AvatarSkin): { base: string; shade: string } {
  const option = AVATAR_SKIN_OPTIONS.find((item) => item.value === value);
  return { base: option?.color ?? "#efc49e", shade: option?.shade ?? "#d9a276" };
}

/** 发色随肤色深浅变化，省去单独挑发色的步骤，又不会所有人一个色。 */
export function hairColor(value: AvatarSkin): { base: string; light: string } {
  const map: Record<AvatarSkin, { base: string; light: string }> = {
    fair: { base: "#5b4636", light: "#8a6a52" },
    wheat: { base: "#3b302a", light: "#5c4a3e" },
    tan: { base: "#2b241f", light: "#463a30" },
    deep: { base: "#1c1917", light: "#34302c" },
  };
  return map[value] ?? { base: "#3b302a", light: "#5c4a3e" };
}

export function bgColor(value: AvatarBg): {
  from: string;
  to: string;
  ring: string;
  glow: string;
} {
  const option = AVATAR_BG_OPTIONS.find((item) => item.value === value);
  return {
    from: option?.from ?? "#ffe9cf",
    to: option?.to ?? "#ffd0a1",
    ring: option?.ring ?? "#fdba74",
    glow: option?.glow ?? "#fff7ed",
  };
}
