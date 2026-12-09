import type { SupabaseClient } from "@supabase/supabase-js";
import type { PollDefinition, PollOptionResult, PollState } from "@/lib/poll";

/** 从 room_messages 读取极简表决的定义与投票统计。投票与定义都存在 payload 中，不新增表/列。 */
export async function loadPollState(
  admin: SupabaseClient,
  issueId: string,
  userId: string
): Promise<PollState | null> {
  const [issueRes, defRes, voteRes, memberRes] = await Promise.all([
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

  // sender_id -> 所选选项下标集合（多选可多个）
  const userVotes = new Map<string, Set<number>>();
  for (const row of voteRes.data ?? []) {
    const sender = row.sender_id as string;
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
  const myVotes = Array.from(userVotes.get(userId) ?? []).sort((a, b) => a - b);

  let winner: number | null = null;
  if (results.length > 0) {
    const max = Math.max(...results.map((r) => r.count));
    if (max > 0) {
      const top = results.filter((r) => r.count === max);
      if (top.length === 1) winner = top[0].index;
    }
  }

  return {
    issue_id: issueId,
    title: issue.title as string,
    definition,
    results,
    my_votes: myVotes,
    total_voters: totalVoters,
    member_count: memberIds.size,
    closed: issue.current_stage === "CLOSED",
    closure_type: (issue.closure_type as string | null) ?? null,
    consensus_threshold: issue.consensus_threshold as number,
    is_host: issue.created_by === userId,
    is_member: memberIds.has(userId),
    winner_index: winner,
  };
}

/** 重新统计并判定最高票是否达到共识阈值，返回应写入的 closure_type */
export function derivePollClosure(state: PollState): "closed_with_consensus" | "closed_without_consensus" {
  if (state.winner_index === null || state.total_voters === 0) return "closed_without_consensus";
  const top = state.results.find((r) => r.index === state.winner_index);
  const share = top ? top.count / state.total_voters : 0;
  return share >= state.consensus_threshold ? "closed_with_consensus" : "closed_without_consensus";
}
