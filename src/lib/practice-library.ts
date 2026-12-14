/**
 * 第五十五阶段：跨社区「抄作业」中心的纯函数层。
 *
 * 只把“能复用的议事结构”打包出去：阶段设置、讨论框架、量化指标、谈拢卡模板骨架。
 * 立场卡原文、盲评结果、投票比例、同意方名单、共识结论一律不进入公开包，
 * 也从结构上禁止字段出现，避免把别人家的决议伪装成本小区的决议。
 */
import type { InterestMetric } from "@/lib/interest-metrics";

export interface PracticeStats {
  member_bucket: string;
  rounds: number;
  pauses: number;
  days: number;
  task_count: number;
}

export interface PracticeStageTip {
  stage: string;
  tip: string;
}

export interface PracticeConsensusSkeleton {
  item_count: number;
  condition_count: number;
  minority_rule: string;
  review_plan_hint: string;
}

export interface PracticePack {
  /** 公开库里的唯一 ID（由服务端写入 audit_logs.id） */
  id?: string;
  title: string;
  summary: string;
  template_type: string;
  tags: string[];
  community_label: string;
  published_at?: string;
  consensus_threshold: number;
  framework: string;
  metrics: InterestMetric[];
  stage_playbook: PracticeStageTip[];
  consensus_skeleton: PracticeConsensusSkeleton;
  stats: PracticeStats;
  /** 仅用于服务端去重，不下发给其他社区的列表 */
  source_issue_id?: string;
}

export interface PracticeBuildInput {
  issue: {
    id: string;
    title: string;
    description: string | null;
    template_type: string;
    consensus_threshold: number;
    positioning_round: number;
    created_at: string;
    closed_at: string | null;
  };
  communityName: string;
  metrics: InterestMetric[];
  pauses: Array<{ trigger_reason: string }>;
  tasks: Array<{ description: string }>;
  consensus: { content: Record<string, unknown> } | null;
  stageTransitions: Array<{ from: string; to: string }>;
}

const TEMPLATE_LABEL: Record<string, string> = {
  resource_allocation: "资源分配",
  behavior_norms: "行为规约",
  public_funds: "公共资金",
  quick_poll: "极简表决",
};

const STAGE_TIPS: Record<string, string> = {
  FRAMING: "先把事实、受影响人群和三层分歧摆清楚，再谈方案。",
  POSITIONING: "要求每位相关方写清「主张 + 理由 + 可接受条件边界」，三者缺一不可。",
  HYBRIDIZING: "从各方条件边界里组合出 2–4 个方案包，先盲评方案，不评价人。",
  CONSOLIDATING: "逐项确认谈拢卡，未采纳的少数意见必须原文保留。",
  CLOSED: "把任务清单落到具体责任人，约定复盘时间。",
  PAUSED: "休会不是失败：先补关键事实，再带着阶段报告回来。",
};

const FORBIDDEN_KEYS = [
  "position_cards",
  "positions",
  "evaluations",
  "votes",
  "vote_result",
  "agreeing_parties",
  "consensus_items_content",
  "minority_opinions",
];

/** 脱敏：去掉小区名、门牌号、手机号、身份证号，保留可复用的结构信息。 */
export function maskPracticeText(value: string, communityName: string): string {
  let result = value ?? "";
  if (communityName) {
    result = result.split(communityName).join("某社区");
    const shortName = communityName.replace(/(小区|社区|花园|苑)$/u, "");
    if (shortName && shortName.length >= 2) result = result.split(shortName).join("某社区");
  }
  result = result.replace(/1[3-9]\d{9}/g, "1XXXXXXXXXX");
  result = result.replace(/\b\d{15,18}[0-9Xx]?\b/g, "XXXXXXXXXXXXXXXX");
  result = result.replace(/(\d+)\s*号楼/g, "X号楼");
  result = result.replace(/(\d+)\s*栋/g, "X栋");
  result = result.replace(/(\d+)\s*单元/g, "X单元");
  result = result.replace(/(\d+)\s*室/g, "X室");
  return result.replace(/\s+/g, " ").trim();
}

function bucketMembers(count: number): string {
  if (count <= 0) return "未记录";
  if (count <= 5) return "5 人以内";
  if (count <= 10) return "6–10 人";
  if (count <= 20) return "11–20 人";
  if (count <= 50) return "21–50 人";
  return "50 人以上";
}

function daysBetween(start: string, end: string | null): number {
  const from = new Date(start).getTime();
  const to = new Date(end ?? Date.now()).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 1;
  return Math.max(1, Math.ceil((to - from) / 86400000));
}

