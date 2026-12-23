import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { issueBelongsToCommunity } from "@/lib/server/community-scope";
import { getHandoff, setHandoffStatus } from "@/lib/agent-handoff";
import { executeConfirmNudge, executeCreateIssue } from "@/lib/server/agent-actions";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const { id } = await context.params;
  const admin = createAdminClient();
  const handoff = await getHandoff(admin, id);
  if (!handoff) return NextResponse.json({ error: "HANDOFF_NOT_FOUND" }, { status: 404 });

  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId || access.communityId !== handoff.community_id) {
    return NextResponse.json({ error: "HANDOFF_NOT_FOUND" }, { status: 404 });
  }
  if (handoff.issue_id && !(await issueBelongsToCommunity(admin, handoff.issue_id, access.communityId))) {
    return NextResponse.json({ error: "HANDOFF_NOT_FOUND" }, { status: 404 });
  }
  if (handoff.status !== "pending") {
    return NextResponse.json({ error: "HANDOFF_NOT_PENDING", status: handoff.status }, { status: 409 });
  }
  if (handoff.to_agent !== "human") {
    return NextResponse.json({ error: "HANDOFF_NOT_FOR_HUMAN" }, { status: 400 });
  }
  const trigger = handoff.trigger_event;
  if (trigger !== "issue_create_confirm" && trigger !== "task_overdue_detected") {
    return NextResponse.json({ error: "UNSUPPORTED_TRIGGER", trigger_event: trigger }, { status: 400 });
  }

  // 先确认，再执行；执行失败时保持 confirmed，不标记 executed
  try {
    await setHandoffStatus(admin, id, "confirmed");
  } catch (error) {
    return NextResponse.json(
      { error: "HANDOFF_CONFIRM_FAILED", message: error instanceof Error ? error.message : "确认失败" },
      { status: 409 }
    );
  }

  const payload = handoff.payload ?? {};
  try {
    if (trigger === "issue_create_confirm") {
      const existingIds = Array.isArray(payload.handoff_ids)
        ? (payload.handoff_ids as unknown[]).filter((item): item is string => typeof item === "string")
        : [];
      const handoffIds = Array.from(new Set([...existingIds, id]));
      const result = await executeCreateIssue(
        admin,
        user.id,
        { ...payload, handoff_id: id, handoff_ids: handoffIds },
        "create_issue"
      );
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error, message: result.message ?? "创建议题失败", handoff_status: "confirmed" },
          { status: 500 }
        );
      }
      let updated = await getHandoff(admin, id);
      if (updated?.status === "confirmed") updated = await setHandoffStatus(admin, id, "executed");
      return NextResponse.json({ ok: true, issue: result.issue, handoff: updated });
    }

    const result = await executeConfirmNudge(admin, user.id, {
      issue_id: payload.issue_id ?? handoff.issue_id,
      body: payload.nudge_body ?? payload.body,
      task_id: payload.task_id,
      source: payload.source ?? "fidelity",
      card_id: payload.card_id,
    });
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, message: result.message ?? "催办发送失败", handoff_status: "confirmed" },
        { status: 500 }
      );
    }
    let updated = await getHandoff(admin, id);
    if (updated?.status === "confirmed") updated = await setHandoffStatus(admin, id, "executed");
    return NextResponse.json({ ok: true, message_id: result.message_id, handoff: updated });
  } catch (error) {
    return NextResponse.json(
      {
        error: "HANDOFF_EXECUTION_FAILED",
        message: error instanceof Error ? error.message : "执行失败",
        handoff_status: "confirmed",
      },
      { status: 500 }
    );
  }
}
