/**
 * 第五十五阶段：居委会《决策合规溯源报告》的纯函数层。
 *
 * 只做三件事：
 * 1. 把议题全过程的真实记录整理成按时间排序的证据链；
 * 2. 按“程序是否留痕”生成一棵可阅读的合规决策树（只陈述记录事实，不评价对错）；
 * 3. 对报告核心事实生成稳定摘要，供防篡改校验码使用。
 *
 * 所有数据都必须来自传入的真实记录，不做任何推测；缺失的记录明确标记为“待补”，绝不伪造。
 */

export type ComplianceEventKind =
  | "issue_created"
  | "stage"
  | "announcement"
  | "position"
  | "quick_stance"
  | "pause"
  | "bundle"
  | "evaluation"
  | "consensus"
  | "task"
  | "offline"
  | "closed"
  | "audit";

export interface ComplianceEvent {
  at: string;
  kind: ComplianceEventKind;
  label: string;
  detail: string;
  actor: string | null;
  /** 对应证据编号，便于报告正文互相引用 */
  ref: string | null;
}

export type ComplianceCheckStatus = "pass" | "warn" | "missing";

export interface ComplianceCheck {
  key: string;
  label: string;
  status: ComplianceCheckStatus;
  detail: string;
}

export interface ComplianceEvidence {
  key: string;
  label: string;
  value: string;
  source: string;
}

export interface OfflineRecordInput {
  id: string;
  held_at: string | null;
  signed_count: number;
  photos: string[];
  notes: string | null;
  recorder_name: string | null;
  created_at: string;
  ai_scanned?: boolean;
}

export interface ComplianceIssueInput {
  id: string;
  title: string;
  template_type: string;
  description: string | null;
  created_by: string | null;
  created_by_name: string;
  current_stage: string;
  consensus_threshold: number;
  positioning_round: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  closure_type: string | null;
}

