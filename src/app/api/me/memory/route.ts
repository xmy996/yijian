import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { deletePersonalMemoryItem, loadPersonalMemory } from "@/lib/server/personal-memory";

/** GET：查看议小伴记住的跨议题个人记忆（只读真实数据，不编造） */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  const memory = await loadPersonalMemory(admin, user.id, access.communityId ?? null);
  return NextResponse.json({
    ...memory,
    needs_community: access.needsCommunity,
    display_name: (await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle()).data
      ?.display_name,
  });
}

/** DELETE：删除某条记忆或整类记忆；只影响议小伴对你的记忆，不篡改真实议事记录 */
export async function DELETE(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { kind?: unknown; item_id?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const kind = typeof body.kind === "string" ? body.kind.trim() : "";
  if (!kind) return NextResponse.json({ error: "INVALID_KIND" }, { status: 400 });
  const itemId = typeof body.item_id === "string" ? body.item_id.trim() : null;

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  const result = await deletePersonalMemoryItem(admin, user.id, {
    communityId: access.communityId ?? null,
    kind,
    itemId,
  });
  const memory = await loadPersonalMemory(admin, user.id, access.communityId ?? null);
  return NextResponse.json({ ok: true, ...result, memory });
}
