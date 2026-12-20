/**
 * 全息大屏的纯函数层：楼栋映射、飞线目标与 AI 播报兜底文案。
 * 只做确定性计算，保证模型不可用时大屏仍有稳定内容。
 */

export const BUILDING_LABELS = [
  "1号楼",
  "2号楼",
  "3号楼",
  "4号楼",
  "5号楼",
  "6号楼",
  "7号楼",
  "8号楼",
] as const;

export type BuildingLabel = (typeof BUILDING_LABELS)[number];

/** 同一议题/消息始终落到同一栋楼，避免飞线每次乱跳 */
export function buildingFor(key: string): BuildingLabel {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
  }
  return BUILDING_LABELS[hash % BUILDING_LABELS.length];
}

export function buildingIndex(label: string): number {
  const index = BUILDING_LABELS.indexOf(label as BuildingLabel);
  return index >= 0 ? index : 0;
}

/** 楼栋状态：绿=活跃、橙=转冷待推、红=静默/卡住需催办、灰=无议题 */
export type BuildingStatus = "active" | "warn" | "risk" | "idle";

const STALLED_STAGES = new Set(["PAUSED", "PAUSED_REPORT"]);

export interface BuildingIssueInput {
  id: string;
  title: string;
  stage: string;
  /** 近 7 天发言条数 */
  messages: number;
  /** 距最近一次发言的小时数 */
  hours_silent: number;
}

/** 单个议题的三色判定：卡住或静默超 72 小时记红，转冷 24—72 小时记橙，其余记绿 */
export function statusForIssue(issue: BuildingIssueInput): BuildingStatus {
  if (STALLED_STAGES.has(issue.stage)) return "risk";
  if (issue.hours_silent >= 72) return "risk";
  if (issue.hours_silent >= 24) return "warn";
  return "active";
}

export interface BuildingBoardEntry {
  label: BuildingLabel;
  status: BuildingStatus;
  messages: number;
  active_count: number;
  warn_count: number;
  risk_count: number;
  hours_silent: number | null;
  top_issue: BuildingIssueInput | null;
  issues: BuildingIssueInput[];
}

const STATUS_RANK: Record<BuildingStatus, number> = { risk: 3, warn: 2, active: 1, idle: 0 };

/**
 * 把议题按楼栋聚合成“作战沙盘”棋盘：每栋楼只保留最需要被看见的状态与焦点议题。
 * 纯函数，保证大屏在没有模型、没有实时连接时也能稳定画出同一张图。
 */
export function buildBuildingBoard(issues: BuildingIssueInput[]): BuildingBoardEntry[] {
  return BUILDING_LABELS.map((label) => {
    const rows = issues
      .filter((issue) => buildingFor(issue.id) === label)
      .sort((a, b) => b.hours_silent - a.hours_silent);
    const statuses = rows.map(statusForIssue);
    const status = statuses.reduce<BuildingStatus>(
      (worst, current) => (STATUS_RANK[current] > STATUS_RANK[worst] ? current : worst),
      "idle"
    );
    return {
      label,
      status,
      messages: rows.reduce((total, issue) => total + issue.messages, 0),
      active_count: statuses.filter((item) => item === "active").length,
      warn_count: statuses.filter((item) => item === "warn").length,
      risk_count: statuses.filter((item) => item === "risk").length,
      hours_silent: rows.length > 0 ? rows[0].hours_silent : null,
      top_issue: rows[0] ?? null,
      issues: rows.slice(0, 3),
    };
  });
}

export interface BuildingAlert {
  id: string;
  issue_id: string;
  level: "danger" | "warn";
  building: BuildingLabel;
  title: string;
  stage: string;
  hours_silent: number;
  text: string;
}

/** 预警清单：值班员先看哪条，由这里决定；文案只陈述事实与建议，不评判对错 */
export function buildBuildingAlerts(issues: BuildingIssueInput[], limit = 8): BuildingAlert[] {
  return issues
    .map((issue) => {
      const level: BuildingAlert["level"] = statusForIssue(issue) === "risk" ? "danger" : "warn";
      const stalled = STALLED_STAGES.has(issue.stage);
      const text = stalled
        ? `${buildingFor(issue.id)}《${issue.title}》处于${issue.stage === "PAUSED" ? "休会" : "阶段报告"}状态，已 ${issue.hours_silent} 小时没有新发言，建议逐户问一句`
        : level === "danger"
          ? `${buildingFor(issue.id)}《${issue.title}》已静默 ${issue.hours_silent} 小时，建议催办`
          : `${buildingFor(issue.id)}《${issue.title}》已 ${issue.hours_silent} 小时没有新发言，可以轻推一下`;
      return {
        id: issue.id,
        issue_id: issue.id,
        level,
        building: buildingFor(issue.id),
        title: issue.title,
        stage: issue.stage,
        hours_silent: issue.hours_silent,
        text,
      };
    })
    .filter((alert) => alert.hours_silent >= 24 || STALLED_STAGES.has(alert.stage))
    .sort((a, b) => {
      if (a.level !== b.level) return a.level === "danger" ? -1 : 1;
      return b.hours_silent - a.hours_silent;
    })
    .slice(0, limit);
}

