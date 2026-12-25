import type { AgentId, AgentScene, ActionCard } from "./agent-router.ts";
import type { EntryHandoff, AgentStep, EntryClarify, EntryResponse } from "./agent-entry-types.ts";
import type { WaiterId } from "./agent-persona.ts";

export interface EntryCallParams {
  surface: "resident" | "management";
  source: "companion" | "console" | "service";
  text: string;
  context?: Record<string, unknown>;
  /** 服务窗当前服务员；只影响交接票的 from，不改变路由 */
  waiter_id?: WaiterId;
  /** 议题页调用时可带上，交接记录据此决定是否落库 */
  issue_id?: string;
}

export interface LegacyEntryMeta {
  runId: string;
  scene: AgentScene;
  confidence: number;
  steps: AgentStep[];
}

/** 统一入口 → 旧接口 reply 结构；suggestions 保留 clarify 对象，由接入层转成可点击选项 */
export interface LegacyEntryReply {
  agent: AgentId;
  text: string;
  cards: ActionCard[];
  suggestions: Array<string | EntryClarify>;
  source: "rule" | "ai";
  notice: null;
  meta: LegacyEntryMeta;
}

const ENTRY_TIMEOUT_MS = 15000;

const WAITER_IDS: WaiterId[] = [
  "concierge",
  "xiaoyi",
  "companion",
  "knowledge",
  "compliance",
  "fidelity",
  "director",
];

/** 一键关闭统一入口，回退旧 /api/agent 接口 */
export function agentEntryEnabled(): boolean {
  return process.env.NEXT_PUBLIC_AGENT_ENTRY !== "off";
}

function isWaiterId(value: unknown): value is WaiterId {
  return typeof value === "string" && (WAITER_IDS as string[]).includes(value);
}

/** 交接票解析：字段不全或岗位不认识时返回 null，不把半截数据交给界面 */
export function parseEntryHandoff(raw: unknown): EntryHandoff | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (!isWaiterId(data.from) || !isWaiterId(data.to)) return null;
  if (typeof data.trigger !== "string" || !data.trigger.trim()) return null;
  if (typeof data.reason !== "string" || !data.reason.trim()) return null;
  if (typeof data.summary !== "string" || !data.summary.trim()) return null;
  const action = data.next_action;
  if (!action || typeof action !== "object") return null;
  const actionData = action as Record<string, unknown>;
  if (typeof actionData.label !== "string" || !actionData.label.trim()) return null;
  return {
    from: data.from,
    to: data.to,
    trigger: data.trigger.trim().slice(0, 80),
    reason: data.reason.trim().slice(0, 200),
    summary: data.summary.trim().slice(0, 400),
    next_action: {
      label: actionData.label.trim().slice(0, 40),
      ...(typeof actionData.href === "string" && actionData.href.startsWith("/") ? { href: actionData.href } : {}),
    },
    ...(typeof data.matter === "string" ? { matter: data.matter.slice(0, 60) } : {}),
    handoff_id: typeof data.handoff_id === "string" ? data.handoff_id : null,
  };
}

/**
 * 调用统一入口 POST /api/agent/entry。
 * 非 2xx、超时（默认 15 秒，可注入 timeoutMs 便于测试）、解析失败、开关关闭一律返回 null，绝不抛错。
 */
export async function callAgentEntry(
  params: EntryCallParams,
  options?: { timeoutMs?: number }
): Promise<EntryResponse | null> {
  if (!agentEntryEnabled()) return null;

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? ENTRY_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/agent/entry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        surface: params.surface,
        source: params.source,
        text: params.text,
        ...(params.context ? { context: params.context } : {}),
        ...(params.waiter_id ? { waiter_id: params.waiter_id } : {}),
        ...(params.issue_id ? { issue_id: params.issue_id } : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return null;
    const value = data as Partial<EntryResponse>;
    if (
      typeof value.run_id !== "string" ||
      typeof value.scene !== "string" ||
      typeof value.agent !== "string" ||
      typeof value.reply !== "string" ||
      !Array.isArray(value.cards)
    ) {
      return null;
    }
    const base: EntryResponse = {
      run_id: value.run_id,
      scene: value.scene as AgentScene,
      agent: value.agent as AgentId,
      confidence: typeof value.confidence === "number" ? value.confidence : 0,
      reply: value.reply,
      cards: value.cards as ActionCard[],
      steps: Array.isArray(value.steps) ? (value.steps as AgentStep[]) : [],
      clarify: value.clarify ?? null,
    };
    const handoff = parseEntryHandoff((value as { handoff?: unknown }).handoff);
    return handoff ? { ...base, handoff } : base;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 把统一入口返回值映射成旧接口 reply 结构，并附带 meta 供界面显示来源标签 */
export function toLegacyReply(res: EntryResponse): LegacyEntryReply {
  const fromModel = Array.isArray(res.steps) && res.steps.some((step) => step.summary?.startsWith("模型意图分类"));
  return {
    agent: res.agent,
    text: res.reply,
    cards: res.clarify ? [] : res.cards ?? [],
    suggestions: res.clarify ? [res.clarify] : [],
    source: fromModel ? "ai" : "rule",
    notice: null,
    meta: {
      runId: res.run_id,
      scene: res.scene,
      confidence: res.confidence,
      steps: res.steps ?? [],
    },
  };
}
