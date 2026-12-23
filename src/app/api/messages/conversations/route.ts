import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getIssueCommunityMap,
  getUserCommunityAccess,
  resolveCommunityName,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { previewForRoomMessage } from "@/lib/group-stream";
import {
  DIRECT_MESSAGE_ACTION,
  directConversationId,
  directConversationName,
  type DirectMessageMeta,
} from "@/lib/direct-message";
import { roleLabel } from "@/lib/roles";

interface IssueRow {
  id: string;
  title: string | null;
  template_type: string | null;
  current_stage: string | null;
  updated_at: string | null;
  created_at: string | null;
}

interface MessageRow {
  issue_id: string;
  message_type: string | null;
  body: string | null;
  created_at: string;
}

const CACHE_TTL_MS = 30_000;
const conversationsCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number }>();

function laterOf(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b;
}

/**
 * 第六十四阶段：统一「消息」工作区的会话列表。
 * 固定顺序：我的议小伴（置顶私聊）→ 社区大群 → 我参与的议题群（按最后消息时间倒序）。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  // 第七十一阶段：未选小区的新用户不展示默认演示社区的群聊与消息预览
  if (!access.communityId) {
    return NextResponse.json({
      community: { id: null, name: "尚未选择小区", group_name: "社区大群", needs_community: true },
      needs_community: true,
      conversations: [
        {
          id: "companion",
          kind: "companion" as const,
          name: "我的议小伴",
          preview: "只对你一个人说话 · 私下递话术和模板",
          last_at: null,
          stage: null,
          template_type: null,
        },
        {
          id: "community",
          kind: "community" as const,
          name: "社区大群",
          preview: "先选择 / 申请加入小区，通过后进大群和邻居聊天",
          last_at: null,
          stage: null,
          template_type: null,
        },
      ],
      generated_at: new Date().toISOString(),
    });
  }
  const communityId = access.communityId;
  const cacheKey = `${user.id}:${communityId}`;
  const cached = conversationsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.payload);
  }

  const [
    cname,
    { data: memberRows },
    { data: groupLogs },
    { data: directLogs },
  ] = await Promise.all([
    resolveCommunityName(admin, communityId),
    admin.from("issue_members").select("issue_id").eq("user_id", user.id).limit(300),
    admin
      .from("audit_logs")
      .select("metadata, created_at")
      .eq("action", "community_group_message")
      .order("created_at", { ascending: false })
      .limit(80),
    admin
      .from("audit_logs")
      .select("actor_id, metadata, created_at")
      .eq("action", DIRECT_MESSAGE_ACTION)
      .order("created_at", { ascending: false })
      .limit(400),
  ]);

  const issueIds = [...new Set((memberRows ?? []).map((row) => row.issue_id as string))];
  let issueRows: IssueRow[] = [];
  const lastByIssue = new Map<string, MessageRow>();
  let communityMap = new Map<string, string>();

  if (issueIds.length > 0) {
    const [{ data: issues }, { data: messages }, map] = await Promise.all([
      admin
        .from("issues")
        .select("id, title, template_type, current_stage, updated_at, created_at")
        .in("id", issueIds)
        .order("updated_at", { ascending: false }),
      admin
        .from("room_messages")
        .select("issue_id, message_type, body, created_at")
        .in("issue_id", issueIds)
        .order("created_at", { ascending: false })
        .limit(800),
      getIssueCommunityMap(admin, issueIds),
    ]);
    issueRows = (issues ?? []) as IssueRow[];
    communityMap = map;
    for (const row of (messages ?? []) as MessageRow[]) {
      if (!lastByIssue.has(row.issue_id)) lastByIssue.set(row.issue_id, row);
    }
  }

  // 多社区隔离：只保留当前社区的议题会话
  const scopedIssues = issueRows.filter(
    (row) => resolveIssueCommunity(row.id, communityMap) === communityId
  );

  const issueConversations = scopedIssues.map((issue) => {
    const last = lastByIssue.get(issue.id);
    const lastAt = laterOf(last?.created_at, issue.updated_at ?? issue.created_at);
    const preview = last
      ? previewForRoomMessage(last.message_type, last.body) || "还没有新消息，进群说第一句吧"
      : "议题刚建好，还没有人发言";
    return {
      id: issue.id,
      kind: "issue" as const,
      name: issue.title ?? "未命名议题",
      preview,
      last_at: lastAt,
      stage: issue.current_stage,
      template_type: issue.template_type,
    };
  });
  issueConversations.sort((a, b) => {
    const ta = a.last_at ? new Date(a.last_at).getTime() : 0;
    const tb = b.last_at ? new Date(b.last_at).getTime() : 0;
    return tb - ta;
  });

  let groupPreview = "社区公告、邻里互助、金点子都在这儿聊";
  let groupLastAt: string | null = null;
  for (const row of groupLogs ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    const body = typeof meta.body === "string" ? meta.body.trim() : "";
    if (!body) continue;
    const author = typeof meta.author_name === "string" ? meta.author_name : "邻居";
    groupPreview = `${author}：${body.slice(0, 48)}`;
    groupLastAt = row.created_at as string;
    break;
  }

  // 私聊会话：复用 audit_logs(direct_message)，只列出与当前用户有关的对象
  const directByPeer = new Map<string, { preview: string; lastAt: string; peerName: string }>();
  for (const row of directLogs ?? []) {
    const meta = (row.metadata ?? {}) as DirectMessageMeta;
    if (meta.community_id !== communityId) continue;
    const fromId = typeof meta.from_id === "string" ? meta.from_id : "";
    const toId = typeof meta.to_id === "string" ? meta.to_id : "";
    const body = typeof meta.body === "string" ? meta.body.trim() : "";
    if (!fromId || !toId || !body) continue;
    const peerId = fromId === user.id ? toId : toId === user.id ? fromId : "";
    if (!peerId || directByPeer.has(peerId)) continue;
    const peerName =
      fromId === user.id
        ? typeof meta.to_name === "string" && meta.to_name
          ? meta.to_name
          : "邻居"
        : typeof meta.from_name === "string" && meta.from_name
          ? meta.from_name
          : "邻居";
    directByPeer.set(peerId, {
      preview: `${fromId === user.id ? "我" : peerName}：${body.slice(0, 46)}`,
      lastAt: row.created_at as string,
      peerName,
    });
  }
  const peerIds = Array.from(directByPeer.keys());
  let peerProfiles: Array<{ id: string; display_name: string | null; role: string | null }> = [];
  if (peerIds.length > 0) {
    const { data } = await admin.from("profiles").select("id, display_name, role").in("id", peerIds);
    peerProfiles = (data ?? []) as typeof peerProfiles;
  }
  const peerProfileMap = new Map(peerProfiles.map((row) => [row.id, row]));
  const directConversations = Array.from(directByPeer.entries())
    .map(([peerId, info]) => {
      const profile = peerProfileMap.get(peerId);
      const peerName = profile?.display_name ?? info.peerName;
      return {
        id: directConversationId(peerId),
        kind: "direct" as const,
        name: directConversationName(peerName),
        preview: info.preview,
        last_at: info.lastAt,
        stage: null,
        template_type: null,
        peer_id: peerId,
        peer_name: peerName,
        peer_role_label: profile ? roleLabel(profile.role ?? "resident") : "居民",
      };
    })
    .sort((a, b) => new Date(b.last_at).getTime() - new Date(a.last_at).getTime());

  const conversations = [
    {
      id: "companion",
      kind: "companion" as const,
      name: "我的议小伴",
      preview: "只对你一个人说话 · 私下递话术和模板",
      last_at: null,
      stage: null,
      template_type: null,
    },
    {
      id: "community",
      kind: "community" as const,
      name: `${cname}大群`,
      preview: groupPreview,
      last_at: groupLastAt,
      stage: null,
      template_type: null,
    },
    ...directConversations,
    ...issueConversations,
  ];

  const payload = {
    community: { id: communityId, name: cname, group_name: `${cname}大群` },
    conversations,
    generated_at: new Date().toISOString(),
  };
  conversationsCache.set(cacheKey, { payload, expiresAt: Date.now() + CACHE_TTL_MS });
  return NextResponse.json(payload);
}
