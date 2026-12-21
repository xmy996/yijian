import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess, resolveCommunityName } from "@/lib/server/community-store";
import { APPEAL_ACTION } from "@/lib/server/content-safety-server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const admin = createAdminClient();
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("actor_id", user.id)
    .eq("action", APPEAL_ACTION)
    .order("created_at", { ascending: false })
    .limit(20);
  const { data: resolutions } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "content_appeal_resolved")
    .limit(200);
  const resolvedMap = new Map<string, string>();
  for (const row of resolutions ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (typeof meta.appeal_id === "string" && typeof meta.decision === "string") resolvedMap.set(meta.appeal_id, meta.decision);
  }
  return NextResponse.json({
    appeals: (data ?? []).map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        reason: meta.reason ?? "",
        message: meta.message ?? "",
        status: resolvedMap.get(row.id as string) ?? "pending",
        created_at: row.created_at as string,
      };
    }),
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  let body: { reason?: unknown; message?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 120) : "";
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 300) : "";
  if (!reason && !message) return NextResponse.json({ error: "EMPTY_APPEAL" }, { status: 400 });
  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  const communityId = access.communityId;
  const communityName = communityId ? await resolveCommunityName(admin, communityId).catch(() => communityId) : "";
  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: APPEAL_ACTION,
    target_type: "content",
    target_id: null,
    metadata: { community_id: communityId, user_id: user.id, reason, message, status: "pending", community_name: communityName },
  });
  return NextResponse.json({ ok: true, message: "申诉已提交，管理员会人工复核。" });
}
