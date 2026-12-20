/**
 * 第六十六阶段：全息大屏「智能洞察」纯函数（零运行时依赖，可单测）。
 *
 * 所有判断只基于传入的实时数据（议题数、静默楼栋、待处理事项），
 * 不编造数字、不虚构预测概率；没有数据时明确说暂无数据。
 */

export type BuildingTone = "risk" | "warn" | "active" | "idle";

export interface InsightBuilding {
  label: string;
  status: BuildingTone;
  hours_silent: number | null;
  top_issue?: { id?: string; title: string } | null;
}

export interface InsightDutyItem {
  id: string;
  title: string;
  agentLabel?: string;
  reason?: string;
}

export interface DutyInsightInput {
  stats: {
    active_issues: number;
    silent_issues: number;
    month_messages?: number;
  } | null;
  buildings: InsightBuilding[];
  duty: InsightDutyItem[];
}

export interface DutyInsight {
  /** AI 一句话态势总结 */
  summary: string;
  /** 风险预测（基于真实数据的条件判断，不给虚构概率） */
  risk: string;
  /** 展示给主任看的数据依据 */
  evidence: string[];
}

export function buildDutyInsight(input: DutyInsightInput): DutyInsight {
  const { stats, buildings, duty } = input;
  if (!stats) {
    return {
      summary: "正在读取社区实时数据，稍后给出今天的态势判断。",
      risk: "数据到位后才会给出风险预测，不凭空猜测。",
      evidence: [],
    };
  }

  const riskBuildings = buildings
    .filter((item) => item.status === "risk")
    .slice()
    .sort((a, b) => (b.hours_silent ?? 0) - (a.hours_silent ?? 0));
  const warnBuildings = buildings.filter((item) => item.status === "warn");
  const activeBuildings = buildings.filter((item) => item.status === "active");
  const topDuty = duty[0] ?? null;
  const topRisk = riskBuildings[0] ?? null;

  const summaryParts: string[] = [
    `当前 ${stats.active_issues} 个议题在推进，${stats.silent_issues} 个已静默超 72 小时`,
  ];
  if (riskBuildings.length > 0) {
    const names = riskBuildings.slice(0, 3).map((item) => item.label).join("、");
    summaryParts.push(
      `${names}${riskBuildings.length > 3 ? ` 等 ${riskBuildings.length} 栋` : ""}需要优先介入`
    );
  } else if (warnBuildings.length > 0) {
    summaryParts.push(`${warnBuildings.length} 栋楼开始转冷，需要留意`);
  } else {
    summaryParts.push("暂无静默楼栋");
  }
  summaryParts.push(topDuty ? `今日最优先：${topDuty.title}` : "今日暂无逾期或红线待处理");
  const summary = `${summaryParts.join("；")}。`;

  let risk: string;
  if (topRisk) {
    const hours = topRisk.hours_silent != null ? `约 ${topRisk.hours_silent} 小时` : "较长时间";
    const issueText = topRisk.top_issue?.title ? `（${topRisk.top_issue.title}）` : "";
    if (topDuty) {
      risk = `${topRisk.label}已静默${hours}${issueText}，若继续没有新发言，后续更难重启；同时「${topDuty.title}」仍在拖，建议今天先清掉最优先的 ${duty.length} 项待处理。`;
    } else {
      risk = `${topRisk.label}已静默${hours}${issueText}，若继续没有新发言，可能从静默滑向休眠，建议今天先发一条温和提醒。`;
    }
  } else if (warnBuildings.length > 0) {
    risk = `${warnBuildings.length} 栋楼开始转冷，建议今天在议题群补一条事实或邀请相关方发言，避免滑向静默。`;
  } else if (duty.length > 0) {
    const titles = duty.slice(0, 2).map((item) => `「${item.title}」`).join("、");
    risk = `当前没有静默楼栋，但仍有 ${duty.length} 项逾期/红线待处理：${titles}，拖久了容易反复。`;
  } else {
    risk = "当前没有静默楼栋、逾期或红线，保持日常巡查即可。";
  }

  const evidence: string[] = [];
  evidence.push(`进行中议题 ${stats.active_issues} 个`);
  evidence.push(`静默预警 ${stats.silent_issues} 个`);
  if (riskBuildings.length > 0) evidence.push(`静默楼栋 ${riskBuildings.length} 栋`);
  if (warnBuildings.length > 0) evidence.push(`转冷楼栋 ${warnBuildings.length} 栋`);
  if (activeBuildings.length > 0) evidence.push(`活跃楼栋 ${activeBuildings.length} 栋`);
  evidence.push(`今日待处理 ${duty.length} 项`);

  return { summary, risk, evidence };
}
