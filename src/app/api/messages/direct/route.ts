import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { roleLabel } from "@/lib/roles";
import { USER_BUILDING_ACTION } from "@/lib/server/grid-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import {
  DIRECT_MESSAGE_ACTION,
  directMessageVisibleTo,
  type DirectMessageMeta,
} from "@/lib/direct-message";

const MAX_BODY = 500;

interface DirectMessage {
  id: string;
  body: string;
  from_id: string;
  from_name: string;
  to_id: string;
  created_at: string;
  mine: boolean;
}

/**
 * 第六十七阶段：群成员私聊。
 * 复用 audit_logs(action=direct_message)，不新增表；
 * 服务端严格按“当前用户与对方二人 + 当前社区”过滤，只双方可见，不写入大群聊天流。
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const peerId = new URL(request.url).searchParams.get("peer") ?? "";
  if (!/^[0-9a-fA-F-]{36}$/.test(peerId)) {
    return NextResponse.json({ error: "INVALID_PEER" }, { status: 400 });
  }
  if (peerId === user.id) {
    return NextResponse.json({ error: "SELF_DM", message: "不能给自己发私信" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [communityId, { data: peerProfile }, { data: buildingLog }, { data: rows }] = await Promise.all([
    getUserCommunity(admin, user.id),
    admin.from("profiles").select("id, display_name, role").eq("id", peerId).maybeSingle(),
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("action", USER_BUILDING_ACTION)
      .eq("actor_id", peerId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("audit_logs")
      .select("id, actor_id, metadata, created_at")
      .eq("action", DIRECT_MESSAGE_ACTION)
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);
  if (!peerProfile) return NextResponse.json({ error: "PEER_NOT_FOUND", message: "成员不存在" }, { status: 404 });

  // 加入社区大群后才允许私聊；双方都必须是已加入成员
  const [myStatus, peerStatus] = await Promise.all([
    getCommunityMembership(admin, user.id, communityId),
    getCommunityMembership(admin, peerId, communityId),
  ]);
  if (myStatus !== "joined" || peerStatus !== "joined") {
    return NextResponse.json(
      { error: "NOT_JOINED", message: "加入社区大群后才能查看或发起私聊" },
      { status: 403 }
    );
  }

  const messages: DirectMessage[] = [];
  for (const row of rows ?? []) {
    const meta = (row.metadata ?? {}) as DirectMessageMeta;
    if (!directMessageVisibleTo(meta, user.id, peerId, communityId)) continue;
    const fromId = String(meta.from_id);
    messages.push({
      id: row.id as string,
      body: String(meta.body),
      from_id: fromId,
      from_name: typeof meta.from_name === "string" ? meta.from_name : "邻居",
      to_id: String(meta.to_id),
      created_at: row.created_at as string,
      mine: fromId === user.id,
    });
  }
  messages.reverse();

  const peerBuilding = ((buildingLog?.metadata ?? {}) as Record<string, unknown>).building;
  return NextResponse.json({
    community_id: communityId,
    user_id: user.id,
    peer: {
      id: peerProfile.id as string,
      display_name: (peerProfile.display_name as string | null) ?? "邻居",
      role: (peerProfile.role as string | null) ?? "resident",
      role_label: roleLabel((peerProfile.role as string | null) ?? "resident"),
      building: typeof peerBuilding === "string" ? peerBuilding : "",
    },
    messages,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { to_user_id?: unknown; body?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const peerId = typeof body.to_user_id === "string" ? body.to_user_id : "";
  const text = typeof body.body === "string" ? body.body.replace(/\s+/g, " ").trim() : "";
  if (!/^[0-9a-fA-F-]{36}$/.test(peerId) || peerId === user.id) {
    return NextResponse.json({ error: "INVALID_PEER" }, { status: 400 });
  }
  if (!text) return NextResponse.json({ error: "EMPTY_MESSAGE" }, { status: 400 });
  if (text.length > MAX_BODY) {
    return NextResponse.json({ error: "MESSAGE_TOO_LONG", message: `私信请控制在 ${MAX_BODY} 字以内` }, { status: 400 });
  }

  const admin = createAdminClient();
  const [communityId, { data: meProfile }, { data: peerProfile }] = await Promise.all([
    getUserCommunity(admin, user.id),
    admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    admin.from("profiles").select("id, display_name").eq("id", peerId).maybeSingle(),
  ]);
  if (!peerProfile) return NextResponse.json({ error: "PEER_NOT_FOUND", message: "成员不存在" }, { status: 404 });

  const [myStatus, peerStatus] = await Promise.all([
    getCommunityMembership(admin, user.id, communityId),
    getCommunityMembership(admin, peerId, communityId),
  ]);
  if (myStatus !== "joined" || peerStatus !== "joined") {
    return NextResponse.json(
      { error: "NOT_JOINED", message: "加入社区大群后才能发起私聊" },
      { status: 403 }
    );
  }

  const fromName = (meProfile?.display_name as string | undefined) ?? "邻居";
  const toName = (peerProfile.display_name as string | undefined) ?? "邻居";
  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: user.id,
      action: DIRECT_MESSAGE_ACTION,
      target_type: "direct_message",
      target_id: peerId,
      metadata: {
        community_id: communityId,
        from_id: user.id,
        from_name: fromName,
        to_id: peerId,
        to_name: toName,
        body: text,
      },
    })
    .select("id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(
    {
      message: {
        id: data.id as string,
        body: text,
        from_id: user.id,
        from_name: fromName,
        to_id: peerId,
        created_at: data.created_at as string,
        mine: true,
      } satisfies DirectMessage,
    },
    { status: 201 }
  );
}
