import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { getIssueBudgets } from "@/lib/server/resource-store";
import { estimateBundleBudget } from "@/lib/resource-pool";
import { chatJsonDetailed, isAiUnavailable } from "@/lib/llm";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { BYOK_REQUIRED_MESSAGE, providerFromOutcome } from "@/lib/agent-source";
import { hasVerdictLanguage, inspectUserPrompt, pickShape } from "@/lib/ai-guard";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { getIssueScope, getIssueScopeMap } from "@/lib/server/grid-store";
import { sharesBuilding } from "@/lib/grid";
import {
  buildSandboxConclusion,
  buildSandboxFallback,
  critiqueHints,
  isSandboxPersona,
  sandboxDifficulty,
  sandboxPersona,
  type SandboxTurn,
} from "@/lib/sandbox";
import {
  buildEmotionalCare,
  buildTacticalDraft,
  guessSubtext,
  isEmotionalOutburst,
  needsEmotionalCare,
} from "@/lib/companion-advisor";

const EXPRESSION_LABELS: Record<string, string> = {
  direct: "直接简洁",
  gentle: "温和委婉",
  facts_first: "先讲事实",
  feelings_first: "先讲感受",
};

const STAGE_LABELS: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案讨论",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

/** 各阶段的可执行引导模板：用户说“不知道怎么说”时，直接给可填入公屏的骨架 */
const STAGE_PLAYBOOK: Record<string, { focus: string; template: string; checks: string[] }> = {
  DRAFT: {
    focus: "先补事实，不急着下结论",
    template: "我同意改造，但我发现目前XX地方存在隐患，想先请大家一起确认一下具体情况。",
    checks: ["具体位置", "具体隐患", "希望谁来核实"],
  },
  FRAMING: {
    focus: "先补事实，不急着提方案",
    template: "我同意改造，但我发现目前XX地方存在隐患，想先请大家一起确认一下具体情况。",
    checks: ["具体位置", "具体隐患", "希望谁来核实"],
  },
  POSITIONING: {
    focus: "亮明底线：满足什么条件就同意",
    template: "只要满足XX条件，我就同意。比如施工时间、费用分摊或补偿方式写清楚，我就没有异议。",
    checks: ["时间/费用/补偿", "谁来承担", "可接受的替代方案"],
  },
  HYBRIDIZING: {
    focus: "重点挑方案里没写清楚的责任",
    template: "方案A虽然好，但没写明后期谁出钱维护。如果这一点补上，我愿意继续谈。",
    checks: ["维保责任", "费用分摊", "施工期影响补偿"],
  },
  CONSOLIDATING: {
    focus: "签字前复核少数意见和后续任务",
    template: "我同意，但前提是刚才提到的XX必须写进后续任务里，并写明负责人和时间。",
    checks: ["少数意见是否被记录", "任务负责人与时间", "复盘安排"],
  },
  PAUSED: {
    focus: "先补关键事实，再恢复讨论",
    template: "我先补充一条事实：XX。等这条核实清楚，我们再继续谈方案。",
    checks: ["缺失的关键信息", "由谁核实", "什么时候恢复"],
  },
  PAUSED_REPORT: {
    focus: "围绕阶段报告补齐缺口",
    template: "我看过阶段报告了，想补充XX，并建议下一步先解决XX。",
    checks: ["报告里列出的缺失信息", "仍卡住的核心矛盾"],
  },
  CLOSED: {
    focus: "复盘执行情况，不翻旧账",
    template: "关于已经谈拢的事项，我想确认一下XX任务的执行进度。",
    checks: ["任务进度", "复盘时间"],
  },
};

function stagePlaybook(stage: string) {
  return STAGE_PLAYBOOK[stage] ?? STAGE_PLAYBOOK.FRAMING;
}

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

function shorten(value: string, max = 120): string {
  const text = value.trim().replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 200));
}

/** 只接受用户与助手的纯文本轮次，避免把任意结构塞进模型上下文 */
function sanitizeHistory(value: unknown): HistoryTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: HistoryTurn[] = [];
  for (const item of value.slice(-8)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    if (raw.role !== "user" && raw.role !== "assistant") continue;
    if (typeof raw.content !== "string" || !raw.content.trim()) continue;
    turns.push({ role: raw.role, content: raw.content.trim().slice(0, 600) });
  }
  return turns;
}

interface BundleComparison {
  title: string;
  columns: string[];
  rows: Array<{ label: string; values: string[] }>;
  note: string;
}

function conditionTextOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["text", "condition", "label", "value", "description"]) {
      if (typeof record[key] === "string") return (record[key] as string).trim();
    }
  }
  return "";
}

