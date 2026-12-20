/**
 * 第六十一阶段：跨议题宏观统筹（纯函数，可单测）。
 *
 * 各楼栋各谈各的，是社区治理最隐蔽的浪费：同一笔维修基金被两次申请、
 * 同一块空地既改车位又装充电桩。这里只做确定性的「资源撞车」识别与合并建议，
 * 不替任何人决定合并，也不评价哪个议题更重要。
 */

/**
 * 与 issue-conflict 中的场地词表保持一致（此处内联一份，避免测试环境对路径别名/扩展名的依赖）。
 */
const LOCATION_KEYWORDS: Array<{ match: string; label: string }> = [
  { match: "电梯", label: "电梯井/电梯位" },
  { match: "车位", label: "车位" },
  { match: "停车", label: "停车场地" },
  { match: "电动车棚", label: "电动车棚用地" },
  { match: "充电", label: "充电设施用地" },
  { match: "大门", label: "小区大门/出入口" },
  { match: "门禁", label: "出入口门禁" },
  { match: "广场", label: "中心广场" },
  { match: "绿地", label: "公共绿地" },
  { match: "花园", label: "公共绿地" },
  { match: "篮球场", label: "运动场地" },
  { match: "健身", label: "健身场地" },
  { match: "儿童", label: "儿童活动场地" },
  { match: "泵房", label: "泵房/设备间" },
  { match: "配电", label: "配电/设备间" },
  { match: "垃圾", label: "垃圾投放点用地" },
  { match: "快递", label: "快递柜/驿站用地" },
  { match: "外立面", label: "楼栋外立面" },
  { match: "外墙", label: "楼栋外立面" },
  { match: "屋顶", label: "屋面/屋顶" },
  { match: "消防", label: "消防通道/设施" },
];

function locationTags(text: string): string[] {
  const haystack = text.toLowerCase();
  const tags: string[] = [];
  for (const { match, label } of LOCATION_KEYWORDS) {
    if (haystack.includes(match) && !tags.includes(label)) tags.push(label);
  }
  return tags;
}

export interface CoordinationIssue {
  id: string;
  title: string;
  description?: string | null;
  template_type?: string | null;
  current_stage?: string | null;
  budget?: number | null;
}

export type CoordinationKind = "space" | "budget" | "template";

export interface CoordinationCluster {
  key: string;
  kind: CoordinationKind;
  label: string;
  issue_ids: string[];
  issue_titles: string[];
  shared_tags: string[];
  total_budget: number;
  estimated_saving: number;
  suggestion: string;
  merge_title: string;
}

const CLOSED = new Set(["CLOSED"]);
const CAPITAL_TEMPLATES = new Set(["public_repair", "public_funds"]);

function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function active(issues: CoordinationIssue[]): CoordinationIssue[] {
  return issues.filter((issue) => issue.current_stage && !CLOSED.has(issue.current_stage));
}

function shortTitles(issues: CoordinationIssue[]): string {
  const titles = issues.map((issue) => issue.title).filter(Boolean);
  if (titles.length <= 3) return titles.join("、");
  return `${titles.slice(0, 3).join("、")} 等 ${titles.length} 个议题`;
}

function mergeTitleOf(issues: CoordinationIssue[]): string {
  const titles = issues.map((issue) => issue.title).filter(Boolean).slice(0, 3);
  return `联合议事：${titles.join(" + ")}`;
}

/**
 * 识别跨议题资源撞车，并按「空间 > 资金 > 同类改造」排序。
 * 空间撞车最硬（同一块地不可能同时施工），先提示。
 */
