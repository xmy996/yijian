import type { createAdminClient } from "@/lib/supabase/admin";
import { resolveCommunityName } from "@/lib/server/community-store";
import { getUserBuilding } from "@/lib/server/grid-store";
import { getUserOwnership } from "@/lib/server/ownership-store";
import { ownershipLabel } from "@/lib/ownership";
import { roleLabel } from "@/lib/roles";
import { formatAgentContext, type AgentContextInput } from "@/lib/agent-context";

type Admin = ReturnType<typeof createAdminClient>;

export interface LoadedAgentContext extends AgentContextInput {
  communityId: string;
  promptBlock: string;
}

/**
 * 智能体调用前的统一上下文装载：社区名、用户身份/楼栋/产权、可选议题与阶段。
 * 服务端读取真实数据，禁止由模型编造；调用 prompt 时必须原样注入 promptBlock。
 */
export async function loadAgentPromptContext(
  admin: Admin,
  input: {
    userId: string;
    communityId: string;
    issueId?: string | null;
    surfaceLabel?: string | null;
    profile?: { display_name?: string | null; role?: string | null } | null;
  }
): Promise<LoadedAgentContext> {
  const [{ data: profileRow }, communityName, building, ownership, issueRow] = await Promise.all([
    input.profile
      ? Promise.resolve({ data: input.profile })
      : admin.from("profiles").select("display_name, role").eq("id", input.userId).maybeSingle(),
    input.communityId ? resolveCommunityName(admin, input.communityId) : Promise.resolve("尚未选择小区"),
    getUserBuilding(admin, input.userId),
    getUserOwnership(admin, input.userId),
    input.issueId
      ? admin
          .from("issues")
          .select("title, current_stage")
          .eq("id", input.issueId)
          .maybeSingle()
          .then((result) => result.data)
      : Promise.resolve(null),
  ]);

  const role = (profileRow?.role as string | undefined) ?? "resident";
  const context: AgentContextInput = {
    communityName,
    userName: (profileRow?.display_name as string | null | undefined) ?? "居民",
    roleLabel: roleLabel(role),
    building: building || "",
    ownershipLabel: ownershipLabel(ownership),
    issueTitle: (issueRow?.title as string | null | undefined) ?? null,
    stage: (issueRow?.current_stage as string | null | undefined) ?? null,
    surfaceLabel: input.surfaceLabel ?? null,
  };
  return {
    ...context,
    communityId: input.communityId,
    promptBlock: formatAgentContext(context),
  };
}
