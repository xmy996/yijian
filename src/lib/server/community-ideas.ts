import type { createAdminClient } from "@/lib/supabase/admin";

export const IDEA_THRESHOLD = 10;
export const IDEA_POSTED = "idea_posted";
export const IDEA_LIKED = "idea_liked";
export const IDEA_UPGRADED = "idea_upgraded";

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export interface CommunityIdea {
  id: string;
  title: string;
  body: string;
  author_id: string;
  author_name: string;
  created_at: string;
  likes: number;
  liked: boolean;
  threshold: number;
  upgraded_issue_id: string | null;
  can_upgrade: boolean;
}

/** 金点子复用 audit_logs 存储，不新增表；点赞与升级都保留完整轨迹。 */
export async function loadIdeas(admin: Admin, communityId: string, userId: string | null): Promise<CommunityIdea[]> {
  const { data: ideaRows } = await admin
    .from("audit_logs")
    .select("id, actor_id, metadata, created_at")
    .eq("action", IDEA_POSTED)
    .order("created_at", { ascending: false })
    .limit(200);

  const ideas = (ideaRows ?? [])
    .map((row) => {
      const metadata = record(row.metadata);
      if (metadata.community_id !== communityId) return null;
      return {
        id: row.id as string,
        title: typeof metadata.title === "string" ? metadata.title : "未命名金点子",
        body: typeof metadata.body === "string" ? metadata.body : "",
        author_id: (row.actor_id as string | null) ?? "",
        author_name: typeof metadata.author_name === "string" ? metadata.author_name : "邻居",
        created_at: row.created_at as string,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  if (ideas.length === 0) return [];

  const ids = ideas.map((idea) => idea.id);
  const [{ data: likeRows }, { data: upgradeRows }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("actor_id, target_id, metadata, created_at")
      .eq("action", IDEA_LIKED)
      .in("target_id", ids)
      .order("created_at", { ascending: true }),
    admin.from("audit_logs").select("target_id, metadata").eq("action", IDEA_UPGRADED).in("target_id", ids),
  ]);

  const likesByIdea = new Map<string, Map<string, boolean>>();
  for (const row of likeRows ?? []) {
    const metadata = record(row.metadata);
    if (metadata.community_id !== communityId) continue;
    const ideaId = row.target_id as string;
    const map = likesByIdea.get(ideaId) ?? new Map<string, boolean>();
    map.set((row.actor_id as string) ?? "", metadata.liked !== false);
    likesByIdea.set(ideaId, map);
  }

  const upgraded = new Map<string, string>();
  for (const row of upgradeRows ?? []) {
    const metadata = record(row.metadata);
    if (typeof metadata.issue_id === "string") upgraded.set(row.target_id as string, metadata.issue_id);
  }

  return ideas.map((idea) => {
    const likeMap = likesByIdea.get(idea.id) ?? new Map<string, boolean>();
    const count = Array.from(likeMap.values()).filter(Boolean).length;
    const liked = userId ? likeMap.get(userId) === true : false;
    const upgradedIssueId = upgraded.get(idea.id) ?? null;
    return {
      ...idea,
      likes: count,
      liked,
      threshold: IDEA_THRESHOLD,
      upgraded_issue_id: upgradedIssueId,
      can_upgrade: !upgradedIssueId && count >= IDEA_THRESHOLD,
    };
  });
}