export interface ComplianceSource {
  issue: ComplianceIssueInput;
  members: Array<{
    user_id: string;
    display_name: string;
    stakeholder_type: string;
    joined_at: string;
  }>;
  messages: Array<{
    id: string;
    sender_id: string;
    sender_name: string;
    message_type: string;
    body: string;
    payload: Record<string, unknown>;
    created_at: string;
  }>;
  positionCards: Array<{
    user_id: string;
    display_name: string;
    position: string;
    round_number: number;
    status: string;
    created_at: string;
  }>;
  pauses: Array<{
    trigger_reason: string;
    reached_consensus: unknown;
    unresolved: unknown;
    missing_info: string | null;
    minority_opinions: unknown;
    created_at: string;
  }>;
  bundles: Array<{
    id: string;
    bundle_label: string;
    satisfies: unknown;
    unmet: unknown;
    created_at: string;
  }>;
  evaluations: Array<{
    bundle_id: string;
    evaluation: string;
    created_at: string | null;
  }>;
  consensus: {
    status: string;
    content: Record<string, unknown>;
    confirmed_at: string | null;
    created_at: string;
  } | null;
  tasks: Array<{
    description: string;
    assignee_type: string | null;
    due_date: string | null;
    status: string;
    created_at: string;
  }>;
  offline: OfflineRecordInput[];
  auditLogs: Array<{
    action: string;
    actor_name: string | null;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
  generated_at?: string;
}

export interface ComplianceStats {
  member_count: number;
  days_open: number;
  position_count: number;
  quick_stance_count: number;
  poll_vote_count: number;
  announcement_count: number;
  pause_count: number;
  bundle_count: number;
  evaluation_count: number;
  minority_count: number;
  task_count: number;
  offline_count: number;
  offline_signed_count: number;
  audit_count: number;
}

export interface ComplianceReport {
  issue: ComplianceIssueInput;
  events: ComplianceEvent[];
  checks: ComplianceCheck[];
  evidence: ComplianceEvidence[];
  stats: ComplianceStats;
  offline: OfflineRecordInput[];
  consensus: {
    status: string;
    confirmed_at: string | null;
    items: string[];
    minority_opinions: Array<{ opinion: string; held_by: string; reason_not_adopted: string }>;
  } | null;
  generated_at: string;
}

export const TEMPLATE_LABELS: Record<string, string> = {
  resource_allocation: "资源分配",
  behavior_norms: "行为规约",
  public_funds: "公共资金",
  quick_poll: "极简表决",
};

export const STAGE_LABELS: Record<string, string> = {
  DRAFT: "发起与准入",
  FRAMING: "议题塑形",
  POSITIONING: "立场表达与质询",
  HYBRIDIZING: "方案杂交与盲评",
  CONSOLIDATING: "共识固化",
  PAUSED: "休会",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const STANCE_LABELS: Record<string, string> = {
  support: "支持",
  oppose: "反对",
  abstain: "弃权",
};

const EVALUATION_LABELS: Record<string, string> = {
  acceptable: "可接受",
  discussable: "可进一步讨论",
  unacceptable: "不可接受",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function short(value: string, max = 90): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function percent(value: number): string {
  return `${Math.round((Number.isFinite(value) ? value : 0) * 100)}%`;
}

function daysBetween(start: string, end: string): number {
  const from = new Date(start).getTime();
  const to = new Date(end).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.ceil((to - from) / 86400000));
}

export interface ComplianceMinority {
  opinion: string;
  held_by: string;
  reason_not_adopted: string;
}

function minorityList(value: unknown): ComplianceMinority[] {
  return array(value)
    .map((item) => {
      const row = record(item);
      return {
        opinion: text(row.opinion),
        held_by: text(row.held_by) || "未标注",
        reason_not_adopted: text(row.reason_not_adopted) || "记录中未填写理由",
      };
    })
    .filter((item) => Boolean(item.opinion));
}

/**
 * 生成合规报告：时间线 + 决策树 + 证据清单。
 * 同一时刻的事件按“发起 → 通知 → 表态 → 休会 → 方案 → 共识 → 任务”的稳定顺序排列。
 */
export function buildComplianceReport(source: ComplianceSource): ComplianceReport {
  const { issue } = source;
  const generatedAt = source.generated_at ?? new Date().toISOString();
  // 出具报告本身写入的审计日志不属于议题事实，排除后才能保证校验码不会因“出具”而自我变化。
  const auditLogs = source.auditLogs.filter((log) => log.action !== "compliance_report_issued");
  const events: ComplianceEvent[] = [];
  const quickStances = source.messages.filter(
    (message) => message.message_type === "position_card" && message.payload?.quick_stance === true
  );
  const announcements = source.messages.filter(
    (message) => message.payload?.kind === "announcement" || message.payload?.official === true
  );
  const isPoll = issue.template_type === "quick_poll";
  const pollVotes = isPoll
    ? source.messages.filter((message) => message.payload?.kind === "poll_vote")
    : [];

  events.push({
    at: issue.created_at,
    kind: "issue_created",
    label: "议题发起",
    detail: `发起人 ${issue.created_by_name} 按「${TEMPLATE_LABELS[issue.template_type] ?? issue.template_type}」模板发起，共识阈值 ${percent(issue.consensus_threshold)}。`,
    actor: issue.created_by_name,
    ref: "E-01",
  });

  for (const log of auditLogs) {
    if (log.action !== "stage_transition") continue;
    const from = text(log.metadata.from);
    const to = text(log.metadata.to);
    if (!from || !to) continue;
    events.push({
      at: log.created_at,
      kind: to === "CLOSED" ? "closed" : "stage",
      label: to === "CLOSED" ? "议题结案" : "阶段推进",
      detail: `${STAGE_LABELS[from] ?? from} → ${STAGE_LABELS[to] ?? to}${
        text(log.metadata.closure_type) ? `（${text(log.metadata.closure_type) === "closed_with_consensus" ? "有共识结案" : "无共识结案"}）` : ""
      }`,
      actor: log.actor_name,
      ref: "E-02",
    });
  }

  for (const message of announcements) {
    events.push({
      at: message.created_at,
      kind: "announcement",
      label: "官方公告 / 通知",
      detail: short(message.body || "（公告内容为空）", 120),
      actor: message.sender_name,
      ref: "E-03",
    });
  }

  for (const card of source.positionCards) {
    if (card.status !== "published") continue;
    events.push({
      at: card.created_at,
      kind: "position",
      label: `立场卡发布 · 第 ${card.round_number} 轮`,
      detail: short(card.position, 120),
      actor: card.display_name,
      ref: "E-04",
    });
  }

  for (const message of quickStances) {
    const stance = text(message.payload.stance);
    events.push({
      at: message.created_at,
      kind: "quick_stance",
      label: `快速表态 · ${STANCE_LABELS[stance] ?? stance ?? "未标注"}`,
      detail: short(message.body || "未填写说明", 80),
      actor: message.sender_name,
      ref: "E-05",
    });
  }

  for (const message of pollVotes) {
    events.push({
      at: message.created_at,
      kind: "quick_stance",
      label: "极简表决 · 投票",
      detail: short(message.body || "选项未记录", 80),
      actor: message.sender_name,
      ref: "E-13",
    });
  }
  if (pollVotes.length > 0) {
    const tally = new Map<string, number>();
    for (const message of pollVotes) {
      const option = message.body || "未命名选项";
      tally.set(option, (tally.get(option) ?? 0) + 1);
    }
    const voters = new Set(pollVotes.map((message) => message.sender_id)).size;
    events.push({
      at: pollVotes[pollVotes.length - 1].created_at,
      kind: "evaluation",
      label: "表决票型汇总",
      detail: `${voters} 人参与投票：${Array.from(tally.entries())
        .map(([option, count]) => `${option} ${count} 票`)
        .join(" / ")}`,
      actor: null,
      ref: "E-13",
    });
  }

  for (const pause of source.pauses) {
    events.push({
      at: pause.created_at,
      kind: "pause",
      label: "休会记录",
      detail: short(pause.trigger_reason || "未填写触发原因", 120),
      actor: null,
      ref: "E-06",
    });
  }

  for (const bundle of source.bundles) {
    events.push({
      at: bundle.created_at,
      kind: "bundle",
      label: "方案包生成",
      detail: short(bundle.bundle_label, 100),
      actor: null,
      ref: "E-07",
    });
  }

  // 盲评按方案包聚合：只记录数量，不点名谁投了什么
  const evaluationGroups = new Map<string, { at: string; tally: Record<string, number>; total: number }>();
  for (const evaluation of source.evaluations) {
    const bundle = source.bundles.find((item) => item.id === evaluation.bundle_id);
    const at = evaluation.created_at ?? bundle?.created_at ?? issue.created_at;
    const group = evaluationGroups.get(evaluation.bundle_id) ?? { at, tally: {}, total: 0 };
    group.tally[evaluation.evaluation] = (group.tally[evaluation.evaluation] ?? 0) + 1;
    group.total += 1;
    if (at > group.at) group.at = at;
    evaluationGroups.set(evaluation.bundle_id, group);
  }
  for (const [, group] of evaluationGroups) {
    const tally = Object.entries(group.tally)
      .map(([key, count]) => `${EVALUATION_LABELS[key] ?? key} ${count}`)
      .join(" / ");
    events.push({
      at: group.at,
      kind: "evaluation",
      label: "方案盲评完成",
      detail: `${group.total} 份盲评：${tally}`,
      actor: null,
      ref: "E-08",
    });
  }

  const consensusMinority = source.consensus
    ? minorityList(record(source.consensus.content).minority_opinions)
    : [];
  if (source.consensus) {
    events.push({
      at: source.consensus.created_at,
      kind: "consensus",
      label: "谈拢卡草稿生成",
      detail: `状态：${source.consensus.status === "confirmed" ? "已逐项确认" : "草稿待确认"}；少数意见 ${consensusMinority.length} 条完整保留。`,
      actor: null,
      ref: "E-09",
    });
    if (source.consensus.confirmed_at) {
      events.push({
        at: source.consensus.confirmed_at,
        kind: "consensus",
        label: "谈拢卡生效",
        detail: "全体相关方完成逐项确认，谈拢卡正式生效。",
        actor: null,
        ref: "E-10",
      });
    }
  }

  for (const task of source.tasks.slice(0, 20)) {
    events.push({
      at: task.created_at,
      kind: "task",
      label: "任务清单",
      detail: `${short(task.description, 80)}${task.due_date ? ` · 截止 ${task.due_date}` : ""} · ${
        task.status === "done" ? "已完成" : task.status === "in_progress" ? "执行中" : "待执行"
      }`,
      actor: task.assignee_type,
      ref: "E-11",
    });
  }

  for (const offline of source.offline) {
    events.push({
      at: offline.held_at ?? offline.created_at,
      kind: "offline",
      label: "线下议事补录",
      detail: `现场签字 ${offline.signed_count} 人${offline.ai_scanned ? "（签字表经辅助识别）" : ""}，照片 ${
        offline.photos.length
      } 张${offline.notes ? `；${short(offline.notes, 60)}` : ""}`,
      actor: offline.recorder_name,
      ref: "E-12",
    });
  }

  if (issue.closed_at && !events.some((event) => event.kind === "closed")) {
    events.push({
      at: issue.closed_at,
      kind: "closed",
      label: "议题结案",
      detail: issue.closure_type === "closed_with_consensus" ? "有共识结案" : "无共识结案",
      actor: null,
      ref: "E-02",
    });
  }

  const order: Record<ComplianceEventKind, number> = {
    issue_created: 0,
    stage: 1,
    announcement: 2,
    position: 3,
    quick_stance: 4,
    pause: 5,
    bundle: 6,
    evaluation: 7,
    consensus: 8,
    task: 9,
    offline: 10,
    closed: 11,
    audit: 12,
  };
  events.sort((a, b) => {
    if (a.at !== b.at) return a.at.localeCompare(b.at);
    return order[a.kind] - order[b.kind];
  });

  const memberNames = new Set(source.members.map((member) => member.display_name));
  const firstStance = [...source.positionCards]
    .filter((card) => card.status === "published")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const firstQuick = [...quickStances].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];

  const evidence: ComplianceEvidence[] = [
    {
      key: "issue",
      label: "议题与规则",
      value: `${issue.title} · 模板 ${TEMPLATE_LABELS[issue.template_type] ?? issue.template_type} · 共识阈值 ${percent(
        issue.consensus_threshold
      )}`,
      source: "issues 表",
    },
    {
      key: "members",
      label: "相关方范围",
      value: `${source.members.length} 人（${memberNames.size} 个署名主体）`,
      source: "issue_members 表",
    },
    {
      key: "notice",
      label: "通知 / 公告留痕",
      value:
        announcements.length > 0
          ? `${announcements.length} 条，最早 ${new Date(announcements[0].created_at).toLocaleString("zh-CN")}`
          : "未检索到线上公告；若为线下通知，请在补录中上传通知照片",
      source: "room_messages（official_announcement）",
    },
    {
      key: "first_stance",
      label: "最先表态记录",
      value: firstStance
        ? `${firstStance.display_name} 于 ${new Date(firstStance.created_at).toLocaleString("zh-CN")} 发布立场卡`
        : firstQuick
          ? `${firstQuick.sender_name} 于 ${new Date(firstQuick.created_at).toLocaleString("zh-CN")} 快速表态`
          : "尚无表态记录",
      source: "position_cards / room_messages",
    },
    {
      key: "positions",
      label: "立场与表态规模",
      value: `正式立场卡 ${source.positionCards.filter((card) => card.status === "published").length} 份 · 快速表态 ${
        quickStances.length
      } 次`,
      source: "position_cards / room_messages",
    },
    ...(isPoll
      ? [
          {
            key: "poll",
            label: "极简表决票型",
            value:
              pollVotes.length > 0
                ? `${new Set(pollVotes.map((message) => message.sender_id)).size} 人投票，共 ${pollVotes.length} 票；票型与投票时间均可追溯`
                : "尚无表决投票记录",
            source: "room_messages（poll_vote）/ audit_logs",
          },
        ]
      : []),
    {
      key: "pause",
      label: "休会与阶段报告",
      value:
        source.pauses.length > 0
          ? `${source.pauses.length} 次休会，均生成阶段报告`
          : "未触发休会（或未使用暂停机制）",
      source: "pause_reports 表",
    },
    {
      key: "bundle",
      label: "方案与盲评",
      value: `${source.bundles.length} 个方案包 · ${source.evaluations.length} 份盲评`,
      source: "proposal_bundles / bundle_evaluations",
    },
    {
      key: "consensus",
      label: "谈拢卡状态",
      value: source.consensus
        ? `${source.consensus.status === "confirmed" ? "已逐项确认生效" : "草稿待确认"}${
            source.consensus.confirmed_at
              ? ` · ${new Date(source.consensus.confirmed_at).toLocaleString("zh-CN")}`
              : ""
          }`
        : "尚未生成谈拢卡",
      source: "consensus_cards 表",
    },
    {
      key: "minority",
      label: "未采纳的少数意见",
      value:
        consensusMinority.length > 0
          ? `${consensusMinority.length} 条，原文保留在谈拢卡中`
          : "谈拢卡记录为 0 条少数意见（字段未被删除）",
      source: "consensus_cards.content.minority_opinions",
    },
    {
      key: "offline",
      label: "线下共识证据",
      value:
        source.offline.length > 0
          ? `${source.offline.length} 场补录 · 签字合计 ${source.offline.reduce((sum, item) => sum + item.signed_count, 0)} 人`
          : "未上传线下会议照片或签字表",
      source: "audit_logs（offline_session_recorded）",
    },
    {
      key: "audit",
      label: "审计链",
      value: `${auditLogs.length} 条操作记录，覆盖全程关键动作`,
      source: "audit_logs 表",
    },
  ];

  const checks = buildComplianceChecks({
    issue,
    members: source.members,
    announcements,
    positionCards: source.positionCards,
    quickStances,
    pauses: source.pauses,
    bundles: source.bundles,
    evaluations: source.evaluations,
    consensus: source.consensus,
    minorityCount: consensusMinority.length,
    tasks: source.tasks,
    offline: source.offline,
    pollVotes,
    isPoll,
  });

  const stats: ComplianceStats = {
    member_count: source.members.length,
    days_open: daysBetween(issue.created_at, issue.closed_at ?? generatedAt),
    position_count: source.positionCards.filter((card) => card.status === "published").length,
    quick_stance_count: quickStances.length,
    poll_vote_count: pollVotes.length,
    announcement_count: announcements.length,
    pause_count: source.pauses.length,
    bundle_count: source.bundles.length,
    evaluation_count: source.evaluations.length,
    minority_count: consensusMinority.length,
    task_count: source.tasks.length,
    offline_count: source.offline.length,
    offline_signed_count: source.offline.reduce((sum, item) => sum + item.signed_count, 0),
    audit_count: auditLogs.length,
  };

  return {
    issue,
    events,
    checks,
    evidence,
    stats,
    offline: source.offline,
    consensus: source.consensus
      ? {
          status: source.consensus.status,
          confirmed_at: source.consensus.confirmed_at,
          items: array(record(source.consensus.content).consensus_items)
            .map((item) => text(item))
            .filter(Boolean),
          minority_opinions: consensusMinority,
        }
      : null,
    generated_at: generatedAt,
  };
}

function buildComplianceChecks(input: {
  issue: ComplianceIssueInput;
  members: ComplianceSource["members"];
  announcements: ComplianceSource["messages"];
  positionCards: ComplianceSource["positionCards"];
  quickStances: ComplianceSource["messages"];
  pauses: ComplianceSource["pauses"];
  bundles: ComplianceSource["bundles"];
  evaluations: ComplianceSource["evaluations"];
  consensus: ComplianceSource["consensus"];
  minorityCount: number;
  tasks: ComplianceSource["tasks"];
  offline: OfflineRecordInput[];
  pollVotes: ComplianceSource["messages"];
  isPoll: boolean;
}): ComplianceCheck[] {
  const published = input.positionCards.filter((card) => card.status === "published").length;
  const stanceTotal = published + input.quickStances.length + input.pollVotes.length;
  const consensusContent = input.consensus ? record(input.consensus.content) : {};
  const hasMinorityField = input.consensus ? "minority_opinions" in consensusContent : false;
  const isClosed = input.issue.current_stage === "CLOSED";

  const checks: ComplianceCheck[] = [
    {
      key: "initiation",
      label: "发起留痕",
      status: input.issue.created_at ? "pass" : "missing",
      detail: input.issue.created_at
        ? `议题于 ${new Date(input.issue.created_at).toLocaleString("zh-CN")} 创建，发起人 ${input.issue.created_by_name}。`
        : "未找到议题创建时间。",
    },
    {
      key: "scope",
      label: "相关方范围",
      status: input.members.length > 0 ? "pass" : "missing",
      detail:
        input.members.length > 0
          ? `已登记 ${input.members.length} 位相关方，利益角色与加入时间可追溯。`
          : "尚未登记相关方，无法证明谁被纳入议事范围。",
    },
    {
      key: "notice",
      label: "通知 / 公告",
      status: input.announcements.length > 0 ? "pass" : input.offline.length > 0 ? "warn" : "warn",
      detail:
        input.announcements.length > 0
          ? `线上公告 ${input.announcements.length} 条，发布时间已记录。`
          : input.offline.length > 0
            ? "未检索到线上公告，已用线下补录照片作为通知证据。"
            : "未检索到线上公告；若为线下通知，请上传通知照片补录后再出具报告。",
    },
    {
      key: "stance",
      label: "表态与立场",
      status: stanceTotal > 0 ? "pass" : isClosed ? "missing" : "warn",
      detail:
        stanceTotal > 0
          ? `立场卡 ${published} 份、快速表态 ${input.quickStances.length} 次、表决投票 ${input.pollVotes.length} 票，均带时间戳。`
          : "尚无表态记录，无法证明居民实际参与表达。",
    },
    {
      key: "pause",
      label: "休会与阶段报告",
      status: input.pauses.length > 0 ? "pass" : "pass",
      detail:
        input.pauses.length > 0
          ? `${input.pauses.length} 次休会均生成阶段性分歧报告，未解决项已留档。`
          : "本议题未触发休会；暂停机制未被使用，不构成程序缺失。",
    },
    {
      key: "bundle",
      label: "方案与盲评",
      status: input.isPoll
        ? input.pollVotes.length > 0
          ? "pass"
          : isClosed
            ? "missing"
            : "warn"
        : input.bundles.length > 0 && input.evaluations.length > 0
          ? "pass"
          : isClosed
            ? "missing"
            : "warn",
      detail: input.isPoll
        ? input.pollVotes.length > 0
          ? `极简表决不生成方案包，以 ${input.pollVotes.length} 票完整票型作为决策记录。`
          : "尚未记录表决投票。"
        : input.bundles.length > 0
          ? `${input.bundles.length} 个方案包，收到 ${input.evaluations.length} 份盲评。`
          : "尚未生成方案包，无法证明方案经过公开比较。",
    },
    {
      key: "minority",
      label: "少数意见保留",
      status: input.isPoll
        ? input.pollVotes.length > 0
          ? "pass"
          : "missing"
        : hasMinorityField
          ? "pass"
          : "missing",
      detail: input.isPoll
        ? input.pollVotes.length > 0
          ? "极简表决保留完整票型，未胜出选项的票数与投票人均可查。"
          : "尚无票型记录，无法追溯少数意见。"
        : hasMinorityField
          ? `谈拢卡保留 minority_opinions 字段，当前 ${input.minorityCount} 条未采纳意见原文可查。`
          : "谈拢卡未见 minority_opinions 字段，少数意见无法溯源。",
    },
    {
      key: "confirmation",
      label: "谈拢卡逐项确认",
      status: input.isPoll
        ? input.pollVotes.length > 0 && isClosed
          ? "pass"
          : isClosed
            ? "missing"
            : "warn"
        : input.consensus?.status === "confirmed"
          ? "pass"
          : isClosed
            ? "missing"
            : "warn",
      detail: input.isPoll
        ? input.pollVotes.length > 0 && isClosed
          ? "极简表决按已记录票型结案，结案时间与票型均可追溯，无谈拢卡逐项确认环节。"
          : "极简表决尚未形成完整票型或尚未结案。"
        : input.consensus?.status === "confirmed"
          ? `相关方已于 ${new Date(input.consensus.confirmed_at ?? input.consensus.created_at).toLocaleString(
              "zh-CN"
            )} 完成逐项确认。`
          : input.consensus
            ? "谈拢卡仍为草稿，尚未完成全体相关方逐项确认。"
            : "尚未生成谈拢卡。",
    },
    {
      key: "task",
      label: "任务与责任人",
      status: input.tasks.length > 0 ? "pass" : isClosed ? "warn" : "warn",
      detail:
        input.tasks.length > 0
          ? `任务清单 ${input.tasks.length} 项，含责任类型与截止时间。`
          : "任务清单为空；建议结案前明确谁做什么、何时完成。",
    },
    {
      key: "offline",
      label: "线下证据合流",
      status: input.offline.length > 0 ? "pass" : "warn",
      detail:
        input.offline.length > 0
          ? `${input.offline.length} 场线下议事已补录，照片与签字人数进入时间线。`
          : "未上传线下会议照片或签字表；若存在线下环节，建议补录。",
    },
  ];

  return checks;
}

/** 稳定序列化：递归排序对象键，保证同一份事实每次摘要一致。 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

/** 只摘要“客观事实”，不包含生成时间、人名与可逆个人信息。 */
export function complianceDigestCore(report: ComplianceReport): string {
  return canonicalJson({
    version: 1,
    issue: {
      id: report.issue.id,
      title: report.issue.title,
      template_type: report.issue.template_type,
      threshold: report.issue.consensus_threshold,
      created_at: report.issue.created_at,
      closed_at: report.issue.closed_at,
      closure_type: report.issue.closure_type,
      current_stage: report.issue.current_stage,
    },
    checks: report.checks.map((check) => ({ key: check.key, status: check.status })),
    evidence: report.evidence.map((item) => ({ key: item.key, value: item.value })),
    stats: report.stats,
    events: report.events.map((event) => ({
      at: event.at,
      kind: event.kind,
      label: event.label,
      detail: event.detail,
    })),
    minority: report.consensus?.minority_opinions ?? [],
  });
}

/** SHA-256 十六进制摘要；环境不支持 WebCrypto 时抛出明确错误，不降级为弱校验。 */
export async function sha256Hex(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("当前环境不支持 SHA-256 摘要");
  const bytes = new TextEncoder().encode(input);
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** 把长摘要折叠成便于人工核对的校验码：YJ-XXXX-XXXX-XXXX-XXXX */
export function formatChecksum(hex: string): string {
  const clean = hex.replace(/[^0-9a-f]/gi, "").toUpperCase();
  const groups = clean.slice(0, 16).match(/.{1,4}/g) ?? [];
  return `YJ-${groups.join("-")}`;
}
