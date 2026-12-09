interface AbsenteeInput {
  templateType?: string | null;
  title?: string | null;
}

const ABSENTEE_RULES: Record<string, { groups: string; impacts: string }> = {
  resource_allocation: {
    groups: "租户、早出晚归的年轻上班族、无车业主",
    impacts: "车位分配后的可用时段、访客车辆安排与费用由谁承担",
  },
  behavior_norms: {
    groups: "夜班住户、租户、家里有婴幼儿的家庭",
    impacts: "规约执行的时间段、噪音敏感时段与提醒方式是否可接受",
  },
  public_repair: {
    groups: "白天在家的老人、行动不便者、夜班住户",
    impacts: "施工时段噪音、临时断水断电与出行通道是否提前告知",
  },
  public_funds: {
    groups: "租户、低收入家庭、不使用该设施的业主",
    impacts: "费用分摊方式、后续维护责任与账目公开频率",
  },
  elevator: {
    groups: "低层住户、租户、行动不便的老人",
    impacts: "施工周期与噪音、采光影响以及后续维保分摊",
  },
  parking: {
    groups: "租户、早出晚归的年轻上班族、无车业主",
    impacts: "车位分配后的可用时段、访客车辆安排与费用由谁承担",
  },
};

const DEFAULT_RULE = {
  groups: "租户、年轻上班族、行动不便者",
  impacts: "施工或执行的时段、日常通勤与出行便利",
};

/**
 * 缺席者视角提醒：AI 在生成方案包时，替“没有出现在会议室里的人”问一句。
 * 只提醒可能受影响的人群与事项，不评价方案好坏、不代表任何一方立场。
 */
export function buildAbsenteeNote(input: AbsenteeInput): string {
  const rule = ABSENTEE_RULES[input.templateType ?? ""] ?? DEFAULT_RULE;
  const title = (input.title ?? "").trim();
  return [
    "缺席者视角（AI 提醒，不代表任何一方立场）：",
    `生成「${title || "本议题"}」方案时，请一并考虑没有参与表决的${rule.groups}。`,
    `重点核对：${rule.impacts}。`,
    "建议在谈拢卡的任务清单里写明由谁负责提前告知、何时告知。",
  ].join("");
}