function extractTags(title: string, templateType: string): string[] {
  const words = title
    .replace(/[：:，,。.、；;（）()【】\[\]]/g, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2 && word.length <= 8);
  const tags = [TEMPLATE_LABEL[templateType] ?? templateType, ...words].filter(Boolean);
  return Array.from(new Set(tags)).slice(0, 4);
}

/**
 * 从真实结案议题提取公开实践包。
 * member_count 由调用方通过 metrics 无法获得，故从 stats 外部传入更准确。
 */
export function buildPracticePack(input: PracticeBuildInput & { memberCount: number }): PracticePack {
  const { issue } = input;
  const communityLabel = "某社区（已脱敏）";
  const maskedTitle = maskPracticeText(issue.title, input.communityName).slice(0, 80) || "未命名协商案例";
  const maskedDescription = maskPracticeText(issue.description ?? "", input.communityName).slice(0, 1200);

  const consensusContent = input.consensus?.content ?? {};
  const itemCount = Array.isArray(consensusContent.consensus_items)
    ? consensusContent.consensus_items.length
    : 0;
  const conditionCount = Array.isArray(consensusContent.conditions)
    ? consensusContent.conditions.length
    : 0;

  const pauseTips = input.pauses
    .map((pause) => maskPracticeText(pause.trigger_reason, input.communityName))
    .filter(Boolean)
    .slice(0, 2);
  const stagePlaybook = Array.from(
    new Set(input.stageTransitions.map((transition) => transition.to))
  )
    .filter((stage) => STAGE_TIPS[stage])
    .map((stage) => ({
      stage,
      tip:
        stage === "PAUSED" && pauseTips.length > 0
          ? `${STAGE_TIPS[stage]}（本案例休会原因：${pauseTips.join("；")}）`
          : STAGE_TIPS[stage],
    }));

  // 部分议题是走快捷流程结案的，可能没有逐阶段审计记录；此时给出该模板的标准四阶玩法，
  // 保证复刻出来的议题仍然有可用的阶段设置，而不是一段空白。
  const resolvedPlaybook =
    stagePlaybook.length > 0
      ? stagePlaybook
      : ["FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING"].map((stage) => ({
          stage,
          tip: STAGE_TIPS[stage],
        }));

  const stats: PracticeStats = {
    member_bucket: bucketMembers(input.memberCount),
    rounds: Math.max(1, issue.positioning_round),
    pauses: input.pauses.length,
    days: daysBetween(issue.created_at, issue.closed_at),
    task_count: input.tasks.length,
  };

  return {
    title: maskedTitle,
    summary: [
      `${TEMPLATE_LABEL[issue.template_type] ?? issue.template_type}类议题`,
      `${stats.member_bucket}参与`,
      `${stats.rounds} 轮立场表达`,
      stats.pauses > 0 ? `经历 ${stats.pauses} 次休会` : "未触发休会",
      `${stats.days} 天结案`,
    ].join(" · "),
    template_type: issue.template_type,
    tags: extractTags(maskedTitle, issue.template_type),
    community_label: communityLabel,
    consensus_threshold: issue.consensus_threshold,
    framework: maskedDescription || "该案例未保留议题描述，复刻后请由本小区主持人补全讨论框架。",
    metrics: input.metrics.map((metric) => ({
      ...metric,
      label: maskPracticeText(metric.label, input.communityName),
      description: maskPracticeText(metric.description, input.communityName),
    })),
    stage_playbook: resolvedPlaybook,
    consensus_skeleton: {
      item_count: itemCount,
      condition_count: conditionCount,
      minority_rule: "谈拢卡必须逐项由相关方确认，并完整保留未采纳的少数意见及理由，不得删除或弱化。",
      review_plan_hint:
        input.tasks.length > 0
          ? `原案例设有 ${input.tasks.length} 项执行任务，建议复刻时约定首轮复盘时间。`
          : "建议结案时明确复盘时间与责任人。",
    },
    stats,
    source_issue_id: issue.id,
  };
}