export function detectCoordinationClusters(
  issues: CoordinationIssue[],
  options: { poolTotal?: number | null; minIssues?: number } = {}
): CoordinationCluster[] {
  const minIssues = Math.max(2, options.minIssues ?? 2);
  const rows = active(issues);
  const clusters: CoordinationCluster[] = [];
  const covered = new Set<string>();

  // 1) 空间撞车：按场地标签聚类
  const byTag = new Map<string, CoordinationIssue[]>();
  for (const issue of rows) {
    const tags = locationTags(`${issue.title} ${issue.description ?? ""}`);
    for (const tag of tags) {
      const list = byTag.get(tag) ?? [];
      list.push(issue);
      byTag.set(tag, list);
    }
  }
  for (const [tag, list] of [...byTag.entries()].sort((a, b) => b[1].length - a[1].length)) {
    if (list.length < minIssues) continue;
    const ids = [...new Set(list.map((issue) => issue.id))];
    if (ids.length < minIssues) continue;
    const members = rows.filter((issue) => ids.includes(issue.id));
    const totalBudget = members.reduce((sum, issue) => sum + toNumber(issue.budget), 0);
    clusters.push({
      key: `space:${tag}`,
      kind: "space",
      label: tag,
      issue_ids: ids,
      issue_titles: members.map((issue) => issue.title),
      shared_tags: [tag],
      total_budget: totalBudget,
      estimated_saving: 0,
      suggestion: `${shortTitles(members)}都涉及「${tag}」，建议合并一次议事，统一施工时间与责任边界，避免同一块地反复开挖。`,
      merge_title: mergeTitleOf(members),
    });
    ids.forEach((id) => covered.add(id));
  }

  // 2) 资金撞车：都在申请公共维修资金
  const capital = rows.filter(
    (issue) => toNumber(issue.budget) > 0 && CAPITAL_TEMPLATES.has(issue.template_type ?? "")
  );
  if (capital.length >= minIssues) {
    const totalBudget = capital.reduce((sum, issue) => sum + toNumber(issue.budget), 0);
    const saving = Math.round(totalBudget * 0.15);
    clusters.push({
      key: `budget:${capital.map((issue) => issue.id).sort().join("|")}`,
      kind: "budget",
      label: "公共维修资金",
      issue_ids: capital.map((issue) => issue.id),
      issue_titles: capital.map((issue) => issue.title),
      shared_tags: ["公共维修资金"],
      total_budget: totalBudget,
      estimated_saving: saving,
      suggestion: `${shortTitles(capital)}都在申请公共维修资金，合计 ${totalBudget.toLocaleString(
        "zh-CN"
      )} 元。建议合并统一采买竞价，按经验可降低约 15% 预算（约 ${saving.toLocaleString("zh-CN")} 元）。`,
      merge_title: mergeTitleOf(capital),
    });
  }

  // 3) 同类改造：同模板 ≥3 个，容易被忽略的“重复立项”
  const byTemplate = new Map<string, CoordinationIssue[]>();
  for (const issue of rows) {
    const template = issue.template_type ?? "";
    if (!template) continue;
    const list = byTemplate.get(template) ?? [];
    list.push(issue);
    byTemplate.set(template, list);
  }
  for (const [template, list] of byTemplate.entries()) {
    if (list.length < Math.max(3, minIssues)) continue;
    const ids = list.map((issue) => issue.id);
    // 已经被空间/资金聚类完全覆盖的组合不重复提示
    if (ids.every((id) => covered.has(id))) continue;
    clusters.push({
      key: `template:${template}`,
      kind: "template",
      label: "同类改造",
      issue_ids: ids,
      issue_titles: list.map((issue) => issue.title),
      shared_tags: [],
      total_budget: list.reduce((sum, issue) => sum + toNumber(issue.budget), 0),
      estimated_saving: 0,
      suggestion: `${list.length} 个「${template}」类议题同时在推进，建议先做一次联合摸底，再决定是否分别立项。`,
      merge_title: mergeTitleOf(list),
    });
  }

  return clusters.sort((a, b) => {
    const rank = { space: 0, budget: 1, template: 2 } as const;
    if (rank[a.kind] !== rank[b.kind]) return rank[a.kind] - rank[b.kind];
    return b.issue_ids.length - a.issue_ids.length;
  });
}

/** 稳定性签名：用于前端去重与审计记录 */
export function clusterSignature(cluster: CoordinationCluster): string {
  return `${cluster.kind}:${[...cluster.issue_ids].sort().join("|")}`;
}
