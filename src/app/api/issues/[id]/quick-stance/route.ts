import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { isUserMuted } from "@/lib/server/moderation-store";
import { getLatestDelegationRecords } from "@/lib/server/delegation-store";
import { canRepresent } from "@/lib/delegation";

const STANCES = ["support", "oppose", "abstain"] as const;
type Stance = (typeof STANCES)[number];

const STANCE_COPY: Record<Stance, { position: string; reasons: string }> = {
  support: { position: "我投支持", reasons: "尽快推进" },
  oppose: { position: "我投反对", reasons: "目前条件还不成熟" },
  abstain: { position: "我没意见（弃权）", reasons: "先听大家怎么说" },
};

function isStance(value: unknown): value is Stance {
  return typeof value === "string" && STANCES.includes(value as Stance);
}

async function loadStats(admin: ReturnType<typeof createAdminClient>, issueId: string) {
  const [{ data: messages }, { count: deepCount }] = await Promise.all([
    admin
      .from("room_messages")
      .select("payload")
      .eq("issue_id", issueId)
      .eq("message_type", "position_card")
      .limit(500),
    admin
      .from("position_cards")
      .select("id", { count: "exact", head: true })
      .eq("issue_id", issueId)
      .eq("status", "published"),
  ]);
  const quick = (messages ?? []).filter(
    (row) => (row.payload as Record<string, unknown> | null)?.quick_stance === true
  ).length;
  const deep = deepCount ?? 0;
  return { quick, deep, total: quick + deep };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  return NextResponse.json(await loadStats(admin, id));
}

/** 极简表态：不写长文也能被看见；只生成一句话立场卡消息，不替代正式立场卡。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER", message: "加入议题后才能表态" }, { status: 403 });
  }
  if (context.issue.current_stage === "PAUSED" || context.issue.current_stage === "CLOSED") {
    return NextResponse.json(
      { error: "ISSUE_FROZEN", message: "议题当前已休会或结案，只能查看，不能新增表态" },
      { status: 409 }
    );
  }

  let body: { stance?: unknown; on_behalf_of?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  if (!isStance(body.stance)) {
    return NextResponse.json({ error: "INVALID_STANCE" }, { status: 400 });
  }

  const copy = STANCE_COPY[body.stance];
  const text = `${copy.position}，理由：${copy.reasons}。`;
  const admin = createAdminClient();
  if (await isUserMuted(admin, id, context.userId)) {
    return NextResponse.json(
      { error: "MUTED", message: "你已被主持人设为只读，暂时不能表态。" },
      { status: 403 }
    );
  }

  // 委托投票：代理人可代表“当前有效委托给他”的成员表态
  const onBehalfId =
    typeof body.on_behalf_of === "string" && body.on_behalf_of && body.on_behalf_of !== context.userId
      ? body.on_behalf_of
      : "";
  let onBehalfName: string | null = null;
  if (onBehalfId) {
    const records = await getLatestDelegationRecords(admin, id);
    if (!canRepresent(records, onBehalfId, context.userId)) {
      return NextResponse.json(
        { error: "NO_DELEGATION", message: "对方没有把投票权委托给你，或委托已撤销" },
        { status: 403 }
      );
    }
    const { data: profile } = await admin
      .from("profiles")
      .select("display_name")
      .eq("id", onBehalfId)
      .maybeSingle();
    onBehalfName = (profile?.display_name as string | undefined) ?? "居民";
  }

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "position_card",
      body: onBehalfName ? `（代 ${onBehalfName}）${text}` : text,
      payload: {
        kind: "quick_stance",
        quick_stance: true,
        stance: body.stance,
        author_name: context.displayName,
        position: copy.position,
        reasons: copy.reasons,
        acceptable_boundaries: [],
        ...(onBehalfId && onBehalfName
          ? { on_behalf_of_id: onBehalfId, on_behalf_of_name: onBehalfName, delegated: true }
          : {}),
      },
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: "STANCE_INSERT_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "quick_stance_submitted",
    target_type: "issue",
    target_id: id,
    metadata: {
      stance: body.stance,
      message_id: message.id,
      ...(onBehalfId ? { on_behalf_of: onBehalfId } : {}),
    },
  });

  return NextResponse.json({ message, stats: await loadStats(admin, id) }, { status: 201 });
}
