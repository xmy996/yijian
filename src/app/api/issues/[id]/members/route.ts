import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { resolveDisplayName } from "@/lib/privacy";
import { consensusConfirmationItems, validateConsensusContent } from "@/lib/consensus-card";

/** 议题成员：供议见厅左栏成员列表与实时人数使用 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND", message: "请先登录" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: memberRows, error } = await admin
    .from("issue_members")
    .select("user_id, stakeholder_type, joined_at")
    .eq("issue_id", id)
    .order("joined_at", { ascending: true });
  if (error) {
    return NextResponse.json({ error: "MEMBERS_LOAD_FAILED", message: error.message }, { status: 500 });
  }

  const rows = memberRows ?? [];
  const userIds = rows.map((row) => row.user_id as string);
  const { data: profiles } = userIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", userIds)
    : { data: [] as Array<{ id: string; display_name: string | null }> };
  const nameMap = new Map(
    (profiles ?? []).map((profile) => [
      profile.id as string,
      resolveDisplayName(profile.display_name as string | null, profile.id as string),
    ])
  );

  // 本阶段“已完成任务”的成员，用于成员列表的绿色勾
  const stage = context.issue.current_stage;
  const doneSet = new Set<string>();
  if (stage === "DRAFT" || stage === "FRAMING") {
    const { data: messages } = await admin
      .from("room_messages")
      .select("sender_id")
      .eq("issue_id", id)
      .neq("message_type", "system")
      .not("sender_id", "is", null);
    for (const message of messages ?? []) doneSet.add(message.sender_id as string);
  } else if (stage === "POSITIONING") {
    const { data: cards } = await admin
      .from("position_cards")
      .select("user_id")
      .eq("issue_id", id)
      .eq("status", "published");
    for (const card of cards ?? []) doneSet.add(card.user_id as string);
  } else if (stage === "HYBRIDIZING") {
    const { data: bundles } = await admin.from("proposal_bundles").select("id").eq("issue_id", id);
    const bundleIds = (bundles ?? []).map((bundle) => bundle.id as string);
    if (bundleIds.length > 0) {
      const { data: evaluations } = await admin
        .from("bundle_evaluations")
        .select("user_id")
        .in("bundle_id", bundleIds);
      for (const evaluation of evaluations ?? []) doneSet.add(evaluation.user_id as string);
    }
  } else if (stage === "CONSOLIDATING") {
    const { data: card } = await admin
      .from("consensus_cards")
      .select("id, content")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const validation = card ? validateConsensusContent(card.content) : null;
    if (card && validation?.ok) {
      const items = consensusConfirmationItems(validation.content);
      const { data: logs } = await admin
        .from("audit_logs")
        .select("actor_id, metadata")
        .eq("action", "consensus_item_confirmed")
        .eq("target_id", card.id as string);
      const counts = new Map<string, Set<string>>();
      for (const log of logs ?? []) {
        const actor = log.actor_id as string;
        const metadata = (log.metadata ?? {}) as Record<string, unknown>;
        const itemKey = typeof metadata.item_key === "string" ? metadata.item_key : "";
        if (!itemKey) continue;
        if (!counts.has(actor)) counts.set(actor, new Set());
        counts.get(actor)?.add(itemKey);
      }
      for (const [actor, keys] of counts) {
        if (keys.size >= items.length) doneSet.add(actor);
      }
    }
  }

  return NextResponse.json({
    members: rows.map((row) => ({
      user_id: row.user_id as string,
      display_name: nameMap.get(row.user_id as string) ?? "一位邻居",
      stakeholder_type: (row.stakeholder_type as string | null) ?? "resident",
      joined_at: row.joined_at as string | null,
      stage_done: doneSet.has(row.user_id as string),
    })),
    count: rows.length,
  });
}
