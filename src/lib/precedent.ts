/**
 * 第六十一阶段：社区治理判例库（纯函数，可单测）。
 *
 * 判例不是判决：它只记录「本小区当时遇到什么、卡在哪、靠什么条件谈拢、走了哪些程序」，
 * 供小议在下一次梳理分歧时引用。真实性与来源议题必须始终可见，居委会核实前不算正式判例。
 */

export type PrecedentTrigger = "consensus" | "resume" | "redline";

export type PrecedentStatus = "pending" | "verified";

export interface PrecedentConsensus {
  items: string[];
  conditions: string[];
  minority: Array<{ opinion?: string; reason?: string }>;
}

export interface PrecedentPause {
  reason: string;
  unresolved: string[];
}

export interface PrecedentRedline {
  codes: string[];
  titles: string[];
}

export interface PrecedentDraft {
  title: string;
  scenario: string;
  stuck_points: string[];
  compromise: string[];
  procedure: string[];
  trigger: PrecedentTrigger;
  source_issue_id: string;
  source_issue_title: string;
  content: string;
}

export interface PrecedentRecord extends PrecedentDraft {
  id: string;
  community_id: string;
  status: PrecedentStatus;
  created_at: string;
  verified_at: string | null;
}

export interface PrecedentInput {
  trigger: PrecedentTrigger;
  issue: { id: string; title: string; template_type?: string | null; description?: string | null };
  consensus?: PrecedentConsensus | null;
  pause?: PrecedentPause | null;
  redline?: PrecedentRedline | null;
}

function clean(items: Array<string | null | undefined>): string[] {
  return [...new Set(items.map((item) => (item ?? "").trim()).filter((item) => item.length > 0))];
}

/** 同一议题同一触发只沉淀一条判例：用作去重键 */
export function precedentKey(trigger: PrecedentTrigger, issueId: string): string {
  return `${trigger}:${issueId}`;
}

export function buildPrecedent(input: PrecedentInput): PrecedentDraft | null {
  const { issue, consensus, pause, redline } = input;
  const base = {
    trigger: input.trigger,
    source_issue_id: issue.id,
    source_issue_title: issue.title,
  };

  if (input.trigger === "redline") {
    if (!redline || redline.codes.length === 0) return null;
    const stuck = clean(redline.titles).slice(0, 4);
    const procedure = clean([
      "业主参与表决需达到「双过半」",
      "维修基金不得用于私人区域",
      "预算 1 万元以上应至少取得 2 家书面报价",
    ]);
    const draft = {
      ...base,
      title: `红线拦截：${issue.title}`,
      scenario:
        issue.description?.trim() ||
        `「${issue.title}」在导出红头纪要前触发程序合规红线，系统拒绝出具纪要。`,
      stuck_points: stuck.length > 0 ? stuck : ["程序未补齐，无法形成有效决议"],
      compromise: ["先补齐参与率与比价材料，再重新提交审议"],
      procedure,
      content: "",
    };
    return { ...draft, content: composeContent(draft) };
  }

  if (!consensus || consensus.items.length === 0) return null;
  const stuck = clean([
    ...consensus.minority.map((item) => item.opinion ?? ""),
    ...(pause?.unresolved ?? []),
  ]).slice(0, 4);
  const compromise = clean([...consensus.conditions, ...consensus.minority.map((item) => item.reason ?? "")]).slice(
    0,
    4
  );
  const procedure = clean([
    "相关方逐项确认谈拢卡后才生效",
    "未采纳的少数意见及理由必须写入谈拢卡",
    "任务清单明确责任人与时间节点",
    ...(pause ? ["暂停不等于失败，复会前补齐缺失信息"] : []),
  ]);
  const draft = {
    ...base,
    title: `判例：${issue.title}`,
    scenario:
      issue.description?.trim() ||
      `本小区就「${issue.title}」完成了一轮议事，最终形成可执行共识。`,
    stuck_points: stuck.length > 0 ? stuck : ["各方对分摊与执行顺序存在分歧"],
    compromise: compromise.length > 0 ? compromise : consensus.items.slice(0, 3),
    procedure,
    content: "",
  };
  return { ...draft, content: composeContent(draft) };
}

function composeContent(draft: Omit<PrecedentDraft, "content">): string {
  return [
    `适用场景：${draft.scenario}`,
    `当时卡点：${draft.stuck_points.join("；") || "无记录"}`,
    `妥协条件：${draft.compromise.join("；") || "无记录"}`,
    `程序要求：${draft.procedure.join("；")}`,
    `来源议题：${draft.source_issue_title}（${draft.source_issue_id}）`,
  ].join("\n");
}

/** 判例与新议题的相关度：同模板 + 关键词重合，用于 FRAMING 阶段主动引用 */
export function precedentScore(
  precedent: Pick<PrecedentRecord, "title" | "scenario" | "stuck_points" | "compromise" | "source_issue_title">,
  query: { templateType?: string | null; templateLabel?: string | null; text: string }
): number {
  const haystack = [
    precedent.title,
    precedent.scenario,
    precedent.stuck_points.join(" "),
    precedent.compromise.join(" "),
  ]
    .join(" ")
    .toLowerCase();
  const text = query.text.toLowerCase();
  let score = 0;
  if (query.templateLabel && haystack.includes(query.templateLabel.toLowerCase())) score += 3;
  // 中文按 2 字切片做粗粒度重合，避免依赖分词
  const grams = new Set<string>();
  for (let i = 0; i < text.length - 1; i += 1) {
    const gram = text.slice(i, i + 2).trim();
    if (gram.length === 2) grams.add(gram);
  }
  for (const gram of grams) {
    if (haystack.includes(gram)) score += 1;
  }
  return score;
}

/** 给居民看的小议引用话术：必须带年份与来源，避免“AI 编案例” */
export function precedentQuote(precedent: PrecedentRecord, now: Date = new Date()): string {
  const year = new Date(precedent.created_at).getFullYear() || now.getFullYear();
  const stuck = precedent.stuck_points[0] ?? "关键条件没谈拢";
  const compromise = precedent.compromise[0] ?? "先把信息补齐再谈分摊";
  return `咱们小区 ${year} 年处理过类似的事（${precedent.source_issue_title}），当时卡在「${stuck}」，最后靠「${compromise}」谈拢。这次要不要沿用？`;
}

/** 小议引用判例前必须声明：未经居委会核实，只能作参考 */
export function precedentTrustLabel(status: PrecedentStatus): string {
  return status === "verified" ? "居委会已核实" : "待核实 · 仅作参考";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function normalizePrecedentRecord(
  id: string,
  metadata: unknown,
  createdAt: string,
  verifiedAt: string | null
): PrecedentRecord | null {
  if (!metadata || typeof metadata !== "object") return null;
  const record = metadata as Record<string, unknown>;
  const sourceIssueId = text(record.source_issue_id);
  if (!sourceIssueId) return null;
  const trigger = record.trigger;
  if (trigger !== "consensus" && trigger !== "resume" && trigger !== "redline") return null;
  return {
    id,
    community_id: text(record.community_id),
    title: text(record.title) || "社区判例",
    scenario: text(record.scenario),
    stuck_points: stringArray(record.stuck_points),
    compromise: stringArray(record.compromise),
    procedure: stringArray(record.procedure),
    trigger,
    source_issue_id: sourceIssueId,
    source_issue_title: text(record.source_issue_title) || "来源议题",
    status: verifiedAt ? "verified" : "pending",
    created_at: createdAt,
    verified_at: verifiedAt,
    content: text(record.content),
  };
}
