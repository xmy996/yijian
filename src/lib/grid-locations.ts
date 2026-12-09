/**
 * 15 分钟生活圈网格层级：省 → 市 → 区/县 → 街道 → 社区 → 小区 → 楼栋。
 *
 * 设计取舍（不破坏既有数据）：
 * - 既有用户/议题只用 community_id（如 sunshine_garden）+ building（如 "3号楼"）做关联，
 *   存放在 audit_logs。这里不新增表、不迁移数据，而是给每个「小区」节点挂上
 *   community_id，让原有的 community_id 能反查出完整的省市区层级。
 * - 楼栋沿用既有 building 字段；每个小区可配置自己的楼栋清单，缺省回退到 BUILDING_OPTIONS。
 * - 新增 custom 社区（不在树中）时，前端回退显示 communityName，不报错。
 */

import { BUILDING_OPTIONS } from "./grid.ts";
import { communityName } from "./community.ts";

export interface GridNode {
  /** 同一父节点下唯一的编码；小区节点的 code 与 community_id 保持一致便于查找 */
  code: string;
  name: string;
  children?: GridNode[];
  /** 仅「小区」层有值，映射到既有 COMMUNITIES 的 id */
  community_id?: string;
  /** 仅「小区」层有值，该小区可选的楼栋清单 */
  buildings?: string[];
}

export const GRID_TREE: GridNode[] = [
  {
    code: "zhejiang",
    name: "浙江省",
    children: [
      {
        code: "hangzhou",
        name: "杭州市",
        children: [
          {
            code: "xihu",
            name: "西湖区",
            children: [
              {
                code: "lingyin_street",
                name: "灵隐街道",
                children: [
                  {
                    code: "lingyin_community",
                    name: "灵隐社区",
                    children: [
                      {
                        code: "sunshine_garden",
                        name: "阳光花园小区",
                        community_id: "sunshine_garden",
                        buildings: [...BUILDING_OPTIONS],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            code: "gongshu",
            name: "拱墅区",
            children: [
              {
                code: "mishixiang_street",
                name: "米市巷街道",
                children: [
                  {
                    code: "hongshiban_community",
                    name: "红石板社区",
                    children: [
                      {
                        code: "xingfu_li",
                        name: "幸福里社区",
                        community_id: "xingfu_li",
                        buildings: ["1号楼", "2号楼", "3号楼", "4号楼", "5号楼", "6号楼", "7号楼", "8号楼"],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            code: "binjiang",
            name: "滨江区",
            children: [
              {
                code: "xixing_street",
                name: "西兴街道",
                children: [
                  {
                    code: "xiling_community",
                    name: "西陵社区",
                    children: [
                      {
                        code: "cuihu_yuan",
                        name: "翠湖苑社区",
                        community_id: "cuihu_yuan",
                        buildings: ["1号楼", "2号楼", "3号楼", "4号楼", "5号楼"],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];

export interface CommunityLocation {
  community_id: string;
  community_name: string;
  /** 从省到社区的名称链（不含小区本身），用于展示完整地址 */
  region_names: string[];
  buildings: string[];
}

function walkToCommunity(
  nodes: GridNode[],
  communityId: string,
  trail: GridNode[]
): GridNode[] | null {
  for (const node of nodes) {
    const next = [...trail, node];
    if (node.community_id === communityId) return next;
    if (node.children) {
      const result = walkToCommunity(node.children, communityId, next);
      if (result) return result;
    }
  }
  return null;
}

/** 通过 community_id 反查完整层级；不在树中的社区返回 null（前端回退到 communityName）。 */
export function getCommunityLocation(communityId: string): CommunityLocation | null {
  const chain = walkToCommunity(GRID_TREE, communityId, []);
  if (!chain || chain.length === 0) return null;
  const leaf = chain[chain.length - 1];
  if (!leaf.community_id) return null;
  return {
    community_id: leaf.community_id,
    community_name: leaf.name,
    region_names: chain.slice(0, -1).map((node) => node.name),
    buildings: leaf.buildings && leaf.buildings.length > 0 ? leaf.buildings : [...BUILDING_OPTIONS],
  };
}

/** 小区可选楼栋清单（用于级联选择与校验）。 */
export function getCommunityBuildings(communityId: string): string[] {
  return getCommunityLocation(communityId)?.buildings ?? [...BUILDING_OPTIONS];
}

/** 校验某楼栋是否属于该小区（未配置楼栋清单的小区放宽到通用楼栋列表）。 */
export function isValidBuildingForCommunity(communityId: string, building: string): boolean {
  if (!building) return false;
  return getCommunityBuildings(communityId).includes(building);
}

/**
 * 短位置标签：「阳光花园小区 · 3号楼」。
 * 未绑定楼栋时只显示小区名；社区不在网格树时回退到 communityName。
 */
export function shortLocationLabel(communityId: string, building?: string | null): string {
  const location = getCommunityLocation(communityId);
  const name = location?.community_name ?? communityName(communityId);
  return building ? `${name} · ${building}` : name;
}

/** 完整地址标签：「浙江省 杭州市 西湖区 灵隐街道 灵隐社区 · 阳光花园小区 · 3号楼」。 */
export function fullLocationLabel(communityId: string, building?: string | null): string {
  const location = getCommunityLocation(communityId);
  if (!location) return communityId;
  const region = location.region_names.length > 0 ? `${location.region_names.join(" ")} · ` : "";
  const tail = building ? ` · ${building}` : "";
  return `${region}${location.community_name}${tail}`;
}

/**
 * 模拟逆地理编码：把浏览器经纬度解析为网格中的小区 + 楼栋。
 * 真实产品应接入逆地理编码服务；这里为演示统一解析到阳光花园小区 3 号楼，
 * 保证「自动定位」在无外部依赖时也能走通完整流程。
 */
export function reverseGeocodeMock(_lat: number, _lng: number): { community_id: string; building: string } {
  return { community_id: "sunshine_garden", building: "3号楼" };
}

/** 级联选择器：给定当前已选编码，返回下一层候选项。 */
export function nextLevelOptions(selectedCodes: string[]): GridNode[] {
  let nodes: GridNode[] | undefined = GRID_TREE;
  for (const code of selectedCodes) {
    if (!nodes) return [];
    const match: GridNode | undefined = nodes.find((node) => node.code === code);
    if (!match) return [];
    nodes = match.children;
  }
  return nodes ?? [];
}

/** 从根到目标小区的完整编码链，用于把 community_id 还原成级联选中态。 */
export function cascadePathForCommunity(communityId: string): string[] {
  const chain = walkToCommunity(GRID_TREE, communityId, []);
  return chain ? chain.map((node) => node.code) : [];
}

/** 按编码链从根逐层查找，返回最终命中的节点（用于级联选中态回显与取叶子字段）。 */
export function findNodeByPath(codes: string[]): GridNode | null {
  let nodes: GridNode[] | undefined = GRID_TREE;
  let current: GridNode | null = null;
  for (const code of codes) {
    if (!nodes) return null;
    const match: GridNode | undefined = nodes.find((node) => node.code === code);
    if (!match) return null;
    current = match;
    nodes = match.children;
  }
  return current;
}
