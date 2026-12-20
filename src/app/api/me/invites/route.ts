import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIncomingInvites, respondIssueInvite } from "@/lib/server/issue-invites";

/** 我的站内邀请：收到议题邀请后由本人确认是否加入，不自动拉人。 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const admin = createAdminClient();
  const invites = await getIncomingInvites(admin, user.id);
  return NextResponse.json({ invites });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { invite_id?: unknown; decision?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const inviteId = typeof body.invite_id === "string" ? body.invite_id : "";
  const decision = body.decision === "decline" ? "decline" : "accept";
  if (!inviteId) return NextResponse.json({ error: "INVITE_REQUIRED" }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: profile }, me] = await Promise.all([
    admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  const displayName = (profile?.display_name as string | undefined) ?? me.data.user?.email?.split("@")[0] ?? "居民";
  const result = await respondIssueInvite(admin, {
    userId: user.id,
    displayName,
    inviteId,
    decision,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error ?? "RESPOND_FAILED", message: result.message ?? "处理邀请失败，请稍后再试。" },
      { status: result.error === "FORBIDDEN" ? 403 : 400 }
    );
  }
  return NextResponse.json({ ok: true, issue_id: result.issue_id, decision });
}
