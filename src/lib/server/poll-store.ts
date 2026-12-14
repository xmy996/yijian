import type { SupabaseClient } from "@supabase/supabase-js";
import type { PollDefinition, PollOptionResult, PollState } from "@/lib/poll";
export { derivePollClosure } from "@/lib/poll";
import { getOwnershipMap } from "@/lib/server/ownership-store";
import {
  canVoteInBallot,
  normalizeTenantDemandPayload,
  votingRightOf,
  type OwnershipStatus,
  type TenantDemandRecord,
} from "@/lib/ownership";

/**
 * 从 room_messages 读取极简表决的定义与投票统计。投票与定义都存在 payload 中，不新增表/列。
 * 第五十九阶段起：只有业主/家属的 poll_vote 计票；租户的 tenant_demand 单独收集、原样保留。
 */
export async function loadPollState(
  admin: SupabaseClient,
  issueId: string,
  userId: string
): Promise<PollState | null> {
  const [issueRes, defRes, voteRes, memberRes, demandRes] = await Promise.all([
    admin
      .from("issues")
      .select("id,title,current_stage,closure_type,consensus_threshold,created_by")
      .eq("id", issueId)
      .maybeSingle(),
    admin
      .from("room_messages")
      .select("id, payload")
      .eq("issue_id", issueId)
      .contains("payload", { kind: "poll_definition" })
      .order("created_at", { ascending: true })
      .limit(1),
    admin
      .from("room_messages")
      .select("id, sender_id, payload")
      .eq("issue_id", issueId)
      .contains("payload", { kind: "poll_vote" }),
    admin.from("issue_members").select("user_id").eq("issue_id", issueId),
    admin
      .from("room_messages")
      .select("id, sender_id, body, payload, created_at")
      .eq("issue_id", issueId)
      .contains("payload", { kind: "tenant_demand" })
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (issueRes.error || !issueRes.data) return null;
  const issue = issueRes.data;
  const memberIds = new Set((memberRes.data ?? []).map((m) => m.user_id as string));

  const defRow = (defRes.data ?? [])[0];
  const payload = (defRow?.payload ?? null) as
    | ({ kind?: string } & Partial<PollDefinition>)
    | null;
  const definition: PollDefinition | null =
    payload && Array.isArray(payload.options)
      ? {
          question: typeof payload.question === "string" ? payload.question : "",
          options: payload.options.filter((o): o is string => typeof o === "string"),
          multi: payload.multi === true,
        }
      : null;

  // 产权状态：一次批量读取，避免前端能改票数
  const ownershipMap = await getOwnershipMap(admin, [
    ...memberIds,
    userId,
    ...(voteRes.data ?? []).map((row) => row.sender_id as string),
  ]);
  const myOwnership: OwnershipStatus | null = ownershipMap.get(userId) ?? null;
  const votingRight = votingRightOf(myOwnership);
  const ownerMemberIds = [...memberIds].filter((memberId) =>
    canVoteInBallot(ownershipMap.get(memberId))
  );

  // sender_id -> 所选选项下标集合（多选可多个）；租户票不计入
  const userVotes = new Map<string, Set<number>>();
  for (const row of voteRes.data ?? []) {
    const sender = row.sender_id as string;
    if (!canVoteInBallot(ownershipMap.get(sender))) continue;
    const vp = (row.payload ?? {}) as { kind?: string; option_index?: number };
    if (typeof vp.option_index !== "number") continue;
    if (!userVotes.has(sender)) userVotes.set(sender, new Set());
    userVotes.get(sender)!.add(vp.option_index);
  }

  const results: PollOptionResult[] = (definition?.options ?? []).map((option, index) => {
    let count = 0;
    for (const set of userVotes.values()) if (set.has(index)) count += 1;
    return { index, option, count };
  });

  const totalVoters = userVotes.size;
  const myVotes = canVoteInBallot(myOwnership)
    ? Array.from(userVotes.get(userId) ?? []).sort((a, b) => a - b)
    : [];

  let winner: number | null = null;
  if (results.length > 0) {
    const max = Math.max(...results.map((r) => r.count));
    if (max > 0) {
      const top = results.filter((r) => r.count === max);
      if (top.length === 1) winner = top[0].index;
    }
  }

  const demandRows = demandRes.data ?? [];
  const tenantDemands: TenantDemandRecord[] = demandRows
    .map((row) =>
      normalizeTenantDemandPayload(
        row.payload,
        (row.body as string | null) ?? "",
        row.id as string,
        row.created_at as string
      )
    )
    .filter((item): item is TenantDemandRecord => Boolean(item));
  const myDemandRow = demandRows.find((row) => row.sender_id === userId);
  const myDemand = myDemandRow
    ? tenantDemands.find((item) => item.id === myDemandRow.id) ?? null
    : null;

  return {
    issue_id: issueId,
    title: issue.title as string,
    definition,
    results,
    my_votes: myVotes,
    total_voters: totalVoters,
    owner_voter_count: totalVoters,
    member_count: memberIds.size,
    owner_member_count: ownerMemberIds.length,
    closed: issue.current_stage === "CLOSED",
    closure_type: (issue.closure_type as string | null) ?? null,
    consensus_threshold: issue.consensus_threshold as number,
    is_host: issue.created_by === userId,
    is_member: memberIds.has(userId),
    winner_index: winner,
    voting_role: myOwnership ?? "owner",
    voting_right: votingRight,
    can_vote: votingRight === "full",
    tenant_demands: tenantDemands,
    tenant_demand_count: tenantDemands.length,
    my_demand: myDemand,
  };
}
