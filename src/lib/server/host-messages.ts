import type { createAdminClient } from "@/lib/supabase/admin";
import { buildMeetingSummary, buildTensionMessage, detectTension } from "@/lib/host-ai";

type Admin = ReturnType<typeof createAdminClient>;

const TENSION_THROTTLE_MS = 10 * 60 * 1000;
const SUMMARY_THROTTLE_MS = 3 * 60 * 1000;
const NUDGE_INTERVAL_MS = 72 * 60 * 60 * 1000;

async function hasRecentHostMessage(admin: Admin, issueId: string, kinds: string[], withinMs: number) {
  const since = new Date(Date.now() - withinMs).toISOString();
  const { data } = await admin
    .from("room_messages")
    .select("payload")
    .eq("issue_id", issueId)
    .eq("message_type", "system")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(30);
  return (data ?? []).some((row) => {
    const kind = (row.payload as Record<string, unknown> | null)?.kind;
    return typeof kind === "string" && kinds.includes(kind);
  });
}

/** 以“小议”身份插入一条系统消息（sender 记为议题发起人，便于满足外键） */
export async function insertHostMessage(
  admin: Admin,
  issueId: string,
  hostId: string,
  body: string,
  kind: string,
  extra: Record<string, unknown> = {}
) {
  const { data, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: issueId,
      sender_id: hostId,
      message_type: "system",
      body,
      payload: { author_name: "小议", host_ai: true, kind, ...extra },
    })
    .select()
    .single();
  if (error) return null;
  return data;
}

/** 对话中出现过激或连续对呛时，小议主动劝架（带节流，避免刷屏） */
export async function maybeInterveneOnTension(admin: Admin, issueId: string, hostId: string | null) {
  if (!hostId) return null;
  const { data } = await admin
    .from("room_messages")
    .select("sender_id, body, message_type, created_at")
    .eq("issue_id", issueId)
    .order("created_at", { ascending: false })
    .limit(12);
  const recent = (data ?? []).slice().reverse();
  const tension = detectTension(
    recent.map((row) => ({
      sender_id: row.sender_id as string,
      body: (row.body as string | null) ?? null,
      message_type: row.message_type as string,
      created_at: row.created_at as string,
    }))
  );
  if (!tension.trigger) return null;
  if (await hasRecentHostMessage(admin, issueId, ["tension"], TENSION_THROTTLE_MS)) return null;
  return insertHostMessage(admin, issueId, hostId, buildTensionMessage(tension.reason), "tension", {
    reason: tension.reason,
  });
}

/** POSITIONING 阶段长时间没动静时，进入房间自动催办（72 小时一次） */
export async function maybeNudgePositioning(
  admin: Admin,
  issueId: string,
  hostId: string | null,
  stage: string
) {
  if (stage !== "POSITIONING" || !hostId) return null;
  if (await hasRecentHostMessage(admin, issueId, ["nudge"], NUDGE_INTERVAL_MS)) return null;

  const { data: last } = await admin
    .from("room_messages")
    .select("created_at")
    .eq("issue_id", issueId)
    .neq("message_type", "system")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const lastAt = last?.created_at ? new Date(last.created_at as string).getTime() : 0;
  if (lastAt && Date.now() - lastAt < NUDGE_INTERVAL_MS) return null;

  return insertHostMessage(
    admin,
    issueId,
    hostId,
    "主持人提示：本议题还在收集主张阶段，大家如果有底线条件，可以随时发出来。",
    "nudge"
  );
}

/** 有人发布立场卡或主持人休会时，小议给一句会议总结语（带节流） */
export async function summarizeMeeting(
  admin: Admin,
  issueId: string,
  hostId: string | null,
  cards: Array<{ author_name: string; position: string; boundaries: string[] }>,
  stage: string
) {
  if (!hostId) return null;
  if (await hasRecentHostMessage(admin, issueId, ["summary"], SUMMARY_THROTTLE_MS)) return null;
  return insertHostMessage(admin, issueId, hostId, buildMeetingSummary(cards, stage), "summary");
}