/** 楼栋参与结构：业主 / 租户 / 家属各有多少人在说话，用于识别“租户很急、业主沉默”的隐患 */
export interface OwnershipMixInput {
  building: string;
  ownership: "owner" | "tenant" | "family";
}

export interface OwnershipMix {
  owners: number;
  tenants: number;
  family: number;
  total: number;
  tenant_share: number;
  warning: boolean;
}

export function buildOwnershipMix(rows: OwnershipMixInput[]): Record<string, OwnershipMix> {
  const mix: Record<string, OwnershipMix> = {};
  for (const row of rows) {
    const current = mix[row.building] ?? {
      owners: 0,
      tenants: 0,
      family: 0,
      total: 0,
      tenant_share: 0,
      warning: false,
    };
    if (row.ownership === "owner") current.owners += 1;
    else if (row.ownership === "tenant") current.tenants += 1;
    else current.family += 1;
    current.total += 1;
    mix[row.building] = current;
  }
  for (const entry of Object.values(mix)) {
    entry.tenant_share = entry.total > 0 ? Math.round((entry.tenants / entry.total) * 100) : 0;
    // 租户在说、业主一声不吭：不是“租户闹事”，而是产权方缺席，需要居委上门找业主
    entry.warning = entry.tenants >= 2 && entry.owners === 0;
  }
  return mix;
}

export interface BroadcastInput {
  communityName: string;
  activeIssues: number;
  todayMeetings: number;
  todayMessages: number;
  todayConsensus: number;
  warmMoments: number;
  silentIssues: number;
}

/** 没有模型时的播报底稿：只陈述真实数字，不编造领导到场或成果 */
export function buildBroadcastFallback(input: BroadcastInput): string {
  const parts: string[] = [];
  parts.push(
    input.todayMeetings > 0
      ? `今日${input.communityName}共有 ${input.todayMeetings} 场议事在进行`
      : `今日${input.communityName}暂无新的议事开场`
  );
  if (input.todayMessages > 0) parts.push(`居民累计发言 ${input.todayMessages} 条`);
  if (input.todayConsensus > 0) parts.push(`有 ${input.todayConsensus} 件事走到共识确认`);
  else if (input.activeIssues > 0) parts.push(`目前 ${input.activeIssues} 个议题仍在协商`);
  if (input.silentIssues > 0) parts.push(`另有 ${input.silentIssues} 个议题已静默超过 72 小时，等待有人接话`);
  if (input.warmMoments > 0) parts.push(`今天记录了 ${input.warmMoments} 次邻里搭把手`);
  parts.push("议事仍在继续，议见，直到谈拢。");
  return `${parts.join("，")}。`;
}

export interface DutyCardLike {
  id: string;
  title: string;
  detail?: string;
  basis?: string;
  agent?: string;
}

/**
 * 值班屏右侧“今日需主任处理的前 3 条”：
 * 只挑逾期 / 静默 / 红线这三类，按传入顺序（已按紧急程度排序）取前 3 条。
 */
export function pickDutyCards<T extends DutyCardLike>(cards: T[], limit = 3): T[] {
  const picked: T[] = [];
  for (const card of cards) {
    const haystack = `${card.title ?? ""} ${card.basis ?? ""} ${card.detail ?? ""}`;
    if (!/(逾期|静默|安静|红线)/.test(haystack)) continue;
    picked.push(card);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** 收敛模型输出：只保留一段 30—120 字的播报，不允许多段或 Markdown */
export function normalizeBroadcast(raw: unknown, fallback: string): string {
  const value =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object" && !Array.isArray(raw)
        ? String((raw as Record<string, unknown>).broadcast ?? "")
        : "";
  const cleaned = value
    .replace(/[#*`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 20 || cleaned.length > 160) return fallback;
  return cleaned;
}
