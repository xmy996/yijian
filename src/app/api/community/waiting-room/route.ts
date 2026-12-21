import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess, resolveCommunityName } from "@/lib/server/community-store";
import { getCommunityJoinState } from "@/lib/server/community-membership";
import { loadCommunityIssues } from "@/lib/server/community-scope";
import {
  MODERATION_DECISION_ACTION,
  loadModerationDecisions,
  logPostcheck,
  precheckOutgoingContent,
} from "@/lib/server/content-safety-server";

const CARD_ACTION = "waiting_room_card";
const CARD_PUBLISHED_ACTION = "waiting_room_card_published";
const REMIND_ACTION = "community_join_reminder";
const MAX_CARD = 300;

interface CardRecord {
  id: string;
  card_type: string;
  content: string;
  created_at: string;
  status: string;
  queue_id: string | null;
}

function resolveCardStatus(card: CardRecord, decisions: Map<string, "approved" | "rejected">): string {
  if (card.queue_id) {
    const decision = decisions.get(card.queue_id);
    if (decision === "approved") return "queued";
    if (decision === "rejected") return "rejected";
    return "pending_review";
  }
  return card.status;
}

async function loadMyCards(admin: ReturnType<typeof createAdminClient>, userId: string, communityId: string) {
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("actor_id", userId)
    .eq("action", CARD_ACTION)
    .order("created_at", { ascending: false })
    .limit(30);
  const cards: CardRecord[] = [];
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    const content = typeof meta.content === "string" ? meta.content : "";
    if (!content) continue;
    cards.push({
      id: typeof meta.card_id === "string" ? meta.card_id : (row.id as string),
      card_type: meta.card_type === "demand" ? "demand" : "suggestion",
      content,
      created_at: String(row.created_at ?? ""),
      status: typeof meta.status === "string" ? meta.status : "queued",
      queue_id: typeof meta.queue_id === "string" ? meta.queue_id : null,
    });
  }
  const decisions = await loadModerationDecisions(
    admin,
    cards.map((card) => card.queue_id).filter((value): value is string => Boolean(value))
  );
  const { data: publishLogs } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("actor_id", userId)
    .eq("action", CARD_PUBLISHED_ACTION)
    .limit(100);
  const published = new Set(
    (publishLogs ?? [])
      .map((row) => ((row.metadata ?? {}) as Record<string, unknown>).card_id)
      .filter((value): value is string => typeof value === "string")
  );
  return cards.map((card) => ({
    ...card,
    status: published.has(card.id) ? "posted" : resolveCardStatus(card, decisions),
  }));
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json({
      needs_community: true,
      community_id: null,
      community_name: null,
      status: "none",
      cards: [],
      awaiting_confirm: [],
    });
  }
  const communityId = access.communityId;
  const [communityName, joinState, issues, posts, cards] = await Promise.all([
    resolveCommunityName(admin, communityId),
    getCommunityJoinState(admin, user.id, communityId),
    loadCommunityIssues(admin, communityId, { limit: 20 }),
    (async (): Promise<Array<{ id: string; kind: string | null; title: string | null; body: string | null; created_at: string }>> => {
      try {
        const res = await admin
          .from("community_posts")
          .select("id, kind, title, body, created_at")
          .eq("community_id", communityId)
          .order("created_at", { ascending: false })
          .limit(20);
        return (res.data ?? []) as Array<{ id: string; kind: string | null; title: string | null; body: string | null; created_at: string }>;
      } catch {
        return [];
      }
    })(),
    loadMyCards(admin, user.id, communityId),
  ]);

  const { data: reminders } = await admin
    .from("audit_logs")
    .select("created_at")
    .eq("actor_id", user.id)
    .eq("action", REMIND_ACTION)
    .order("created_at", { ascending: false })
    .limit(5);
  const lastRemind = (reminders ?? []).map((row) => row.created_at as string).find(Boolean) ?? null;

  return NextResponse.json({
    needs_community: false,
    community_id: communityId,
    community_name: communityName,
    status: joinState.status,
    member_count: joinState.member_count,
    public_announcements: (posts ?? [])
      .filter((post) => post.kind === "announcement" || post.kind === "notice" || post.kind === "news")
      .slice(0, 5)
      .map((post) => ({
        id: post.id as string,
        title: (post.title as string) || "社区公告",
        summary: String(post.body ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
        created_at: post.created_at as string,
      })),
    public_issues: issues.slice(0, 8).map((issue) => ({
      id: issue.id,
      title: issue.title,
      current_stage: issue.current_stage,
      updated_at: issue.updated_at,
    })),
    cards,
    awaiting_confirm: joinState.status === "joined" ? cards.filter((card) => card.status === "queued") : [],
    last_reminded_at: lastRemind,
    approval: { status: joinState.status },
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  let body: {
    action?: unknown;
    card_type?: unknown;
    content?: unknown;
    message?: unknown;
    card_id?: unknown;
    community_id?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) return NextResponse.json({ error: "NEEDS_COMMUNITY" }, { status: 403 });
  const communityId = access.communityId;
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "cancel_application") {
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "community_left",
      target_type: "community",
      target_id: null,
      metadata: { community_id: communityId, source: "waiting_room_cancel", status: "cancelled" },
    });
    return NextResponse.json({ ok: true, status: "none" });
  }

  if (action === "remind_admin") {
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: REMIND_ACTION,
      target_type: "community",
      target_id: null,
      metadata: { community_id: communityId, user_id: user.id },
    });
    return NextResponse.json({ ok: true, message: "已提醒管理员；审批结果会在候客厅更新。" });
  }

  if (action === "ask_xiaoyi") {
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 200) : "";
    if (!message) return NextResponse.json({ error: "EMPTY_MESSAGE" }, { status: 400 });
    const joinState = await getCommunityJoinState(admin, user.id, communityId);
    const statusText =
      joinState.status === "pending" ? "你的加入申请正在等待管理员审批" : joinState.status === "joined" ? "你已通过审批，可以进入社区大群" : "你当前还没有提交加入申请";
    if (/进度|审批|通过了吗|状态/.test(message)) {
      return NextResponse.json({
        reply: {
          text: `小议帮你确认了一下：${statusText}。候客厅可以看公开议题和公告摘要，不会公开你的个人资料；审批通过后就能进入社区大群。`,
          source_label: "模板 · 候客厅陪伴",
          citations: [],
        },
      });
    }
    if (/第一句话|怎么开口|打个招呼|自我介绍|话术/.test(message)) {
      return NextResponse.json({
        reply: {
          text: "可以试试这句：「大家好，我是住在 X 号楼的邻居，刚加入大群，想先了解一下最近的公共事务。」不用一次说很多，先说明身份和来意就好。你可以把这句话留在建议卡里，等通过后再发。",
          source_label: "模板 · 候客厅陪伴",
          citations: [],
        },
      });
    }
    const wantCase = /案例|判例/.test(message);
    const wantPolicy = /政策|依据|法规|条例|规定/.test(message);
    const layer = wantCase ? "case" : "normative";
    const { data: kb } = await admin
      .from("kb_entries")
      .select("id, title, content, source_ref, layer")
      .eq("layer", layer)
      .eq("approved", true)
      .limit(3);
    if (wantCase || wantPolicy) {
      if (!kb || kb.length === 0) {
        return NextResponse.json({
          reply: {
            text: "候客厅暂时没有找到可溯源的公开条目，建议等通过审批后由小议再帮你核实，或直接咨询居委会。",
            source_label: "模板 · 候客厅陪伴",
            citations: [],
            insufficient_evidence: true,
          },
        });
      }
      return NextResponse.json({
        reply: {
          text: `找到 ${kb.length} 条公开可溯源条目：${kb.map((item) => `《${item.title}》`).join("、")}。候客厅只展示公开摘要，点来源可核对。`,
          source_label: "模板 · 候客厅陪伴",
          citations: kb.map((item) => ({
            id: item.id,
            title: item.title,
            source_ref: item.source_ref,
            layer: item.layer,
          })),
        },
      });
    }
    return NextResponse.json({
      reply: {
        text: `小议在候客厅陪你。你可以问我：查政策、看公开案例、教第一句话，或者问审批进度。${statusText}。`,
        source_label: "模板 · 候客厅陪伴",
        citations: [],
      },
    });
  }

  if (action === "submit_card") {
    const joinState = await getCommunityJoinState(admin, user.id, communityId);
    if (joinState.status === "none") {
      return NextResponse.json({ error: "NEEDS_APPLICATION", message: "请先提交加入申请，再提交建议卡/诉求卡。" }, { status: 403 });
    }
    const content = typeof body.content === "string" ? body.content.replace(/\s+/g, " ").trim() : "";
    const cardType = body.card_type === "demand" ? "demand" : "suggestion";
    if (!content) return NextResponse.json({ error: "EMPTY_CONTENT" }, { status: 400 });
    if (content.length > MAX_CARD) return NextResponse.json({ error: "CONTENT_TOO_LONG", message: `请控制在 ${MAX_CARD} 字以内` }, { status: 400 });
    const { data: profile } = await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
    const precheck = await precheckOutgoingContent(admin, {
      userId: user.id,
      communityId,
      surface: "waiting_room",
      kind: cardType === "demand" ? "demand_card" : "suggestion_card",
      text: content,
      authorName: (profile?.display_name as string | undefined) ?? "候客厅邻居",
    });
    if (precheck.decision === "reject") {
      return NextResponse.json(
        { error: "CONTENT_REJECTED", category: precheck.safety.category, message: precheck.message },
        { status: 422 }
      );
    }
    const cardId = crypto.randomUUID();
    const status = precheck.decision === "queue" ? "pending_review" : "queued";
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: CARD_ACTION,
      target_type: "waiting_room",
      target_id: null,
      metadata: {
        card_id: cardId,
        community_id: communityId,
        card_type: cardType,
        content,
        status,
        queue_id: precheck.queueId ?? null,
      },
    });
    await logPostcheck(admin, { userId: user.id, communityId, surface: "waiting_room", kind: "card", text: content });
    return NextResponse.json({
      ok: true,
      card: {
        id: cardId,
        card_type: cardType,
        content,
        status,
        created_at: new Date().toISOString(),
      },
      moderation: {
        pending: precheck.decision === "queue",
        message:
          precheck.decision === "queue"
            ? "建议卡已提交，因内容需要人工审核，暂存在待审队列。"
            : "建议卡已进入待转交队列；审批通过后由你确认是否发到大群。",
      },
    });
  }

  if (action === "confirm_publish_card") {
    const cardId = typeof body.card_id === "string" ? body.card_id : "";
    if (!cardId) return NextResponse.json({ error: "CARD_REQUIRED" }, { status: 400 });
    const joinState = await getCommunityJoinState(admin, user.id, communityId);
    if (joinState.status !== "joined") {
      return NextResponse.json({ error: "WAITING_APPROVAL", message: "审批通过后才能确认发送到大群。" }, { status: 403 });
    }
    const cards = await loadMyCards(admin, user.id, communityId);
    const card = cards.find((item) => item.id === cardId);
    if (!card) return NextResponse.json({ error: "CARD_NOT_FOUND" }, { status: 404 });
    if (card.status !== "queued") {
      return NextResponse.json({ error: "CARD_NOT_READY", message: "这张卡片当前不能发送到大群。" }, { status: 400 });
    }
    const { data: profile } = await admin.from("profiles").select("display_name, role").eq("id", user.id).maybeSingle();
    const authorName = (profile?.display_name as string | undefined) ?? "邻居";
    const authorRole = (profile?.role as string | undefined) ?? "resident";
    const label = card.card_type === "demand" ? "诉求卡" : "建议卡";
    const bodyText = `${label}：${card.content}`;
    const precheck = await precheckOutgoingContent(admin, {
      userId: user.id,
      communityId,
      surface: "community_group",
      kind: "message",
      text: bodyText,
      authorName,
    });
    if (precheck.decision !== "allow") {
      return NextResponse.json({ error: "CONTENT_REJECTED", message: precheck.message }, { status: 422 });
    }
    await admin.from("audit_logs").insert([
      {
        actor_id: user.id,
        action: "community_group_message",
        target_type: "community_group",
        target_id: null,
        metadata: {
          community_id: communityId,
          body: bodyText,
          author_id: user.id,
          author_name: authorName,
          author_role: authorRole,
          kind: "waiting_room_card",
        },
      },
      {
        actor_id: user.id,
        action: CARD_PUBLISHED_ACTION,
        target_type: "waiting_room",
        target_id: null,
        metadata: { card_id: cardId, community_id: communityId },
      },
    ]);
    return NextResponse.json({ ok: true, posted: true });
  }

  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}
