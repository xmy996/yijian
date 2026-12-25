/**
 * 页面动作（白名单）。
 *
 * 服务窗与委托单里的“下一步”只能走这五种动作，禁止任意脚本 / eval / 内联事件：
 * - navigate：站内跳转（必须以 / 开头，且不是 // 外链）
 * - open_url：打开外部链接（仅 https，且 host 在白名单内）
 * - scroll_to：滚动到 data-agent-target="x" 的元素
 * - highlight：高亮 data-agent-target="x" 的元素
 * - prefill：把文字填进客户端输入框（不提交、不发送）
 * - open_confirm：把确认卡滚到眼前并聚焦（只打开，不点确认按钮，绝不代替用户确认）
 */

export type UiAction =
  | { kind: "navigate"; href: string; label?: string }
  | { kind: "open_url"; href: string; label?: string }
  | { kind: "scroll_to"; target: string; label?: string }
  | { kind: "highlight"; target: string; label?: string }
  | { kind: "prefill"; target?: string; value: string; label?: string }
  | { kind: "open_confirm"; target: string; label?: string };

export interface UiActionEnv {
  navigate?: (href: string) => void;
  openExternal?: (href: string) => void;
  scrollTo?: (target: string) => void;
  highlight?: (target: string) => void;
  prefill?: (target: string | undefined, value: string) => void;
  openConfirm?: (target: string) => void;
}

export type UiActionValidation = { ok: true; action: UiAction } | { ok: false; reason: string };

export const UI_ACTION_KINDS = ["navigate", "open_url", "scroll_to", "highlight", "prefill", "open_confirm"] as const;

/** 外部链接白名单：只允许议见自有域名 */
export const ALLOWED_EXTERNAL_HOSTS = ["yijian.com", "www.yijian.com"];

const TARGET_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;
const MAX_HREF_LENGTH = 300;
const MAX_PREFILL_LENGTH = 200;

/** data-agent-target 的合法值（只允许小写字母、数字、短横线） */
export function isSafeTarget(target: unknown): target is string {
  return typeof target === "string" && TARGET_PATTERN.test(target);
}

export function selectorForTarget(target: string): string {
  return `[data-agent-target="${target}"]`;
}

function isInternalHref(href: unknown): href is string {
  if (typeof href !== "string") return false;
  if (href.length === 0 || href.length > MAX_HREF_LENGTH) return false;
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  if (/[\r\n\t\\]/.test(href)) return false;
  try {
    // 用固定 base 解析，确保仍是同一站内的相对路径（javascript:、data: 等都会被挡掉）
    const parsed = new URL(href, "https://yijian.local");
    return parsed.origin === "https://yijian.local";
  } catch {
    return false;
  }
}

function parseHttpsUrl(href: unknown): URL | null {
  if (typeof href !== "string" || href.length > MAX_HREF_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!ALLOWED_EXTERNAL_HOSTS.includes(parsed.hostname)) return null;
  return parsed;
}

export function validateUiAction(input: unknown): UiActionValidation {
  if (!input || typeof input !== "object") return { ok: false, reason: "NOT_AN_ACTION" };
  const action = input as Record<string, unknown>;
  switch (action.kind) {
    case "navigate": {
      if (!isInternalHref(action.href)) return { ok: false, reason: "UNSAFE_HREF" };
      return { ok: true, action: { kind: "navigate", href: action.href, label: asLabel(action.label) } };
    }
    case "open_url": {
      const parsed = parseHttpsUrl(action.href);
      if (!parsed) return { ok: false, reason: "UNSAFE_EXTERNAL_URL" };
      return { ok: true, action: { kind: "open_url", href: parsed.toString(), label: asLabel(action.label) } };
    }
    case "scroll_to":
    case "highlight":
    case "open_confirm": {
      if (!isSafeTarget(action.target)) return { ok: false, reason: "UNSAFE_TARGET" };
      return { ok: true, action: { kind: action.kind, target: action.target, label: asLabel(action.label) } };
    }
    case "prefill": {
      if (typeof action.value !== "string") return { ok: false, reason: "PREFILL_REQUIRES_VALUE" };
      if (action.value.length > MAX_PREFILL_LENGTH) return { ok: false, reason: "PREFILL_TOO_LONG" };
      if (action.target !== undefined && !isSafeTarget(action.target)) {
        return { ok: false, reason: "UNSAFE_TARGET" };
      }
      return {
        ok: true,
        action: {
          kind: "prefill",
          target: action.target as string | undefined,
          value: action.value,
          label: asLabel(action.label),
        },
      };
    }
    default:
      return { ok: false, reason: "UNKNOWN_KIND" };
  }
}

function asLabel(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 40 ? value : undefined;
}

/** 校验并执行；非法动作或执行异常都返回 false，不抛给页面 */
export function runUiAction(input: unknown, env: UiActionEnv = {}): boolean {
  const validation = validateUiAction(input);
  if (!validation.ok) return false;
  const action = validation.action;
  try {
    switch (action.kind) {
      case "navigate":
        env.navigate?.(action.href);
        return true;
      case "open_url":
        env.openExternal?.(action.href);
        return true;
      case "scroll_to":
        env.scrollTo?.(action.target);
        return true;
      case "highlight":
        env.highlight?.(action.target);
        return true;
      case "prefill":
        env.prefill?.(action.target, action.value);
        return true;
      case "open_confirm":
        env.openConfirm?.(action.target);
        return true;
      default:
        return false;
    }
  } catch {
    return false;
  }
}

/** 浏览器环境下的默认执行器：滚动 / 高亮 / 预填，全部基于 data-agent-target */
export function browserUiActionEnv(): UiActionEnv {
  const find = (target: string): HTMLElement | null => {
    try {
      return document.querySelector<HTMLElement>(selectorForTarget(target));
    } catch {
      return null;
    }
  };
  return {
    navigate: (href) => {
      window.location.assign(href);
    },
    openExternal: (href) => {
      window.open(href, "_blank", "noopener,noreferrer");
    },
    scrollTo: (target) => {
      find(target)?.scrollIntoView({ behavior: "smooth", block: "center" });
    },
    highlight: (target) => {
      const node = find(target);
      if (!node) return;
      node.classList.add("yj-agent-highlight");
      window.setTimeout(() => node.classList.remove("yj-agent-highlight"), 2400);
    },
    openConfirm: (target) => {
      const node = find(target);
      if (!node) return;
      // 只把确认卡送到眼前并聚焦，绝不代替用户点确认
      node.scrollIntoView({ behavior: "smooth", block: "center" });
      node.classList.add("yj-agent-highlight");
      window.setTimeout(() => node.classList.remove("yj-agent-highlight"), 2400);
      try {
        node.focus({ preventScroll: true });
      } catch {
        // 非聚焦元素忽略
      }
    },
    prefill: (target, value) => {
      if (!target) return;
      const node = find(target);
      if (!(node instanceof HTMLInputElement) && !(node instanceof HTMLTextAreaElement)) return;
      // React 受控输入框必须走原生 value setter，再派发 input，onChange 才会真正更新 state
      const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      node.focus();
      if (setter) setter.call(node, value);
      else node.value = value;
      node.dispatchEvent(new Event("input", { bubbles: true }));
    },
  };
}
