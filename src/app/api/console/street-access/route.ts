import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunity } from "@/lib/server/community-store";
import { grantStreetAccess, listStreetGrants } from "@/lib/server/street-store";

export async function GET() {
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
    return NextResponse.json({ error: "FORBIDDEN", message: "只读入口仅对居委会 / 物业开放" }, { status: 403 });
  }
  return NextResponse.json({ community_id: communityId, grants: await listStreetGrants(admin, communityId) });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { note?: unknown };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只读入口仅对居委会 / 物业开放" }, { status: 403 });
  }

  const grant = await grantStreetAccess(admin, {
    communityId,
    actorId: user.id,
    note: typeof body.note === "string" ? body.note.trim().slice(0, 120) : null,
  });
  return NextResponse.json({ grant }, { status: 201 });
}
