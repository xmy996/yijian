export interface CommunityOption {
  id: string;
  name: string;
}

/** 简化版多社区（SaaS）租户列表：真实产品应由后台配置，这里先内置几个示例社区。 */
export const COMMUNITIES: CommunityOption[] = [
  { id: "sunshine_garden", name: "阳光花园小区" },
  { id: "xingfu_li", name: "幸福里社区" },
  { id: "cuihu_yuan", name: "翠湖苑社区" },
];

export const DEFAULT_COMMUNITY_ID = COMMUNITIES[0].id;

/** 社区名片可选特征标签：描述本小区的现实条件，而不是评价好坏。 */
export const COMMUNITY_TAG_OPTIONS = [
  "老旧小区",
  "老年人多",
  "租户多",
  "无地下车库",
  "停车紧张",
  "宠物多",
  "公共空间不足",
  "维修基金有限",
] as const;

export function isCommunityId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (COMMUNITIES.some((community) => community.id === value) || /^custom:[a-z0-9]+:.+$/i.test(value))
  );
}

/** 新建社区使用自定义 ID，同时把显示名编码进 ID，避免为社区名录新增数据表。 */
export function createCustomCommunityId(name: string): string {
  const cleanName = name.trim().replace(/:/g, "：").slice(0, 30);
  return `custom:${Date.now().toString(36)}:${cleanName}`;
}

export function communityName(id: string | null | undefined): string {
  if (id?.startsWith("custom:")) {
    const name = id.split(":").slice(2).join(":");
    if (name) return name;
  }
  return COMMUNITIES.find((community) => community.id === id)?.name ?? COMMUNITIES[0].name;
}
