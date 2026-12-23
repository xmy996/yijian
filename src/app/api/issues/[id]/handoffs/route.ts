import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { issueBelongsToCommunity } from "@/lib/server/community-scope";
import { listHandoffs } from "@/lib/agent-handoff";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json({ error: "NEEDS_COMMUNITY" }, { status: 403 });
  }
  const sameCommunity = await issueBelongsToCommunity(admin, id, access.communityId);
  if (!sameCommunity) {
    return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  }
  try {
    const handoffs = await listHandoffs(admin, id);
    return NextResponse.json({ handoffs });
  } catch (error) {
    return NextResponse.json(
      { error: "HANDOFFS_LOAD_FAILED", message: error instanceof Error ? error.message : "加载协同轨迹失败" },
      { status: 500 }
    );
  }
}
