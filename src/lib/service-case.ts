import { GUEST_INTENTS, type GuestIntent } from "./guest-reception.ts";
import type { WaiterId } from "./agent-persona.ts";

/**
 * 访客委托单（纯函数 + 本地存储）。
 *
 * 约束：
 * - 只存在浏览器本地，不写社区业务表、不存敏感信息；
 * - 标题做 40 字截断；24 小时后视为过期；
 * - JSON 损坏、写入异常一律不抛给页面。
 */

export const GUEST_CASE_KEY = "yijian.guest.case.v1";
export const RESUME_CASE_KEY = "yijian.resume.case.v1";
export const GUEST_CASE_TTL_MS = 24 * 60 * 60 * 1000;
export const GUEST_CASE_TITLE_MAX = 40;

export type CaseStep = "recorded" | "waiting_login" | "handed_off" | "closed";

export const CASE_STEP_LABELS: Record<CaseStep, string> = {
  recorded: "已记下，等你决定下一步",
  waiting_login: "等你登记后继续",
  handed_off: "已交给小议接手",
  closed: "已结束",
};

export interface GuestCase {
  case_id: string;
  title: string;
  intent: GuestIntent;
  step: CaseStep;
  summary: string;
  last_waiter: WaiterId;
  created_at: string;
  updated_at: string;
}

export interface ResumePayload {
  case_id: string;
  title: string;
  intent: GuestIntent;
  step: CaseStep;
  summary: string;
  last_waiter: WaiterId;
  saved_at: string;
}

export interface CaseStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const INTENT_TITLES: Record<GuestIntent, string> = {
  report_issue: "反映一件小区里的事",
  find_community: "找到我住的小区",
  view_public_issues: "先看看小区在议什么",
  try_demo: "先体验一遍完整流程",
  login: "登记 / 登录",
  dont_know: "还没想好从哪开始",
  other: "跟议管家聊两句",
};

const INTENT_NEXT_STEPS: Record<GuestIntent, string> = {
  report_issue: "登记后由小议帮你把这件事整理成议题草稿",
  find_community: "登记后选择小区与楼栋",
  view_public_issues: "先看公开议题，再决定参与哪一件",
  try_demo: "去演示沙盘走一遍完整流程",
  login: "完成登记后继续",
  dont_know: "先看公开议题，或去沙盘熟悉",
  other: "先看公开议题，或直接问议管家",
};

/** 浏览器本地存储；不可用时返回 null，调用方按“无委托”处理 */
export function browserCaseStorage(): CaseStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function truncateTitle(raw: string): string {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  if (chars.length <= GUEST_CASE_TITLE_MAX) return text;
  return `${chars.slice(0, GUEST_CASE_TITLE_MAX).join("")}…`;
}

function newCaseId(): string {
  try {
    const uuid =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `guest-${uuid}`;
  } catch {
    return `guest-${Date.now().toString(36)}`;
  }
}

export function isGuestIntent(value: unknown): value is GuestIntent {
  return typeof value === "string" && (GUEST_INTENTS as string[]).includes(value);
}

function isCaseStep(value: unknown): value is CaseStep {
  return value === "recorded" || value === "waiting_login" || value === "handed_off" || value === "closed";
}

function normalizeCase(raw: unknown): GuestCase | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (typeof data.case_id !== "string" || !data.case_id) return null;
  if (typeof data.title !== "string" || !data.title) return null;
  if (!isGuestIntent(data.intent)) return null;
  const created = typeof data.created_at === "string" ? Date.parse(data.created_at) : NaN;
  const updated = typeof data.updated_at === "string" ? Date.parse(data.updated_at) : NaN;
  if (!Number.isFinite(created) || !Number.isFinite(updated)) return null;
  return {
    case_id: data.case_id,
    title: data.title,
    intent: data.intent,
    step: isCaseStep(data.step) ? data.step : "recorded",
    summary: typeof data.summary === "string" ? data.summary : INTENT_TITLES[data.intent],
    last_waiter: typeof data.last_waiter === "string" ? (data.last_waiter as WaiterId) : "concierge",
    created_at: new Date(created).toISOString(),
    updated_at: new Date(updated).toISOString(),
  };
}

export interface CreateCaseInput {
  title: string;
  intent: GuestIntent;
  step?: CaseStep;
  summary?: string;
  lastWaiter?: WaiterId;
}

export function createGuestCase(
  input: CreateCaseInput,
  options: { storage?: CaseStorage | null; now?: Date } = {}
): GuestCase | null {
  const storage = options.storage === undefined ? browserCaseStorage() : options.storage;
  const now = options.now ?? new Date();
  const intent = isGuestIntent(input.intent) ? input.intent : "other";
  const title = truncateTitle(input.title) || INTENT_TITLES[intent];
  const iso = now.toISOString();
  const existing = readGuestCase(storage, now);
  const record: GuestCase = {
    case_id: existing?.case_id ?? newCaseId(),
    title,
    intent,
    step: input.step ?? "recorded",
    summary: (input.summary ?? INTENT_TITLES[intent]).trim(),
    last_waiter: input.lastWaiter ?? "concierge",
    created_at: existing?.created_at ?? iso,
    updated_at: iso,
  };
  if (!storage) return record;
  try {
    storage.setItem(GUEST_CASE_KEY, JSON.stringify(record));
  } catch {
    // 写入失败也把内存里的委托返回，页面照常显示
  }
  return record;
}

