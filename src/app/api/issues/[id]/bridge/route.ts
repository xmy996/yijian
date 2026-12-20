import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { chatJsonDetailed } from "@/lib/llm";
import { buildRuleBridge, normalizeBridge, type BridgeInput } from "@/lib/generation-translator";

const SYSTEM = [
  "你是社区议事厅里的「中立总结翻译官」。",
  "你会收到最近一段公开讨论，请整理成一张双方都能看下去的总结卡。",
  "必须遵守：",
  "1. 不评判谁对谁错，不站队，不给任何一方贴标签。",
  "2. 双方各用一组「需要 / 担心」来表达，不点名攻击。",
  "3. 找出至少一条共同点，再给一个可执行的折中建议。",
  "4. 列出还需要补充的事实，而不是替双方下结论。",
  "5. 不编造对话中没有出现的事实、金额或人物。",
  '输出 JSON：{"title": "标题", "side_a": {"label": "一方", "need": "需要", "concern": "担心"}, "side_b": {...}, "common_ground": "共同点", "compromise": "折中建议", "facts": ["待补充事实"], "caution": "边界提醒"}。',
].join("\n");

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;

  const admin = createAdminClient();
  const { data: recentBridge } = await admin
    .from("room_messages")
    .select("id, payload, created_at")
    .eq("issue_id", id)
    .eq("message_type", "system")
    .order("created_at", { ascending: false })
    .limit(30);
  const lastBridge = (recentBridge ?? []).find((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (payload.kind !== "bridge_summary") return false;
    const createdAt = new Date(row.created_at as string).getTime();
    return Date.now() - createdAt < 5 * 60 * 1000;
  });
  if (lastBridge) {
    return NextResponse.json(
      { error: "BRIDGE_COOLDOWN", message: "刚刚已经生成过一张总结卡，先看看大家有没有回应，五分钟后再试。" },
      { status: 429 }
    );
  }

  const [{ data: messageRows }, { data: cardRows }] = await Promise.all([
    admin
      .from("room_messages")
      .select("sender_id, body, payload, created_at")
      .eq("issue_id", id)
      .in("message_type", ["text", "position_card"])
      .order("created_at", { ascending: false })
      .limit(40),
    admin
      .from("position_cards")
      .select("position, status")
      .eq("issue_id", id)
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const senderIds = Array.from(new Set((messageRows ?? []).map((row) => row.sender_id as string)));
  const { data: profiles } = senderIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", senderIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const nameOf = new Map((profiles ?? []).map((row) => [row.id as string, (row.display_name as string) || "邻居"]));

  const input: BridgeInput = {
    messages: (messageRows ?? [])
      .slice()
      .reverse()
      .map((row) => {
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        return {
          author: nameOf.get(row.sender_id as string) ?? "邻居",
          body: (row.body as string) ?? "",
          stance: typeof payload.stance === "string" ? payload.stance : undefined,
        };
      })
      .filter((message) => message.body.trim().length > 0),
    positions: (cardRows ?? []).map((row) => (row.position as string) ?? "").filter(Boolean),
  };

  if (input.messages.length === 0 && input.positions.length === 0) {
    return NextResponse.json(
      { error: "NOTHING_TO_TRANSLATE", message: "这个议题还没有可总结的公开表达。" },
      { status: 409 }
    );
  }

  const fallback = buildRuleBridge(input);
  // 第七十阶段：注入当前社区 / 用户身份 / 楼栋产权 / 议题 / 阶段
  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "议题群桥接助手",
    profile: { display_name: context.displayName, role: context.role },
  });
  const result = await chatJsonDetailed(
    SYSTEM,
    [
      promptContext.promptBlock,
      "",
      "最近的公开讨论（按时间顺序）：",
      ...input.messages.slice(-24).map((message) => `${message.author}：${message.body}`),
      "",
      "已发布的立场卡：",
      ...input.positions.slice(0, 6).map((position) => `- ${position}`),
      "",
      "请只返回 JSON。",
    ].join("\n"),
    AbortSignal.timeout(20000),
    context.communityId
  );

  const summary = result.data ? normalizeBridge(result.data, fallback) : fallback;

  const { data: inserted, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: "议见翻译官整理了一张中立总结卡：先把双方真正担心的东西摆出来。",
      payload: {
        kind: "bridge_summary",
        author_name: "议见翻译官",
        official: true,
        summary,
        ai_assisted: Boolean(result.data),
      },
    })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(
    { summary, message_id: inserted.id, configured: result.configured, ai_assisted: Boolean(result.data) },
    { status: 201 }
  );
}
