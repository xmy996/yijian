import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { validateEntryRequest } from "@/lib/agent-entry-types";
import { handleAgentEntry } from "@/lib/server/agent-entry";

/** 统一入口：POST /api/agent/entry（设计文档 1.2） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "请求体不是合法 JSON" }, { status: 400 });
  }
  const validation = validateEntryRequest(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.code, message: validation.message }, { status: 400 });
  }
  const entryRequest = validation.value;

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区，通过后再使用统一入口" },
      { status: 403 }
    );
  }
  if (entryRequest.surface === "management" && !isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "主任台入口仅对居委会 / 物业开放" }, { status: 403 });
  }
  if (entryRequest.community_id && entryRequest.community_id !== access.communityId) {
    return NextResponse.json(
      { error: "CROSS_COMMUNITY", message: "不能跨小区调用统一入口，请先切换到自己的小区。" },
      { status: 403 }
    );
  }

  const result = await handleAgentEntry(
    admin,
    {
      id: user.id,
      communityId: access.communityId,
      role: (profile?.role as string | null | undefined) ?? null,
      displayName: (profile?.display_name as string | null | undefined) ?? null,
    },
    { ...entryRequest, community_id: access.communityId }
  );
  return NextResponse.json(result);
}