export function readGuestCase(
  storage?: CaseStorage | null,
  now: Date = new Date()
): GuestCase | null {
  const store = storage === undefined ? browserCaseStorage() : storage;
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(GUEST_CASE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      store.removeItem(GUEST_CASE_KEY);
    } catch {
      // 忽略
    }
    return null;
  }
  const record = normalizeCase(parsed);
  if (!record) return null;
  const age = now.getTime() - Date.parse(record.updated_at);
  if (!Number.isFinite(age) || age > GUEST_CASE_TTL_MS) {
    try {
      store.removeItem(GUEST_CASE_KEY);
    } catch {
      // 忽略
    }
    return null;
  }
  return record;
}

export function updateGuestCase(
  patch: Partial<Pick<GuestCase, "title" | "intent" | "step" | "summary" | "last_waiter">>,
  options: { storage?: CaseStorage | null; now?: Date } = {}
): GuestCase | null {
  const storage = options.storage === undefined ? browserCaseStorage() : options.storage;
  const now = options.now ?? new Date();
  const current = readGuestCase(storage, now);
  if (!current) return null;
  const next: GuestCase = {
    ...current,
    ...("title" in patch && typeof patch.title === "string" ? { title: truncateTitle(patch.title) } : {}),
    ...("intent" in patch && isGuestIntent(patch.intent) ? { intent: patch.intent } : {}),
    ...("step" in patch && isCaseStep(patch.step) ? { step: patch.step } : {}),
    ...("summary" in patch && typeof patch.summary === "string" ? { summary: patch.summary } : {}),
    ...("last_waiter" in patch && typeof patch.last_waiter === "string"
      ? { last_waiter: patch.last_waiter }
      : {}),
    updated_at: now.toISOString(),
  };
  if (!storage) return next;
  try {
    storage.setItem(GUEST_CASE_KEY, JSON.stringify(next));
  } catch {
    // 忽略写入失败
  }
  return next;
}

export function clearGuestCase(storage?: CaseStorage | null): void {
  const store = storage === undefined ? browserCaseStorage() : storage;
  if (!store) return;
  try {
    store.removeItem(GUEST_CASE_KEY);
  } catch {
    // 忽略
  }
}

export function toResumePayload(caseInfo: GuestCase): ResumePayload {
  return {
    case_id: caseInfo.case_id,
    title: caseInfo.title,
    intent: caseInfo.intent,
    step: caseInfo.step,
    summary: caseInfo.summary,
    last_waiter: caseInfo.last_waiter,
    saved_at: caseInfo.updated_at,
  };
}

export function saveResumeCase(caseInfo: GuestCase, storage?: CaseStorage | null): ResumePayload | null {
  const store = storage === undefined ? browserCaseStorage() : storage;
  const payload = toResumePayload(caseInfo);
  if (!store) return payload;
  try {
    store.setItem(RESUME_CASE_KEY, JSON.stringify(payload));
  } catch {
    // 忽略写入失败
  }
  return payload;
}

export function readResumeCase(storage?: CaseStorage | null): ResumePayload | null {
  const store = storage === undefined ? browserCaseStorage() : storage;
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(RESUME_CASE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<ResumePayload>;
    if (!data || typeof data.case_id !== "string" || typeof data.title !== "string") return null;
    if (!isGuestIntent(data.intent)) return null;
    return {
      case_id: data.case_id,
      title: data.title,
      intent: data.intent,
      step: isCaseStep(data.step) ? data.step : "waiting_login",
      summary: typeof data.summary === "string" ? data.summary : INTENT_TITLES[data.intent],
      last_waiter: typeof data.last_waiter === "string" ? (data.last_waiter as WaiterId) : "concierge",
      saved_at: typeof data.saved_at === "string" ? data.saved_at : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearResumeCase(storage?: CaseStorage | null): void {
  const store = storage === undefined ? browserCaseStorage() : storage;
  if (!store) return;
  try {
    store.removeItem(RESUME_CASE_KEY);
  } catch {
    // 忽略
  }
}

/** 委托下一步的中文说明（服务窗、委托单卡片共用） */
export function nextStepForIntent(intent: GuestIntent): string {
  return INTENT_NEXT_STEPS[intent] ?? INTENT_NEXT_STEPS.other;
}

/** 委托事项的默认标题 */
export function defaultTitleForIntent(intent: GuestIntent): string {
  return INTENT_TITLES[intent] ?? INTENT_TITLES.other;
}