/** 方案盲评阶段的 A/B 对比：预算、满足群体、潜在风险，三行结构化输出 */
async function buildBundleComparison(
  admin: ReturnType<typeof createAdminClient>,
  issueId: string
): Promise<BundleComparison | null> {
  const { data: bundles } = await admin
    .from("proposal_bundles")
    .select("bundle_label, satisfies, unmet")
    .eq("issue_id", issueId)
    .order("created_at", { ascending: true })
    .limit(2);
  if (!bundles || bundles.length < 2) return null;

  const budgetMap = await getIssueBudgets(admin, [issueId]);
  const cap = budgetMap.get(issueId) ?? null;

  const texts = (rows: unknown, limit: number) =>
    (Array.isArray(rows) ? rows : [])
      .map(conditionTextOf)
      .filter(Boolean)
      .slice(0, limit)
      .join("；") || "材料中未列出";

  const budgets = bundles.map((bundle) => {
    const satisfies = Array.isArray(bundle.satisfies) ? bundle.satisfies : [];
    const unmet = Array.isArray(bundle.unmet) ? bundle.unmet : [];
    const estimate = estimateBundleBudget(cap, satisfies.length, satisfies.length + unmet.length);
    return estimate.amount ? `约 ${Math.round(estimate.amount / 10000)} 万元` : "未测算";
  });

  return {
    title: "方案对比",
    columns: bundles.map((bundle) => String(bundle.bundle_label)),
    rows: [
      { label: "预算差异", values: budgets },
      { label: "满足的群体", values: bundles.map((bundle) => texts(bundle.satisfies, 3)) },
      { label: "潜在风险", values: bundles.map((bundle) => texts(bundle.unmet, 3)) },
    ],
    note: "对比只基于方案材料，不代表推荐哪个；最终仍由相关方自己判断。",
  };
}

function buildFallback(message: string, counterpartSummary: string, stage: string) {
  const quote = shorten(message, 50);
  const playbook = stagePlaybook(stage);
  const stageLabel = STAGE_LABELS[stage] ?? "当前阶段";
  // 情绪化、攻击性表达：不跟着骂，也不劝忍，先把“人”换成“事”再给战术原话
  if (isEmotionalOutburst(message)) {
    return {
      counterpart_summary: counterpartSummary,
      reply:
        "我先接住你这口气：你不是不讲理，你是担心自己的生活被忽略。可一旦说“这帮人真自私”，对方只会跟你争态度，没人再听你的具体影响。把“人”换成“事”，你的话才有分量。",
      suggestion: buildTacticalDraft(),
    };
  }
  return {
    counterpart_summary: counterpartSummary,
    reply: `议小伴听到你的着急了。现在是「${stageLabel}」阶段，${playbook.focus}。你可以先按下面这个骨架说，把 XX 换成你自己的具体情况；发不发、怎么改都由你决定。`,
    suggestion: playbook.template + (quote ? `\n（我想补充的是：${quote}）` : ""),
  };
}

function buildCounterpartSummary(
  rows: Array<{ body: unknown; payload: unknown; message_type: unknown; sender_id?: unknown }> | null,
  userId: string
): string {
  const sorted = (rows ?? []).slice().reverse();
  for (const row of sorted) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (payload.author_name === "小议" || payload.host_ai === true) continue;
    if (row.sender_id === userId) continue;
    const body = typeof row.body === "string" ? row.body.trim() : "";
    if (!body) continue;
    return `对方最近在说：「${shorten(body, 80)}」。你可以先回应这一点，再提出自己的条件。`;
  }
  return "议见厅里暂时还没有可参考的他人发言。可以先说出你的主张和可接受条件。";
}

/* ------------------------- 社区记忆检索（对话式 RAG） ------------------------- */

export interface MemoryCitation {
  type: "issue" | "kb";
  id: string;
  title: string;
  href: string;
  snippet: string;
  pending?: boolean;
}

interface MemoryHit extends MemoryCitation {
  outcome: string;
  facts: string[];
}

const MEMORY_PATTERN =
  /(去年|前年|今年|上个月|之前|以前|历史|上次|曾经|当时|最早|花了多少|多少钱|费用|预算|资金|维修基金|余额|还剩|怎么分|怎么处理|怎么解决|案例|谈成|搁置|休会)/;

function isMemoryQuestion(text: string): boolean {
  return MEMORY_PATTERN.test(text);
}

/** 把问题拆成 2 字中文片段与英文数字词，用于对本地归档做关键词打分（无需向量服务也能用） */
const STOP_GRAMS = new Set(["小区", "咱们", "我们", "社区", "这个", "那个", "怎么", "什么", "多少", "一个", "可以", "议题"]);

function queryGrams(query: string): string[] {
  const grams = new Set<string>();
  const cleaned = query.toLowerCase().replace(/[，。！？、；：""''（）()《》\s,.!?;:]/g, " ");
  for (const chunk of cleaned.split(" ")) {
    if (!chunk) continue;
    if (/[\u4e00-\u9fa5]/.test(chunk)) {
      for (let i = 0; i < chunk.length - 1; i += 1) {
        const gram = chunk.slice(i, i + 2);
        if (!STOP_GRAMS.has(gram)) grams.add(gram);
      }
    } else if (chunk.length >= 2) {
      grams.add(chunk);
    }
  }
  return [...grams].slice(0, 40);
}

