import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { IssueStage } from "@/lib/stage-machine";
import type { UserRole } from "@/lib/types/db";
import { resolveCommunityForIssue } from "@/lib/server/community-store";

export interface IssueContext {
  userId: string;
  issue: {
    id: string;
    current_stage: IssueStage;
    created_by: string | null;
    consensus_threshold: number;
    template_type: string;
  };
  isMember: boolean;
  isHost: boolean;
  role: UserRole;
  displayName: string;
  /** 议题归属社区（BYOK 路由用）：显式议题归属优先，回落当前用户社区 */
  communityId: string;
}

/** 服务端统一入口：鉴权 + 议题 + 成员/主持人身份 */
export async function loadIssueContext(issueId: string): Promise<IssueContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const admin = createAdminClient();
  // 并发拉取：议题、成员身份、用户角色互不依赖，避免串行往返拖慢每个议题接口
  const [{ data: issue }, { data: membership }, { data: profile }] = await Promise.all([
    admin
      .from("issues")
      .select("id, current_stage, created_by, consensus_threshold, template_type")
      .eq("id", issueId)
      .maybeSingle(),
    admin.from("issue_members").select("user_id").eq("issue_id", issueId).eq("user_id", user.id).maybeSingle(),
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!issue) return null;

  const communityId = await resolveCommunityForIssue(admin, issueId, user.id);

  return {
    userId: user.id,
    issue: issue as IssueContext["issue"],
    isMember: Boolean(membership),
    isHost: issue.created_by === user.id,
    role: (profile?.role as UserRole) ?? "resident",
    displayName: profile?.display_name ?? "居民",
    communityId,
  };
}
