import type { AgentId, AgentScene, AgentSurface, ActionCard, ActionCardKind } from "./agent-router.ts";
import type { WaiterId } from "./agent-persona.ts";

export const ENTRY_SURFACES: AgentSurface[] = ["resident", "management"];

export const ENTRY_SOURCES = ["group", "companion", "room", "console", "demo", "service"] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

/** 前台岗位（含议管家）；只用于交接展示，不是 AgentId */
export const ENTRY_WAITERS: WaiterId[] = [
  "concierge",
  "xiaoyi",
  "companion",
  "knowledge",
  "compliance",
  "fidelity",
  "director",
];

export const MAX_ENTRY_TEXT_LENGTH = 500;

export interface EntryRequest {
  surface: AgentSurface;
  community_id?: string | null;
  issue_id?: string | null;
  text: string;
  source: EntrySource;
  client_msg_id?: string | null;
  /** 服务窗当前服务员（决定交接票的 from），缺省按小议处理 */
  waiter_id?: WaiterId;
}

/** 交接票：只表达本次真实换岗，不含任何裁决性内容 */
export interface EntryHandoff {
  from: WaiterId;
  to: WaiterId;
  trigger: string;
  reason: string;
  summary: string;
  next_action: { label: string; href?: string };
  matter?: string;
  handoff_id?: string | null;
}

export interface AgentStep {
  agent: AgentId;
  summary: string;
}

export interface EntryClarify {
  question: string;
  options: string[];
}

export interface EntryResponse {
  run_id: string;
  scene: AgentScene;
  agent: AgentId;
  confidence: number;
  reply: string;
  cards: ActionCard[];
  steps: AgentStep[];
  clarify: EntryClarify | null;
  /** 只在 source="service" 且真实换岗时返回 */
  handoff?: EntryHandoff | null;
}

export interface AgentRunRow {
  id: string;
  community_id: string;
  issue_id: string | null;
  user_id: string | null;
  surface: AgentSurface;
  source: EntrySource;
  text_excerpt: string | null;
  intent: string;
  scene: AgentScene;
  agent: AgentId;
  confidence: number | null;
  steps: AgentStep[];
  card_kinds: ActionCardKind[];
  needs_confirm: boolean;
  confirmed: boolean;
  latency_ms: number | null;
  fallback: boolean;
  created_at?: string;
}

export type EntryValidationErrorCode =
  | "INVALID_BODY"
  | "INVALID_SURFACE"
  | "INVALID_SOURCE"
  | "EMPTY_TEXT"
  | "TEXT_TOO_LONG";

export type EntryValidationResult =
  | { ok: true; value: EntryRequest }
  | { ok: false; code: EntryValidationErrorCode; message: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 文本归一化：去首尾空白、合并连续空白、截断至 500 字 */
export function normalizeEntryText(raw: string): string {
  return (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_ENTRY_TEXT_LENGTH);
}

/** 手写校验：不引入新依赖，严格限定 surface / source / text 长度 */
export function validateEntryRequest(input: unknown): EntryValidationResult {
  if (!isPlainObject(input)) {
    return { ok: false, code: "INVALID_BODY", message: "请求体必须是 JSON 对象" };
  }

  const surface = input.surface;
  if (surface !== "resident" && surface !== "management") {
    return { ok: false, code: "INVALID_SURFACE", message: "surface 只能是 resident 或 management" };
  }

  const source = input.source;
  if (typeof source !== "string" || !(ENTRY_SOURCES as readonly string[]).includes(source)) {
    return {
      ok: false,
      code: "INVALID_SOURCE",
      message: `source 只能是 ${ENTRY_SOURCES.join(" / ")}`,
    };
  }

  if (typeof input.text !== "string") {
    return { ok: false, code: "EMPTY_TEXT", message: "text 不能为空" };
  }
  const trimmed = input.text.trim();
  if (!trimmed) {
    return { ok: false, code: "EMPTY_TEXT", message: "text 不能为空" };
  }
  if (trimmed.length > MAX_ENTRY_TEXT_LENGTH) {
    return {
      ok: false,
      code: "TEXT_TOO_LONG",
      message: `text 不能超过 ${MAX_ENTRY_TEXT_LENGTH} 字`,
    };
  }

  const value: EntryRequest = {
    surface,
    source: source as EntrySource,
    text: trimmed,
  };
  if (typeof input.community_id === "string" && input.community_id.trim()) {
    value.community_id = input.community_id.trim();
  } else if (input.community_id === null) {
    value.community_id = null;
  }
  if (typeof input.issue_id === "string" && input.issue_id.trim()) {
    value.issue_id = input.issue_id.trim();
  } else if (input.issue_id === null) {
    value.issue_id = null;
  }
  if (typeof input.client_msg_id === "string" && input.client_msg_id.trim()) {
    value.client_msg_id = input.client_msg_id.trim().slice(0, 120);
  }
  if (typeof input.waiter_id === "string" && (ENTRY_WAITERS as string[]).includes(input.waiter_id)) {
    value.waiter_id = input.waiter_id as WaiterId;
  }
  return { ok: true, value };
}