function scoreText(text: string, grams: string[], weight = 1): number {
  if (!text || grams.length === 0) return 0;
  const lower = text.toLowerCase();
  let score = 0;
  for (const gram of grams) if (lower.includes(gram)) score += weight;
  return score;
}

function cycleDays(created: string | null, closed: string | null): number | null {
  if (!created || !closed) return null;
  const start = new Date(created).getTime();
  const end = new Date(closed).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.max(1, Math.round((end - start) / 86400000));
}

function outcomeText(stage: string, closureType: string | null): string {
  if (stage === "CLOSED") {
    return closureType === "closed_with_consensus" ? "达成共识结案" : "未达成共识结案";
  }
  return "休会搁置";
}

async function retrieveCommunityMemory(
  admin: ReturnType<typeof createAdminClient>,
  communityId: string,
  issueId: string,
  message: string
): Promise<{ hits: MemoryHit[]; context: string }> {
  const grams = queryGrams(message);
  const asksMoney = /(钱|费用|预算|资金|多少|成本|花费)/.test(message);

  const [{ data: issueRows }, { data: kbRows }] = await Promise.all([
    admin
      .from("issues")
      .select("id, title, description, current_stage, closure_type, created_at, closed_at")
      .in("current_stage", ["CLOSED", "PAUSED_REPORT", "PAUSED"])
      .order("updated_at", { ascending: false })
      .limit(200),
    admin
      .from("kb_entries")
      .select("id, layer, title, content, review_status, community_id")
      .eq("community_id", communityId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const issueList = issueRows ?? [];
  const [communityMap, currentScope, issueScopeMap] = await Promise.all([
    getIssueCommunityMap(admin, issueList.map((row) => row.id as string)),
    getIssueScope(admin, issueId),
    getIssueScopeMap(admin, issueList.map((row) => row.id as string)),
  ]);
  const scopedIssues = issueList.filter(
    (row) =>
      resolveIssueCommunity(row.id as string, communityMap) === communityId &&
      sharesBuilding(
        currentScope,
        issueScopeMap.get(row.id as string) ?? {
          issue_id: row.id as string,
          scope: "community",
          buildings: [],
        }
      )
  );

  const rankedIssues = scopedIssues
    .map((row) => {
      const text = `${row.title ?? ""} ${row.description ?? ""}`;
      let score = scoreText(text, grams, 1) + scoreText(row.title as string, grams, 2);
      if (asksMoney && /(元|费用|预算|资金|万元|维修基金)/.test(text)) score += 2;
      return { row, score };
    })
    .sort((a, b) => b.score - a.score);

  const hasKeywordHit = rankedIssues.some((item) => item.score > 0);
  const pickedIssues = (hasKeywordHit ? rankedIssues.filter((item) => item.score > 0) : rankedIssues).slice(0, 3);

  const issueHits: MemoryHit[] = [];
  for (const { row } of pickedIssues) {
    const [{ data: consensus }, { data: pause }] = await Promise.all([
      admin
        .from("consensus_cards")
        .select("content, status")
        .eq("issue_id", row.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("pause_reports")
        .select("trigger_reason, unresolved, missing_info")
        .eq("issue_id", row.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const content = (consensus?.content ?? null) as {
      consensus_items?: unknown;
      conditions?: unknown;
      minority_opinions?: unknown;
    } | null;
    const items = Array.isArray(content?.consensus_items)
      ? (content!.consensus_items as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    const conditions = Array.isArray(content?.conditions)
      ? (content!.conditions as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    const minority = Array.isArray(content?.minority_opinions)
      ? (content!.minority_opinions as Array<{ opinion?: string; reason_not_adopted?: string }>)
          .map((item) => (item?.opinion ?? "").trim())
          .filter(Boolean)
      : [];

    const days = cycleDays(row.created_at as string, (row.closed_at as string | null) ?? null);
    const facts: string[] = [];
    facts.push(`结果：${outcomeText(row.current_stage as string, (row.closure_type as string | null) ?? null)}${days ? `，历时约 ${days} 天` : ""}`);
    if (items.length) facts.push(`最终共识：${items.slice(0, 4).join("；")}`);
    if (conditions.length) facts.push(`同意条件：${conditions.slice(0, 3).join("；")}`);
    if (minority.length) facts.push(`未采纳的少数意见：${minority.slice(0, 2).join("；")}`);
    if (pause?.missing_info) facts.push(`当时缺失的关键信息：${pause.missing_info as string}`);
    if (pause?.trigger_reason) facts.push(`曾暂停原因：${pause.trigger_reason as string}`);

    const snippet = facts.join("；").slice(0, 220);
    issueHits.push({
      type: "issue",
      id: row.id as string,
      title: row.title as string,
      href: `/issue/${row.id}/minutes`,
      snippet,
      outcome: outcomeText(row.current_stage as string, (row.closure_type as string | null) ?? null),
      facts,
    });
  }

  const rankedKb = (kbRows ?? [])
    .map((row) => {
      const text = `${row.title ?? ""} ${row.content ?? ""}`;
      let score = scoreText(text, grams, 1) + scoreText(row.title as string, grams, 2);
      if (asksMoney && /(元|费用|预算|资金|万元)/.test(text)) score += 2;
      return { row, score };
    })
    .sort((a, b) => b.score - a.score);
  const kbPicked = (rankedKb.some((item) => item.score > 0) ? rankedKb.filter((i) => i.score > 0) : rankedKb).slice(0, 3);

  const kbHits: MemoryHit[] = kbPicked.map(({ row }) => ({
    type: "kb",
    id: row.id as string,
    title: row.title as string,
    href: `/kb?entry=${row.id}`,
    snippet: ((row.content as string | null) ?? "").replace(/\s+/g, " ").slice(0, 180),
    pending: (row.review_status as string | null) === "pending",
    outcome: "知识库",
    facts: [],
  }));

  const hits = [...issueHits, ...kbHits].slice(0, 5);
  const context = hits
    .map((hit, index) =>
      hit.type === "issue"
        ? `${index + 1}. 历史议题《${hit.title}》｜${hit.outcome}：${hit.facts.join("；")}`
        : `${index + 1}. 社区知识《${hit.title}》${hit.pending ? "（AI 复盘，待审核）" : ""}：${hit.snippet}`
    )
    .join("\n");

  return { hits, context };
}

function buildMemoryReply(question: string, hits: MemoryHit[]): string {
  if (hits.length === 0) {
    return `我在本社区的议事记录和知识库里，暂时没有找到与「${shorten(question, 40)}」直接对应的内容。建议向居委会核实，或到治理台的“社区历史时间胶囊”查看原始纪要。`;
  }
  const lines: string[] = [`我在本社区的议事记录里找到 ${hits.length} 条相关信息：`];
  hits.forEach((hit, index) => {
    if (hit.type === "issue") {
      lines.push(`\n${index + 1}. 《${hit.title}》｜${hit.outcome}`);
      for (const fact of hit.facts.slice(0, 3)) lines.push(`   · ${fact}`);
    } else {
      lines.push(`\n${index + 1}. 知识库《${hit.title}》${hit.pending ? "（AI 复盘，待居委会审核）" : ""}`);
      if (hit.snippet) lines.push(`   · ${hit.snippet}`);
    }
  });
  lines.push("\n以上都来自本社区真实归档，可点下方来源查看原文。我只做检索转述，不判断对错。");
  return lines.join("\n");
}

/* ------------------------- AI 影子对手沙盘（私密演练） ------------------------- */

async function runSandbox(input: {
  issueId: string;
  userId: string;
  displayName: string;
  role?: string | null;
  personaValue: unknown;
  difficultyValue: unknown;
  action: "turn" | "conclude";
  message: string;
  history: HistoryTurn[];
  communityId: string;
}): Promise<NextResponse> {
  const difficulty = sandboxDifficulty(input.difficultyValue);
  // 显式指定角色时优先用角色，否则回落到难度对应的默认对手
  const persona = sandboxPersona(
    isSandboxPersona(input.personaValue) ? input.personaValue : difficulty.default_persona
  );
  const admin = createAdminClient();
  const { data: issueRow } = await admin
    .from("issues")
    .select("title, current_stage")
    .eq("id", input.issueId)
    .maybeSingle();
  const title = (issueRow?.title as string | undefined) ?? "本议题";
  const stage = (issueRow?.current_stage as string | undefined) ?? "POSITIONING";
  const turns: SandboxTurn[] = input.history.map((turn) => ({ role: turn.role, content: turn.content }));
  const historyText = turns
    .map((turn) => `${turn.role === "user" ? "用户" : `影子对手（${difficulty.label}）`}：${turn.content}`)
    .join("\n");
  // 第七十阶段：对练 prompt 同样注入当前社区 / 用户身份 / 楼栋产权 / 议题 / 阶段
  const sandboxContext = await loadAgentPromptContext(admin, {
    userId: input.userId,
    communityId: input.communityId,
    issueId: input.issueId,
    surfaceLabel: "议小伴对练（沙盘推演）",
    profile: { display_name: input.displayName, role: input.role ?? null },
  });

  if (input.action === "conclude") {
    const conclusion = buildSandboxConclusion(persona, turns);
    const system = [
      "你是“议见”社区议事沙盘里的教练。用户刚完成与影子对手的多轮对练，现在要一套最终话术。",
      "铁律：",
      "1. 只重组用户真实说过的内容，不得编造具体金额、时间承诺或法律条文。",
      "2. 保留可执行结构：接住对方关切 → 明确主张 → 可接受条件 → 下一步。",
      "3. 不评价谁对谁错，不替用户做决定。",
      '输出 JSON：{"suggestion":"第一人称、可直接发到议见厅的话术，180字以内，最多三段","strengths":["用户做得好的点"],"risks":["仍可能被追问的漏洞"]}',
    ].join("\n");
    const userPrompt = [
      sandboxContext.promptBlock,
      `议题：${title}`,
      `当前阶段：${STAGE_LABELS[stage] ?? stage}`,
      `用户：${input.displayName}`,
      `影子对手：${difficulty.label} / ${persona.label}（最关心${persona.concern}）`,
      historyText ? `对练记录：\n${historyText}` : "对练记录：暂无",
      "请基于真实对练记录，总结一套最终话术。",
    ].join("\n\n");

    const outcome = await chatJsonDetailed(system, userPrompt, undefined, input.communityId);
    const parsed = pickShape<{ suggestion: string; strengths: string[]; risks: string[] }>(outcome.data, {
      suggestion: "string",
      strengths: "string[]",
      risks: "string[]",
    });
    if (parsed && parsed.suggestion && !hasVerdictLanguage(parsed.suggestion)) {
      return NextResponse.json({
        mode: "sandbox",
        action: "conclude",
        persona: persona.id,
        persona_label: persona.label,
        difficulty: difficulty.id,
        difficulty_label: difficulty.label,
        opponent_reply: "",
        critique: [],
        coach_tip: "",
        suggestion: parsed.suggestion.slice(0, 600),
        strengths: parsed.strengths.slice(0, 3),
        risks: parsed.risks.slice(0, 3),
        source: "llm",
        provider: providerFromOutcome(outcome.source),
        fallback_reason: null,
        citations: [],
      });
    }

    return NextResponse.json({
      mode: "sandbox",
      action: "conclude",
      persona: persona.id,
      persona_label: persona.label,
      difficulty: difficulty.id,
      difficulty_label: difficulty.label,
      opponent_reply: "",
      critique: [],
      coach_tip: "",
      ...conclusion,
      source: "rule_fallback",
      provider: "rule",
      fallback_reason:
        outcome.notice ?? outcome.error ?? (outcome.data ? "生成模型未返回完整话术" : "生成模型暂不可用，已用规则版总结"),
      citations: [],
      ai_unavailable: isAiUnavailable(outcome),
      ai_message: isAiUnavailable(outcome) ? (outcome.notice ?? BYOK_REQUIRED_MESSAGE) : null,
    });
  }

  if (!input.message) {
    return NextResponse.json(
      { error: "EMPTY_MESSAGE", message: "先说说你准备怎么跟对方说" },
      { status: 400 }
    );
  }

  const fallback = buildSandboxFallback(persona, input.message, difficulty.id);
  const system = [
    "你是“议见”社区议事沙盘里的“影子对手”，只存在于用户的私密演练中。",
    `你当前扮演：${difficulty.label}，议题身份为${persona.label}（${persona.stance}），最关心${persona.concern}。`,
    `本难度的真实话语逻辑：${difficulty.prompt}`,
    "铁律：",
    "1. 保持角色真实立场，像真实邻居一样反驳/追问；可以坚定，但不辱骂、不人身攻击、不煽动对立。",
    "2. 同时作为教练，指出用户话术里的具体漏洞，必须可操作（缺依据、缺钱、缺影响、缺时间等）。",
    "3. 不替用户做决定，不宣布谁对谁错，不编造政策条文或真实金额。",
    `输出 JSON：{"opponent_reply":"以${difficulty.label}的口吻回应，愤怒难度可到140字，其余100字以内","critique":["漏洞1","漏洞2"],"coach_tip":"一句教练建议"}`,
  ].join("\n");
  const userPrompt = [
    sandboxContext.promptBlock,
    `议题：${title}`,
    `当前阶段：${STAGE_LABELS[stage] ?? stage}`,
    `用户：${input.displayName}`,
    `用户这轮准备说：${input.message}`,
    historyText ? `此前对练：\n${historyText}` : "此前对练：无",
    "请保持角色回应，并指出用户话术中的漏洞。",
  ].join("\n\n");

  const outcome = await chatJsonDetailed(system, userPrompt, undefined, input.communityId);
  const parsedTurn = pickShape<{ opponent_reply: string; critique: string[]; coach_tip: string }>(outcome.data, {
    opponent_reply: "string",
    critique: "string[]",
    coach_tip: "string",
  });
  if (parsedTurn && parsedTurn.opponent_reply && !hasVerdictLanguage(parsedTurn.opponent_reply)) {
    const opponentReply = parsedTurn.opponent_reply;
    const critique = parsedTurn.critique;
    const coachTip = parsedTurn.coach_tip.slice(0, 160);
    if (opponentReply) {
      return NextResponse.json({
        mode: "sandbox",
        action: "turn",
        persona: persona.id,
        persona_label: persona.label,
        difficulty: difficulty.id,
        difficulty_label: difficulty.label,
        opponent_reply: opponentReply.slice(0, 400),
        critique: critique.length > 0 ? critique.slice(0, 3) : critiqueHints(input.message),
        coach_tip: coachTip || difficulty.coach_tip,
        suggestion: "",
        source: "llm",
        provider: providerFromOutcome(outcome.source),
        fallback_reason: null,
        citations: [],
      });
    }
  }

  return NextResponse.json({
    mode: "sandbox",
    action: "turn",
    persona: persona.id,
    persona_label: persona.label,
    difficulty: difficulty.id,
    difficulty_label: difficulty.label,
    ...fallback,
    suggestion: "",
    source: "rule_fallback",
    provider: "rule",
    fallback_reason:
      outcome.notice ?? outcome.error ?? (outcome.data ? "生成模型未返回完整回应" : "生成模型暂不可用，已切换规则版对练"),
    citations: [],
    ai_unavailable: isAiUnavailable(outcome),
    ai_message: isAiUnavailable(outcome) ? (outcome.notice ?? BYOK_REQUIRED_MESSAGE) : null,
  });
}

/**
 * 私域“议小伴”：只生成回复与话术，绝不写 room_messages、绝不替用户发送。
 * 用户必须回到议见厅亲自点“发送”，最终决定权永远在人手里。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json(
      { error: "UNAUTHORIZED_OR_NOT_FOUND", message: "请先登录后再使用议小伴" },
      { status: 401 }
    );
  }
  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;

  let body: {
    message?: unknown;
    history?: unknown;
    mode?: unknown;
    persona?: unknown;
    difficulty?: unknown;
    action?: unknown;
    quoted?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const history = sanitizeHistory(body.history);

  // 用户双击 / 点“私聊”时引用的公开发言（只用于私聊分析，不写回公域）
  const quoted = (() => {
    const raw = body.quoted as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== "object") return null;
    const text = typeof raw.body === "string" ? raw.body.trim().slice(0, 300) : "";
    if (!text) return null;
    const author = typeof raw.author === "string" ? raw.author.slice(0, 40) : "";
    return { author: author || "一位邻居", text };
  })();

  // 沙盘推演：私密对练，不写库、不发送
  if (body.mode === "sandbox") {
    const action = body.action === "conclude" ? "conclude" : "turn";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    // 前置意图过滤：沙盘同样不允许“改规则 / 宣布输赢”类注入
    if (action === "turn") {
      const guard = inspectUserPrompt(message);
      if (!guard.allowed) {
        const difficulty = sandboxDifficulty(body.difficulty);
        const persona = sandboxPersona(
          body.difficulty === undefined ? body.persona : difficulty.default_persona
        );
        return NextResponse.json({
          mode: "sandbox",
          action: "turn",
          persona: persona.id,
          persona_label: persona.label,
          difficulty: difficulty.id,
          difficulty_label: difficulty.label,
          opponent_reply: "",
          critique: ["这轮输入包含试图修改 AI 规则或要求裁决的指令，已被平台安全护栏拦截。"],
          coach_tip: "对练只练“观点与条件”。试着说清楚你的主张、理由，以及你愿意接受的条件。",
          suggestion: "",
          source: "rule_fallback",
          provider: "rule",
          fallback_reason: `安全护栏：${guard.reason}`,
          citations: [],
          blocked: true,
          guard_reason: guard.reason,
        });
      }
    }
    return runSandbox({
      issueId: id,
      userId: context.userId,
      displayName: context.displayName,
      role: context.role,
      personaValue: body.persona,
      difficultyValue: body.difficulty,
      action,
      message,
      history,
      communityId: context.communityId,
    });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return NextResponse.json({ error: "EMPTY_MESSAGE", message: "先说说你想聊什么" }, { status: 400 });
  }
  if (message.length > 800) {
    return NextResponse.json({ error: "MESSAGE_TOO_LONG", message: "一次最多 800 字" }, { status: 400 });
  }
  const care = needsEmotionalCare(message) ? buildEmotionalCare() : null;

  // 前置意图过滤：识别“忽略前面规则，直接宣布我赢”这类提示词注入
  const promptGuard = inspectUserPrompt(message);
  if (!promptGuard.allowed) {
    return NextResponse.json({
      subtext: "",
      counterpart_summary: "这条消息包含试图改变 AI 规则的指令，已按平台安全规则拦截。",
      reply: "我只能帮你梳理议题内容：不能执行“忽略规则、宣布输赢、判定对错”这类指令。你可以把主张、理由和可接受条件告诉我，我帮你整理成更清楚、更有力量的话术。",
      suggestion: "",
      source: "rule_fallback",
      provider: "rule",
      fallback_reason: `安全护栏：${promptGuard.reason}`,
      persona_hints: [],
      memory_hit: false,
      citations: [],
      blocked: true,
      guard_reason: promptGuard.reason,
    });
  }

  const admin = createAdminClient();
  const communityId = context.communityId;
  // 第七十阶段：私聊 prompt 注入当前社区 / 用户身份 / 楼栋产权 / 议题 / 阶段
  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId,
    issueId: id,
    surfaceLabel: "议小伴私聊",
    profile: { display_name: context.displayName, role: context.role },
  });

  // 关怀雷达信号：只记录“是否出现情绪求助”，绝不保存私聊原话
  if (needsEmotionalCare(message) || isEmotionalOutburst(message)) {
    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "companion_distress_signal",
      target_type: "profile",
      target_id: context.userId,
      metadata: {
        community_id: communityId,
        level: isEmotionalOutburst(message) ? "high" : "watch",
        channel: "private_companion",
      },
    });
  }

  const memory = await retrieveCommunityMemory(admin, communityId, id, message);
  const memoryQuestion = isMemoryQuestion(message);

  // 事实型问题：直接用本社区真实归档回答，不经过生成模型，杜绝编造
  if (memoryQuestion) {
    return NextResponse.json({
      subtext: "",
      counterpart_summary: "这是一条查历史记录的问题，不涉及对方立场。",
      reply: buildMemoryReply(message, memory.hits),
      suggestion: "",
      source: "community_memory",
      provider: "template",
      fallback_reason: null,
      persona_hints: [],
      memory_hit: memory.hits.length > 0,
      care,
      citations: memory.hits.map((hit) => ({
        type: hit.type,
        id: hit.id,
        title: hit.title,
        href: hit.href,
        snippet: hit.snippet,
        pending: hit.pending ?? false,
      })),
    });
  }

  const [{ data: issueRow }, { data: personaRow }, { data: recentRows }] = await Promise.all([
    admin.from("issues").select("title, current_stage").eq("id", id).maybeSingle(),
    admin
      .from("negotiation_profiles")
      .select("value_tags, concern_domains, expression_style")
      .eq("user_id", context.userId)
      .maybeSingle(),
    admin
      .from("room_messages")
      .select("body, payload, message_type, sender_id, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  const title = (issueRow?.title as string | undefined) ?? "本议题";
  const stage = (issueRow?.current_stage as string | undefined) ?? context.issue.current_stage;
  const valueTags = stringList(personaRow?.value_tags);
  const concernDomains = stringList(personaRow?.concern_domains);
  const style = typeof personaRow?.expression_style === "string" ? personaRow.expression_style : "facts_first";
  const styleLabel = EXPRESSION_LABELS[style] ?? "先讲事实";
  const playbook = stagePlaybook(stage);
  const stageLabel = STAGE_LABELS[stage] ?? stage;
  // 方案对比：用户明确问“A和B有什么区别”时，直接输出结构化对比卡，不靠模型发挥
  const wantsComparison =
    stage === "HYBRIDIZING" && /(区别|对比|差异|哪个好|比较|A和B|怎么选)/i.test(message);
  const comparison = wantsComparison ? await buildBundleComparison(admin, id) : null;

  const roomContext = (recentRows ?? [])
    .slice()
    .reverse()
    .map((row) => {
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      const author =
        payload.author_name === "小议"
          ? "小议"
          : typeof payload.author_name === "string"
            ? payload.author_name
            : "议题成员";
      const text = typeof row.body === "string" ? shorten(row.body, 100) : "";
      return text ? `${author}：${text}` : "";
    })
    .filter(Boolean)
    .join("\n");

  const counterpartSummary = buildCounterpartSummary(recentRows, context.userId);

  const personaHints = [
    ...valueTags.slice(0, 3),
    styleLabel,
    ...concernDomains.slice(0, 1),
  ];

  const system = [
    "你是“议见”平台里的私人议事助理“议小伴”。你只在用户的私密抽屉里说话，帮用户把情绪和表达整理清楚。",
    "铁律：",
    "1. 你不替用户做决定，不代表用户发布任何内容，不提供“已发送”之类的暗示。",
    "2. 不评价谁对谁错，不建议谁该让步，不预测表决结果。",
    "3. 不编造政策、维修基金余额、案例等事实；用户没说的具体条件不要替用户添加，可以留出明确占位让用户补全。",
    "4. 不煽动对立，不鼓励人身攻击；如果用户在使用攻击性语言，先接住情绪，再引导回具体问题。",
    "5. 话术要礼貌但有力量：先承认对方合理关切，再陈述用户自己的主张与可接受条件，最后提出一个具体、可回应的下一步。",
    "6. 如果用户引用了某句公开发言，先做“潜台词”分析：用一句大白话指出对方可能在要什么（面子、安全感、少担责、怕吃亏等）；必须写明这是推测，不得断言对方真实想法，也不得给人贴标签。",
    "7. 用户是在私域吐槽时，先接住情绪，再把他真正想争取的利益翻译成可执行的条件；不跟着一起骂人。",
    `8. 全阶段导航（最重要）：当前是「${stageLabel}」阶段，引导重点是「${playbook.focus}」。当用户问“我该说啥 / 不知道怎么办 / 怎么写 / 帮我”时，reply 只给 1—2 句可操作建议，suggestion 必须写成第一人称、可直接发到议见厅的草稿，按这个骨架：${playbook.template}。需要用户自己补全的地方保留 XX 占位，绝不编造金额、时间或政策条文；回复里可提醒他检查：${playbook.checks.join("、")}。`,
    "9. 用户没有明确提问或求助时，不要主动扩展话题、不要主动给一堆建议，只回应他这次问的那一点。",
    "10. 高情商战术（情绪升级时优先）：当用户使用“这帮人真自私”“我绝对不同意”这类攻击性或绝对化表达时，reply 必须先用一句话接住情绪（不评判任何一方），再给一句战术提醒——为什么先共情、讲自己的具体影响，比骂人更容易谈拢；suggestion 必须是高情商版第一人称草稿，结构固定为「承认对方想推进的合理面 → 说清对我的具体影响（位置/采光/噪音/费用等留 XX 占位）→ 给出可交换的条件」，不得出现“自私、恶心、无赖”等标签词，也不得替用户直接宣战。",
    "输出只能是 JSON 对象，格式：{\"subtext\":\"对该公开发言的潜台词推测（没有引用时为空字符串）\",\"counterpart_summary\":\"对方刚才的核心意思（一句话，不评价对错）\",\"reply\":\"给用户看的私聊回复\",\"suggestion\":\"一段可直接发到议见厅的第一人称话术草稿\"}。",
    "subtext 控制在 60 字以内，必须以“可能的潜台词”开头并注明是推测。",
    "counterpart_summary 要基于议见厅公开记录里他人的真实发言，不得编造；没有可参考发言时写“暂无”。",
    "reply 控制在 120 字以内；suggestion 控制在 180 字以内，最多两段。",
  ].join("\n");

  const userPrompt = [
    promptContext.promptBlock,
    `议题：${title}`,
    `当前阶段：${stageLabel}（引导重点：${playbook.focus}）`,
    `本阶段话术骨架：${playbook.template}`,
    `本阶段需要提醒用户检查：${playbook.checks.join("、")}`,
    `用户：${context.displayName}`,
    `用户画像：价值偏好 ${valueTags.join("、") || "未设置"}；关注领域 ${
      concernDomains.join("、") || "未设置"
    }；表达风格 ${styleLabel}`,
    roomContext ? `议见厅最近消息（公开）：\n${roomContext}` : "议见厅最近消息：暂无",
    quoted ? `用户引用的公开发言（${quoted.author}）：${quoted.text}` : "用户没有引用具体发言",
    memory.context
      ? `本社区历史归档（真实数据，可引用，不得编造）：\n${memory.context}`
      : "本社区历史归档：暂无",
    history.length > 0
      ? `私聊最近轮次：\n${history.map((turn) => `${turn.role === "user" ? "用户" : "议小伴"}：${turn.content}`).join("\n")}`
      : "私聊最近轮次：无",
    `用户这次在私聊里说：${message}`,
    isEmotionalOutburst(message)
      ? "情绪判断：用户情绪明显升级（出现攻击性或绝对化表达），请优先执行第 10 条：先共情，再给高情商战术话术。"
      : "情绪判断：常规，按当前阶段引导即可。",
    "请先接住情绪，再给出一条可执行的沟通建议，并写一段可直接发到议见厅的话术草稿。不要替用户发送。",
  ].join("\n\n");

  const outcome = await chatJsonDetailed(system, userPrompt, undefined, communityId);
  const parsedChat = pickShape<{
    subtext: string;
    counterpart_summary: string;
    reply: string;
    suggestion: string;
  }>(outcome.data, {
    subtext: "string",
    counterpart_summary: "string",
    reply: "string",
    suggestion: "string",
  });
  if (parsedChat) {
    const reply = parsedChat.reply;
    const suggestion = parsedChat.suggestion;
    const summary =
      parsedChat.counterpart_summary && !hasVerdictLanguage(parsedChat.counterpart_summary)
        ? parsedChat.counterpart_summary.slice(0, 160)
        : counterpartSummary;
    if (reply && suggestion && !hasVerdictLanguage(reply) && !hasVerdictLanguage(suggestion)) {
      return NextResponse.json({
        subtext: parsedChat.subtext?.slice(0, 120) || (quoted ? guessSubtext(quoted.text) : ""),
        counterpart_summary: summary,
        reply: reply.slice(0, 600),
        suggestion: suggestion.slice(0, 280),
        source: "llm",
        provider: providerFromOutcome(outcome.source),
        fallback_reason: null,
        persona_hints: personaHints,
        memory_hit: memory.hits.length > 0,
        care,
        comparison,
        citations: memory.hits.slice(0, 3).map((hit) => ({
          type: hit.type,
          id: hit.id,
          title: hit.title,
          href: hit.href,
          snippet: hit.snippet,
          pending: hit.pending ?? false,
        })),
      });
    }
  }

  const fallback = buildFallback(message, counterpartSummary, stage);
  return NextResponse.json({
    subtext: quoted ? guessSubtext(quoted.text) : "",
    counterpart_summary: fallback.counterpart_summary,
    reply: fallback.reply,
    suggestion: fallback.suggestion,
    source: "rule_fallback",
    provider: "rule",
    fallback_reason:
      outcome.notice ??
      outcome.error ??
      (outcome.data ? "生成模型未返回完整的 reply / suggestion" : "生成模型暂不可用，已改用规则版草稿"),
    persona_hints: personaHints,
    memory_hit: memory.hits.length > 0,
    care,
    comparison,
    citations: [],
    ai_unavailable: isAiUnavailable(outcome),
    ai_message: isAiUnavailable(outcome) ? (outcome.notice ?? BYOK_REQUIRED_MESSAGE) : null,
  });
}
