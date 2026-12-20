import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { fidelitySnapshot } from "@/lib/server/fidelity-store";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);
  const snapshot = await fidelitySnapshot(admin, user.id, communityId);
  return NextResponse.json({ snapshot });
}
