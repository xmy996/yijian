import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  archiveEmergency,
  getEmergencyArchive,
  getEmergencyDeclaration,
  getEmergencyResponses,
  recordEmergencyResponse,
} from "@/lib/server/emergency-store";
import { getOwnershipMap } from "@/lib/server/ownership-store";
import { canVoteInBallot, votingRightOf } from "@/lib/ownership";
import { evaluateEmergency, normalizeEmergencyAction } from "@/lib/emergency";

async function statePayload(issueId: string, userId: string, isMember: boolean) {
  const admin = createAdminClient();
  const [declaration, responses, archive, memberRes] = await Promise.all([
    getEmergencyDeclaration(admin, issueId),
    getEmergencyResponses(admin, issueId, userId),
    getEmergencyArchive(admin, issueId),
    admin.from("issue_members").select("user_id").eq("issue_id", issueId),
  ]);
  const memberIds = (memberRes.data ?? []).map((row) => row.user_id as string);
  const ownershipMap = await getOwnershipMap(admin, memberIds);
  const ownerIds = memberIds.filter((memberId) => canVoteInBallot(ownershipMap.get(memberId)));
  const ownerSet = new Set(ownerIds);
  const agrees = responses.agrees.filter((id) => ownerSet.has(id)).length;
  const reviews = responses.reviews.filter((id) => ownerSet.has(id)).length;
  const verdict = evaluateEmergency({ agrees, reviews, ownerCount: ownerIds.length }, archive.archived);
  const myOwnership = ownershipMap.get(userId) ?? null;
  return {
    declared: Boolean(declaration),
    title: declaration?.title ?? null,
    reason: declaration?.reason ?? null,
    declared_at: declaration?.declared_at ?? null,
    is_member: isMember,
    agrees,
    reviews,
    owner_count: ownerIds.length,
    required: verdict.required,
    ratio: verdict.ratio,
    review_blocked: verdict.reviewBlocked,
    archived: archive.archived,
    archived_at: archive.at,
    my_action: responses.myAction,
    voting_role: myOwnership ?? "owner",
    voting_right: votingRightOf(myOwnership),
    can_agree: canVoteInBallot(myOwnership),
  };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  return NextResponse.json(await statePayload(id, context.userId, context.isMember || context.isHost));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  let body: { action?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = normalizeEmergencyAction(body.action);
  if (!action) return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });

  const admin = createAdminClient();
  const declaration = await getEmergencyDeclaration(admin, id);
  if (!declaration) {
    return NextResponse.json({ error: "NOT_EMERGENCY", message: "该议题不是紧急直通车议题。" }, { status: 400 });
  }

  if (action === "agree") {
    const ownership = (await getOwnershipMap(admin, [context.userId])).get(context.userId) ?? null;
    if (!canVoteInBallot(ownership)) {
      return NextResponse.json(
        {
          error: "TENANT_NO_VOTE",
          message: "紧急同意属于业主表决。租户可以选择【要求复核】，你的意见同样会被记录。",
        },
        { status: 403 }
      );
    }
  }

  await recordEmergencyResponse(admin, { issueId: id, actorId: context.userId, action });

  const state = await statePayload(id, context.userId, true);
  const verdict = evaluateEmergency(
    { agrees: state.agrees, reviews: state.reviews, ownerCount: state.owner_count },
    state.archived
  );
  if (verdict.shouldArchive) {
    await archiveEmergency(admin, {
      issueId: id,
      actorId: context.userId,
      agrees: state.agrees,
      ownerCount: state.owner_count,
      required: verdict.required,
    });
    await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: null,
      message_type: "system",
      body: `【应急预案已归档】${state.agrees}/${state.owner_count} 名业主同意（阈值 ${verdict.required} 人）。居委会可先处置、后补流程，处置过程须在议见轨迹留痕。`,
      payload: {
        kind: "emergency_archived",
        host_ai: true,
        author_name: "小议",
        urgency: "critical",
        agrees: state.agrees,
        owner_count: state.owner_count,
      },
    });
  }

  return NextResponse.json({
    ...(await statePayload(id, context.userId, true)),
    message:
      action === "review"
        ? "已记录复核请求。超过 30% 业主要求复核时，系统不会自动归档。"
        : verdict.shouldArchive
          ? "已达 30% 阈值，应急预案已自动归档。"
          : "已记录紧急同意。达到 30% 业主同意后自动归档。",
  });
}
