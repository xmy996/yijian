/**
 * 第六十九阶段：小区搜索的省市区字典（纯数据，不新增表）。
 * 仅用于登录页级联选择与小区搜索过滤；自定义小区仍保存 metadata 里的省市区。
 */
export interface RegionProvince {
  province: string;
  cities: Array<{ city: string; districts: string[] }>;
}

export const REGION_TREE: RegionProvince[] = [
  {
    province: "广东省",
    cities: [
      { city: "深圳市", districts: ["南山区", "福田区", "罗湖区", "宝安区", "龙岗区"] },
      { city: "广州市", districts: ["天河区", "越秀区", "海珠区", "番禺区"] },
    ],
  },
  {
    province: "浙江省",
    cities: [
      { city: "杭州市", districts: ["西湖区", "拱墅区", "滨江区", "余杭区"] },
      { city: "宁波市", districts: ["海曙区", "鄞州区"] },
    ],
  },
  {
    province: "北京市",
    cities: [{ city: "北京市", districts: ["海淀区", "朝阳区", "西城区", "东城区"] }],
  },
  {
    province: "上海市",
    cities: [{ city: "上海市", districts: ["徐汇区", "浦东新区", "静安区", "杨浦区"] }],
  },
  {
    province: "四川省",
    cities: [{ city: "成都市", districts: ["武侯区", "锦江区", "高新区"] }],
  },
];

export interface CommunityRegion {
  province: string;
  city: string;
  district: string;
}

/** 内置演示社区的区域信息（阳光花园仍是演示社区，但普通注册不再默认绑定）。 */
export const BUILTIN_COMMUNITY_REGIONS: Record<string, CommunityRegion> = {
  sunshine_garden: { province: "广东省", city: "深圳市", district: "南山区" },
  xingfu_li: { province: "广东省", city: "广州市", district: "天河区" },
  cuihu_yuan: { province: "浙江省", city: "杭州市", district: "西湖区" },
};

export function regionLabel(region: Partial<CommunityRegion>): string {
  return [region.province, region.city, region.district].filter(Boolean).join(" · ");
}
