export const DIVERGENCE_TYPES = ["principle", "distribution", "missing_info"] as const;
export type DivergenceType = (typeof DIVERGENCE_TYPES)[number];

export interface DivergenceNode {
  description: string;
  involved_parties: string[];
  divergence_type: DivergenceType;
}

export interface FramingValidation {
  ok: boolean;
  nodes: DivergenceNode[];
  errors: string[];
}

/** 任何排序、推荐、重要性字段都不允许进入分歧地图 */
const FORBIDDEN_NODE_KEYS = new Set([
  "priority",
  "rank",
  "key",
  "recommended",
  "recommendation",
  "importance",
  "order",
  "score",
]);

const TEMPLATE_NODES: Record<string, DivergenceNode[]> = {
  resource_allocation: [
    {
      description: "资源是固定归属还是按周期轮换：老住户、新车主谁优先",
      involved_parties: ["老住户", "新车主", "无车业主"],
      divergence_type: "principle",
    },
    {
      description: "数量、使用时段与费用如何在相关方之间分配，受影响方如何补偿",
      involved_parties: ["有车业主", "无车业主", "物业"],
      divergence_type: "distribution",
    },
    {
      description: "资源总量、产权归属与外部车辆管理办法是否已核实",
      involved_parties: ["物业", "业主委员会", "社区工作者"],
      divergence_type: "missing_info",
    },
  ],
  behavior_norms: [
    {
      description: "安全与自由的边界：规约应管到什么程度，哪些属于个人自由",
      involved_parties: ["养宠/活动方", "受影响住户", "不养宠住户"],
      divergence_type: "principle",
    },
    {
      description: "监督与约束方式如何分配：谁提醒、谁执行、弹性如何处理",
      involved_parties: ["物业", "受噪音影响住户", "业主委员会"],
      divergence_type: "distribution",
    },
    {
      description: "现有规约、投诉记录与可执行依据是否已核实",
      involved_parties: ["物业", "社区工作者"],
      divergence_type: "missing_info",
    },
  ],
  public_repair: [
    {
      description: "是否必须修、按什么标准修：安全底线与最低可接受方案",
      involved_parties: ["受影响住户", "全体业主", "物业"],
      divergence_type: "principle",
    },
    {
      description: "维修费用如何在受益方与全体业主之间分摊，工期扰民如何补偿",
      involved_parties: ["受影响住户", "全体业主", "施工方"],
      divergence_type: "distribution",
    },
    {
      description: "工程报价、维修基金余额与施工资质是否已核实",
      involved_parties: ["物业", "业主委员会", "施工方"],
      divergence_type: "missing_info",
    },
  ],
  public_funds: [
    {
      description: "资金优先用于哪些项目：先急后缓还是按受益面排序",
      involved_parties: ["业主委员会", "全体业主", "物业"],
      divergence_type: "principle",
    },
    {
      description: "额度、分摊与使用范围如何确定，谁承担监督责任",
      involved_parties: ["业主委员会", "全体业主", "社区工作者"],
      divergence_type: "distribution",
    },
    {
      description: "基金余额、历年支出与审计结果是否已核实并公开",
      involved_parties: ["业主委员会", "物业", "社区工作者"],
      divergence_type: "missing_info",
    },
  ],
  elevator: [
    {
      description: "是否加装电梯：这属于共同决策，还是各户可自主选择",
      involved_parties: ["高层住户", "低层住户", "业主委员会"],
      divergence_type: "principle",
    },
    {
      description: "建设与后续维护费用如何在楼层之间分摊",
      involved_parties: ["高层住户", "低层住户", "物业"],
      divergence_type: "distribution",
    },
    {
      description: "补贴政策、维修基金余额、楼体结构安全鉴定是否已核实",
      involved_parties: ["物业", "社区工作者", "业主委员会"],
      divergence_type: "missing_info",
    },
  ],
  parking: [
    {
      description: "停车位是固定归属还是按周期轮换使用",
      involved_parties: ["有车业主", "无车业主", "物业"],
      divergence_type: "principle",
    },
    {
      description: "车位数量、使用时段与费用如何在业主之间分配",
      involved_parties: ["有车业主", "租户", "物业"],
      divergence_type: "distribution",
    },
    {
      description: "小区车位产权归属与外部车辆管理办法是否已核实",
      involved_parties: ["物业", "业主委员会"],
      divergence_type: "missing_info",
    },
  ],
};