/** 结构校验：公开包一旦携带立场、投票或共识结论字段，直接拒绝发布/复刻。 */
export function validatePracticePack(raw: unknown): { ok: true; pack: PracticePack } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!value) return { ok: false, errors: ["实践包格式不正确"] };

  for (const key of FORBIDDEN_KEYS) {
    if (key in value) errors.push(`公开包不得包含字段：${key}`);
  }

  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!title) errors.push("缺少案例标题");
  if (title.length > 80) errors.push("案例标题过长");
  const templateType = typeof value.template_type === "string" ? value.template_type : "";
  if (!templateType) errors.push("缺少议题模板类型");
  const threshold = Number(value.consensus_threshold);
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) errors.push("共识阈值不合法");

  const framework = typeof value.framework === "string" ? value.framework.trim() : "";
  if (!framework) errors.push("缺少讨论框架");

  const metrics = Array.isArray(value.metrics)
    ? value.metrics.filter(
        (metric): metric is InterestMetric =>
          Boolean(metric) &&
          typeof metric === "object" &&
          typeof (metric as InterestMetric).id === "string" &&
          typeof (metric as InterestMetric).label === "string"
      )
    : [];
  if (metrics.length > 12) errors.push("量化指标过多");

  const stagePlaybook = Array.isArray(value.stage_playbook)
    ? value.stage_playbook
        .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>) : null))
        .filter((item): item is Record<string, unknown> => Boolean(item))
        .map((item) => ({
          stage: typeof item.stage === "string" ? item.stage : "",
          tip: typeof item.tip === "string" ? item.tip : "",
        }))
        .filter((item) => item.stage && item.tip)
    : [];

  const skeletonRaw =
    value.consensus_skeleton && typeof value.consensus_skeleton === "object"
      ? (value.consensus_skeleton as Record<string, unknown>)
      : {};

  const statsRaw = value.stats && typeof value.stats === "object" ? (value.stats as Record<string, unknown>) : {};

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    pack: {
      id: typeof value.id === "string" ? value.id : undefined,
      title,
      summary: typeof value.summary === "string" ? value.summary.slice(0, 200) : "",
      template_type: templateType,
      tags: Array.isArray(value.tags)
        ? (value.tags as unknown[]).filter((tag): tag is string => typeof tag === "string").slice(0, 6)
        : [],
      community_label: typeof value.community_label === "string" ? value.community_label : "某社区（已脱敏）",
      published_at: typeof value.published_at === "string" ? value.published_at : undefined,
      consensus_threshold: threshold,
      framework,
      metrics: metrics.slice(0, 12),
      stage_playbook: stagePlaybook.slice(0, 8),
      consensus_skeleton: {
        item_count: Number(skeletonRaw.item_count) || 0,
        condition_count: Number(skeletonRaw.condition_count) || 0,
        minority_rule:
          typeof skeletonRaw.minority_rule === "string"
            ? skeletonRaw.minority_rule
            : "谈拢卡必须完整保留未采纳的少数意见及理由。",
        review_plan_hint:
          typeof skeletonRaw.review_plan_hint === "string" ? skeletonRaw.review_plan_hint : "结案时约定复盘时间。",
      },
      stats: {
        member_bucket: typeof statsRaw.member_bucket === "string" ? statsRaw.member_bucket : "未记录",
        rounds: Number(statsRaw.rounds) || 1,
        pauses: Number(statsRaw.pauses) || 0,
        days: Number(statsRaw.days) || 1,
        task_count: Number(statsRaw.task_count) || 0,
      },
      source_issue_id: typeof value.source_issue_id === "string" ? value.source_issue_id : undefined,
    },
  };
}

/** 复刻时生成的议题描述：明确“这是别人的结构，不是本小区的结论”。 */
export function buildCloneDescription(pack: PracticePack, origin: string): string {
  const metricsLine =
    pack.metrics.length > 0
      ? `预置 ${pack.metrics.length} 个可量化指标默认值，需本小区居民滑动到真实底线。`
      : "本案例未预置量化指标。";
  return [
    `【跨社区复刻】本议题结构来自 ${origin} 的公开实践案例《${pack.title}》。`,
    "",
    "一、讨论框架（原案例脱敏后保留）",
    pack.framework,
    "",
    "二、阶段玩法",
    ...pack.stage_playbook.map((item) => `· ${item.stage}：${item.tip}`),
    "",
    "三、谈拢卡模板要求",
    `· 原案例共识事项 ${pack.consensus_skeleton.item_count} 条、条件 ${pack.consensus_skeleton.condition_count} 条；复刻后必须按本小区实际重新谈。`,
    `· ${pack.consensus_skeleton.minority_rule}`,
    `· ${pack.consensus_skeleton.review_plan_hint}`,
    "",
    "四、边界说明",
    "本复刻只复制议事结构与指标默认值，不包含原案例的立场卡、投票结果或共识结论；",
    "所有结论必须由本小区相关方重新表达并逐项确认后才生效。",
    "",
    `（${metricsLine}）`,
  ].join("\n");
}

export function practiceKey(pack: PracticePack): string {
  return `${pack.template_type}|${pack.title}|${pack.consensus_threshold}`;
}
