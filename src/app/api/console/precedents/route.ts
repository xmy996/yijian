import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunity } from "@/lib/server/community-store";
import { listPrecedents } from "@/lib/server/precedent-store";
import type { PrecedentStatus } from "@/lib/precedent";

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "判例库仅对居委会 / 物业开放" }, { status: 403 });
  }

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const statusParam = url.searchParams.get("status") ?? "all";
  const status: PrecedentStatus | "all" =
    statusParam === "pending" || statusParam === "verified" ? statusParam : "all";
  const all = await listPrecedents(admin, communityId, { query });
  const precedents = status === "all" ? all : all.filter((item) => item.status === status);
  return NextResponse.json({
    community_id: communityId,
    precedents,
    pending_count: all.filter((item) => item.status === "pending").length,
  });
}