function genericNodes(title: string): DivergenceNode[] {
  return [
    {
      description: `是否推进「${title}」：这件事应由谁决定、按什么规则决定`,
      involved_parties: ["支持方", "谨慎方", "社区工作者"],
      divergence_type: "principle",
    },
    {
      description: "所需成本、资源与责任如何在相关方之间分配",
      involved_parties: ["相关住户", "物业", "业主委员会"],
      divergence_type: "distribution",
    },
    {
      description: "推进所需的关键事实（政策、费用、现状数据）是否已核实",
      involved_parties: ["物业", "社区工作者"],
      divergence_type: "missing_info",
    },
  ];
}

/**
 * agent_issue_framing 的规则实现：按模板给出“要不要做 / 怎么做 / 谁承担”三层分歧。
 * 只描述分歧结构，不给方案、不评价任何一方、不排序。
 */
export function buildFramingNodes(templateType: string, title: string): DivergenceNode[] {
  const template = TEMPLATE_NODES[templateType];
  if (template) {
    return template.map((node) => ({
      description: node.description,
      involved_parties: [...node.involved_parties],
      divergence_type: node.divergence_type,
    }));
  }
  return genericNodes(title);
}

/** 校验 LLM 或规则产出的分歧地图；不满足即整体拒绝，不做“修补后再信” */
export function validateFramingNodes(input: unknown): FramingValidation {
  const errors: string[] = [];
  const nodes: DivergenceNode[] = [];

  if (!Array.isArray(input) || input.length === 0) {
    return { ok: false, nodes: [], errors: ["nodes 必须为非空数组"] };
  }
  if (input.length > 8) {
    errors.push("分歧节点不应超过 8 个，避免把讨论拆得过碎");
  }

  input.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`第 ${index + 1} 个节点不是对象`);
      return;
    }
    const record = item as Record<string, unknown>;

    for (const key of Object.keys(record)) {
      if (FORBIDDEN_NODE_KEYS.has(key)) {
        errors.push(`第 ${index + 1} 个节点出现禁止字段 ${key}（AI 不得排序或推荐分歧）`);
      }
    }

    const description = typeof record.description === "string" ? record.description.trim() : "";
    if (!description) errors.push(`第 ${index + 1} 个节点缺少 description`);

    const partiesRaw = record.involved_parties;
    const involvedParties = Array.isArray(partiesRaw)
      ? partiesRaw.filter((party): party is string => typeof party === "string" && party.trim().length > 0).map((party) => party.trim())
      : [];
    if (involvedParties.length === 0) errors.push(`第 ${index + 1} 个节点缺少 involved_parties`);

    const divergenceType = typeof record.divergence_type === "string" ? record.divergence_type : "";
    if (!DIVERGENCE_TYPES.includes(divergenceType as DivergenceType)) {
      errors.push(`第 ${index + 1} 个节点 divergence_type 必须是 principle / distribution / missing_info`);
    }

    if (description && involvedParties.length > 0 && DIVERGENCE_TYPES.includes(divergenceType as DivergenceType)) {
      nodes.push({
        description,
        involved_parties: involvedParties,
        divergence_type: divergenceType as DivergenceType,
      });
    }
  });

  return { ok: errors.length === 0, nodes, errors };
}

/** 给用户阅读的塑形摘要：只报结构，不做判断 */
export function buildFramingSummary(nodes: DivergenceNode[]): string {
  const count = (type: DivergenceType) => nodes.filter((node) => node.divergence_type === type).length;
  const parts = [
    `原则性分歧 ${count("principle")} 个`,
    `分配性分歧 ${count("distribution")} 个`,
    `信息缺失 ${count("missing_info")} 个`,
  ];
  return `已识别 ${nodes.length} 个分歧点（${parts.join("、")}）。这只是分歧结构，不代表任何一方对错，也不代表谁更重要。`;
}
