/**
 * 第六十六阶段：议小伴代管——对话式更新画像的纯解析函数。
 *
 * 用户对小议说一句自然语言（如“我住3号楼，我是租户”“以后多关注停车和噪音”），
 * 这里只提取明确说出的字段，其余保持不动；不改表决规则，也不替用户表态。
 */

import type { OwnershipStatus } from "./ownership";

export interface ProxyPersona {
  building?: string;
  ownership?: OwnershipStatus | null;
  concern_domains: string[];
  expression_style: string;
}

const BUILDING_VALUES = ["1号楼", "2号楼", "3号楼", "4号楼", "5号楼", "6号楼"];

const DOMAIN_KEYWORDS: Array<[string, RegExp]> = [
  ["车位与资源", /车位|停车|资源/],
  ["养宠与噪音", /宠物|养宠|狗|猫|噪音|吵/],
  ["公共维修", /维修|漏水|外墙|电梯|路灯/],
  ["公共资金", /资金|物业费|维修基金|收益|账目/],
  ["邻里关系", /邻里|互助|沟通|关系/],
  ["环境与安全", /环境|安全|卫生|消防|门禁/],
];

export function parseProxyUpdate<T extends ProxyPersona>(text: string, current: T): { next: T; changes: string[] } {
  const next: T = { ...current, concern_domains: [...current.concern_domains] };
  const changes: string[] = [];

  const buildingMatch = text.match(/([1-9])\s*号楼/);
  if (buildingMatch) {
    const building = `${buildingMatch[1]}号楼`;
    if (BUILDING_VALUES.includes(building)) {
      next.building = building;
      changes.push(`楼栋 ${building}`);
    }
  }

  if (/租户|租客|租的|租房/.test(text)) {
    next.ownership = "tenant";
    changes.push("产权 租户");
  } else if (/业主|房主|产权人|自己的房/.test(text)) {
    next.ownership = "owner";
    changes.push("产权 业主");
  } else if (/家属|同住|父母|子女|家人/.test(text)) {
    next.ownership = "family";
    changes.push("产权 家属");
  }

  const matchedDomains = DOMAIN_KEYWORDS.filter(([, pattern]) => pattern.test(text))
    .map(([domain]) => domain)
    .filter((domain) => !next.concern_domains.includes(domain));
  if (matchedDomains.length > 0) {
    next.concern_domains = [...next.concern_domains, ...matchedDomains].slice(0, 6);
    changes.push(`关注 ${matchedDomains.join("、")}`);
  }

  if (/直接点|直接说|简洁/.test(text)) {
    next.expression_style = "direct";
    changes.push("表达 直接简洁");
  } else if (/温和|委婉/.test(text)) {
    next.expression_style = "gentle";
    changes.push("表达 温和委婉");
  } else if (/先讲事实|摆事实|说事实/.test(text)) {
    next.expression_style = "facts_first";
    changes.push("表达 先讲事实");
  } else if (/先讲感受|讲感受|说感受/.test(text)) {
    next.expression_style = "feelings_first";
    changes.push("表达 先讲感受");
  }

  return { next, changes };
}
