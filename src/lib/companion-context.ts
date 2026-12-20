/**
 * 第六十八阶段：议小伴（T2 私人助手）多上下文隔离（纯函数）。
 * 同一时刻只绑定一个上下文（议题 / 社区大群 / 未绑定）；
 * 跨议题提问不得混答，必须显式询问是否切换。
 */

export type CompanionContextKind = "issue" | "community" | "direct" | "none";

export interface CompanionContext {
  key: string;
  kind: CompanionContextKind;
  id?: string;
  label: string;
}

export interface ContextOption {
  key: string;
  kind: CompanionContextKind;
  id?: string;
  label: string;
}

export const NO_CONTEXT: CompanionContext = { key: "none", kind: "none", label: "未绑定上下文" };

export function contextPrefix(context: CompanionContext): string {
  if (context.kind === "none") return "【当前上下文：未绑定】";
  return `【当前上下文：${context.label}】`;
}

function coreName(label: string): string {
  return label
    .replace(/^关于\s*/, "")
    .replace(/^(本|我们)?小区/, "")
    .replace(/的费用分摊争议$|的争议$|争议$|议题群$|大群$/g, "")
    .trim();
}

/**
 * 若用户在议题 A 上下文里明确提到另一个议题 B，返回 B；否则返回 null。
 * 只在明确命中其它议题标题（或去掉“关于/争议”后的核心词）时触发，避免误判。
 */
export function detectCrossTopic(
  message: string,
  current: CompanionContext,
  options: ContextOption[]
): ContextOption | null {
  if (current.kind !== "issue") return null;
  const text = message.trim();
  if (!text) return null;
  for (const option of options) {
    if (option.kind !== "issue" || option.key === current.key) continue;
    if (!option.label) continue;
    const core = coreName(option.label);
    const hitFull = option.label.length >= 4 && text.includes(option.label);
    const hitCore = core.length >= 4 && text.includes(core);
    if (hitFull || hitCore) return option;
  }
  return null;
}

export function crossTopicReply(target: ContextOption, current: CompanionContext): string {
  return `我看到你还在讨论「${target.label}」，要不要我先切过去？当前上下文是「${current.label}」，我不会把两件事混在一起答，也不会替你做决定。`;
}

export function serializeContext(context: CompanionContext): string {
  try {
    return JSON.stringify(context);
  } catch {
    return "";
  }
}

export function parseStoredContext(raw: string | null): CompanionContext | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CompanionContext>;
    if (
      parsed &&
      typeof parsed.key === "string" &&
      typeof parsed.label === "string" &&
      (parsed.kind === "issue" || parsed.kind === "community" || parsed.kind === "direct" || parsed.kind === "none")
    ) {
      return {
        key: parsed.key,
        kind: parsed.kind,
        id: typeof parsed.id === "string" ? parsed.id : undefined,
        label: parsed.label,
      };
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}
