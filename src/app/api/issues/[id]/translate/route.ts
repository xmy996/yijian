import { NextResponse } from "next/server";
import { loadIssueContext } from "@/lib/server/issue-context";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { chatConfigured, chatJsonDetailed, isAiUnavailable } from "@/lib/llm";
import { buildRuleTranslation, normalizeTranslation } from "@/lib/generation-translator";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { failureNotice, providerFromOutcome } from "@/lib/agent-source";
import { createAdminClient } from "@/lib/supabase/admin";

const SYSTEM = [
  "你是社区议事平台里的「跨代际沟通翻译官」。",
  "用户会给你一句邻居的原话，你要帮他把这句话翻译成更可能被听懂的担心与需要。",
  "必须遵守：",
  "1. 只做善意推测，不评判谁对谁错，不给任何一方贴性格标签。",
  "2. 明确区分「原话」和「推测」，推测要具体到担心什么、需要什么。",
  "3. 不教用户操控、激怒或压服对方；建议回复要先共情、再谈事，短而口语。",
  "4. 不编造事实、金额、政策或人物背景；信息不足时 confidence 用 low。",
  "5. 如果原话带攻击性，要把攻击性翻译成未被满足的需要，而不是复述攻击。",
  "6. 必须结合下方当前社区、用户身份/楼栋/产权、当前议题与阶段来理解这句话的语境。",
  '输出 JSON：{"literal": "原话摘要", "subtext": "可能的潜台词", "core_need": "核心需要", "suggested_reply": "建议怎么回", "avoid": "别踩的雷", "confidence": "high"|"medium"|"low"}。',
].join("\n");

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  let body: { message?: unknown; author?: unknown } = {};
  try {
    body = (await request.json()) as { message?: unknown; author?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 300) : "";
  const author = typeof body.author === "string" ? body.author.trim().slice(0, 40) : "";
  if (!message) {
    return NextResponse.json({ error: "MESSAGE_REQUIRED", message: "请先说一句需要翻译的话" }, { status: 400 });
  }

  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;

  // 第七十阶段：翻译官 prompt 同样注入当前社区 / 用户身份 / 议题 / 阶段，禁止无上下文裸答
  const admin = createAdminClient();
  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "议见翻译官（潜台词分析）",
    profile: { display_name: context.displayName, role: context.role },
  });

  const result = await chatJsonDetailed(
    SYSTEM,
    [
      promptContext.promptBlock,
      `说话人：${author || "一位邻居"}`,
      `原话：${message}`,
      "请结合当前语境只返回 JSON。",
    ].join("\n\n"),
    AbortSignal.timeout(20000),
    context.communityId
  );

  if (!result.data) {
    const notice = result.notice ?? failureNotice(result, { platformConfigured: chatConfigured() });
    return NextResponse.json({
      translation: buildRuleTranslation(message, author),
      configured: result.configured,
      source: "rule_fallback",
      provider: "rule",
      notice,
      ai_unavailable: isAiUnavailable(result),
      retryable: true,
      message: `${notice}。当前是规则版翻译，可能不够贴合。`,
    });
  }

  return NextResponse.json({
    translation: normalizeTranslation(result.data, message, author),
    configured: true,
    source: "ai",
    provider: providerFromOutcome(result.source),
    notice: null,
    ai_unavailable: false,
    retryable: false,
  });
}
