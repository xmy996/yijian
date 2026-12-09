import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  activeDelegations,
  normalizeDelegationScope,
  validateDelegation,
  type DelegationMember,
  type DelegationRecord,
} from "@/lib/delegation";
import {
  getLatestDelegationRecords,
  revokeDelegation,
  setDelegation,
} from "@/lib/server/delegation-store";

type MemberRow = { user_id: string; stakeholder_type: string };

async function loadMembers(
  admin: ReturnType<typeof createAdminClient>,
  issueId: string
): Promise<{ members: DelegationMember[]; memberIds: string[]; names: Map<string, string> }> {
  const { data: memberRows } = await admin
    .from("issue_members")
    .select("user_id, stakeholder_type")
    .eq("issue_id", issueId);
  const rows = (memberRows ?? []) as MemberRow[];
  const memberIds = rows.map((row) => row.user_id);
  const { data: profiles } = memberIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", memberIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const names = new Map((profiles ?? []).map((row) => [row.id as string, (row.display_name as string) ?? "居民"]));
  return {
    members: rows.map((row) => ({
      user_id: row.user_id,
      display_name: names.get(row.user_id) ?? "居民",
      stakeholder_type: row.stakeholder_type,
    })),
    memberIds,
    names,
  };
}

function buildPayload(
  records: DelegationRecord[],
  members: DelegationMember[],
  names: Map<string, string>,
  userId: string
) {
  const active = activeDelegations(records);
  const mine = active.find((record) => record.delegator_id === userId) ?? null;
  const delegators = active
    .filter((record) => record.delegate_id === userId)
    .map((record) => ({
      delegator_id: record.delegator_id,
      delegator_name: names.get(record.delegator_id) ?? "居民",
      scope: record.scope,
      created_at: record.created_at ?? null,
    }));
  return {
    members,
    active: active.map((record) => ({
      delegator_id: record.delegator_id,
      delegator_name: names.get(record.delegator_id) ?? "居民",
      delegate_id: record.delegate_id,
      delegate_name: names.get(record.delegate_id) ?? "居民",
      scope: record.scope,
      created_at: record.created_at ?? null,
    })),
    my_delegation: mine
      ? {
          delegate_id: mine.delegate_id,
          delegate_name: names.get(mine.delegate_id) ?? "居民",
          scope: mine.scope,
          created_at: mine.created_at ?? null,
        }
      : null,
    delegators,
  };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  const [{ members, names }, records] = await Promise.all([
    loadMembers(admin, id),
    getLatestDelegationRecords(admin, id),
  ]);
  return NextResponse.json(buildPayload(records, members, names, context.userId));
}

/** 建立委托：只能委托给本议题的其他成员 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember) {
    return NextResponse.json(
      { error: "NOT_ISSUE_MEMBER", message: "加入议题后才能委托投票" },
      { status: 403 }
    );
  }
  if (context.issue.current_stage === "CLOSED") {
    return NextResponse.json(
      { error: "ISSUE_CLOSED", message: "议题已结案，不能再建立新的委托" },
      { status: 409 }
    );
  }

  let body: { delegate_id?: unknown; scope?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const delegateId = typeof body.delegate_id === "string" ? body.delegate_id : "";
  const scope = normalizeDelegationScope(body.scope);

  const admin = createAdminClient();
  const { memberIds, members, names } = await loadMembers(admin, id);
  const validation = validateDelegation({
    delegatorId: context.userId,
    delegateId,
    memberIds,
  });
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.code, message: validation.message },
      { status: 400 }
    );
  }

  try {
    await setDelegation(admin, {
      issueId: id,
      actorId: context.userId,
      delegatorId: context.userId,
      delegateId,
      scope,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "DELEGATION_FAILED", message: error instanceof Error ? error.message : "委托失败" },
      { status: 400 }
    );
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "vote_delegation_created",
    target_type: "issue",
    target_id: id,
    metadata: { delegator_id: context.userId, delegate_id: delegateId, scope },
  });

  const records = await getLatestDelegationRecords(admin, id);
  return NextResponse.json({ ok: true, ...buildPayload(records, members, names, context.userId) }, { status: 201 });
}

/** 撤销自己的委托：代理人随即失去代表资格 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const admin = createAdminClient();
  const [{ members, names }, records] = await Promise.all([
    loadMembers(admin, id),
    getLatestDelegationRecords(admin, id),
  ]);
  const mine = records.find(
    (record) => record.delegator_id === context.userId && record.status === "active"
  );
  if (!mine) {
    return NextResponse.json(
      { error: "NO_ACTIVE_DELEGATION", message: "你当前没有生效中的委托" },
      { status: 404 }
    );
  }

  try {
    await revokeDelegation(admin, {
      issueId: id,
      actorId: context.userId,
      delegatorId: context.userId,
      delegateId: mine.delegate_id,
      scope: mine.scope,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "REVOKE_FAILED", message: error instanceof Error ? error.message : "撤销失败" },
      { status: 400 }
    );
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "vote_delegation_revoked",
    target_type: "issue",
    target_id: id,
    metadata: { delegator_id: context.userId, delegate_id: mine.delegate_id },
  });

  const next = await getLatestDelegationRecords(admin, id);
  return NextResponse.json({ ok: true, ...buildPayload(next, members, names, context.userId) });
}
