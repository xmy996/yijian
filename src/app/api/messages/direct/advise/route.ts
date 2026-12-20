import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { getUserOwnership } from "@/lib/server/ownership-store";
import { getUserBuilding } from "@/lib/server/grid-store";
import { communityRoleLabel } from "@/lib/community-membership";
import { buildDirectAdvice, ownershipLabelOf } from "@/lib/direct-advice";

/**
 * 私聊里点「问小议」：由 T2 议小伴读取对方公开身份 + 当前上下文给话术建议。
 * 只返回建议，不写大群/议题/判例，也不自动发送。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { peer_id?: unknown; question?: unknown; context_label?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const peerId = typeof body.peer_id === "string" ? body.peer_id : "";
  if (!/^[0-9a-fA-F-]{36}$/.test(peerId) || peerId === user.id) {
    return NextResponse.json({ error: "INVALID_PEER" }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
  const contextLabel =
    typeof body.context_label === "string" && body.context_label.trim()
      ? body.context_label.trim().slice(0, 40)
      : "社区大群私聊";

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);
  const [myStatus, peerStatus, { data: peerProfile }] = await Promise.all([
    getCommunityMembership(admin, user.id, communityId),
    getCommunityMembership(admin, peerId, communityId),
    admin.from("profiles").select("display_name, role").eq("id", peerId).maybeSingle(),
  ]);
  if (myStatus !== "joined" || peerStatus !== "joined") {
    return NextResponse.json({ error: "NOT_JOINED", message: "加入社区大群后才能发起私聊与使用议小伴" }, { status: 403 });
  }
  if (!peerProfile) return NextResponse.json({ error: "PEER_NOT_FOUND" }, { status: 404 });

  const [building, ownership] = await Promise.all([
    getUserBuilding(admin, peerId),
    getUserOwnership(admin, peerId),
  ]);
  const role = (peerProfile.role as string | null) ?? "resident";
  const roleLabel = communityRoleLabel(role, ownership);
  const ownershipLabel = ownershipLabelOf(ownership);
  const peerName = (peerProfile.display_name as string | null) ?? "邻居";
  const identity = { building, roleLabel, ownershipLabel };
  const advice = buildDirectAdvice({
    peerName,
    building,
    roleLabel,
    ownershipLabel,
    question,
    contextLabel,
  });

  return NextResponse.json({
    peer: { id: peerId, display_name: peerName, building, role_label: roleLabel, ownership_label: ownershipLabel },
    context_label: contextLabel,
    advice: advice.text,
    tone: advice.tone,
    auto_sent: false,
    auto_send: false,
    identity,
  });
}
