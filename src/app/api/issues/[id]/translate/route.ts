import { NextResponse } from "next/server";
import { loadIssueContext } from "@/lib/server/issue-context";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { chatJsonDetailed } from "@/lib/llm";
import { buildRuleTranslation, normalizeTranslation } from "@/lib/generation-translator";

const SYSTEM = [
  "你是社区议事平台里的「跨代际沟通翻译官」。",
  "用户会给你一句邻居的原话，你要帮他把这句话翻译成更可能被听懂的担心与需要。",
  "必须遵守：",
  "1. 只做善意推测，不评判谁对谁错，不给任何一方贴性格标签。",
  "2. 明确区分「原话」和「推测」，推测要具体到担心什么、需要什么。",
  "3. 不教用户操控、激怒或压服对方；建议回复要先共情、再谈事，短而口语。",
  "4. 不编造事实、金额、政策或人物背景；信息不足时 confidence 用 low。",
  "5. 如果原话带攻击性，要把攻击性翻译成未被满足的需要，而不是复述攻击。",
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

  const result = await chatJsonDetailed(
    SYSTEM,
    `说话人：${author || "一位邻居"}\n原话：${message}\n请只返回 JSON。`,
    AbortSignal.timeout(20000),
    context.communityId
  );

  if (!result.data) {
    return NextResponse.json({
      translation: buildRuleTranslation(message, author),
      configured: result.configured,
      message: result.error ?? "模型暂时不可用，已用本地规则给出参考。",
    });
  }

  return NextResponse.json({
    translation: normalizeTranslation(result.data, message, author),
    configured: true,
  });
}
