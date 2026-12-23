"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { XiaoyiMascot, XiaoyiFace, type MascotState } from "@/components/room/xiaoyi-mascot";
import { dedupeMilestonesByKind } from "@/lib/group-stream";
import type { ActionCard, AgentId } from "@/lib/agent-router";
import { sourceLabel, type AgentReplyProvider, type AgentReplySource } from "@/lib/agent-source";
import { isAssistantDirected } from "@/lib/intent-router";
import { WaitingRoomPanel } from "@/components/messages/waiting-room-panel";
import { WhitelistQuickJoinForm } from "@/components/messages/whitelist-quick-join";
import { communityColdStartActions } from "@/lib/cold-start";

interface GroupMessage {
  id: string;
  body: string;
  author_id: string | null;
  author_name: string;
  author_role: string | null;
  created_at: string;
  kind?: string | null;
  issue_id?: string | null;
  issue_title?: string | null;
}

async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...(init ?? {}), signal: controller.signal });
  } catch (reason) {
    if (reason instanceof DOMException && reason.name === "AbortError") {
      throw new Error("小议这次想太久了，已自动停下。请点“重试”，不会卡在“处理中”。");
    }
    throw reason;
  } finally {
    window.clearTimeout(timer);
  }
}

interface CommunityPost {
  id: string;
  kind: "announcement" | "mutual_aid";
  title: string | null;
  body: string;
  image_url: string | null;
  author_id: string | null;
  author_name: string;
  author_role: string | null;
  created_at: string;
}

interface IdeaItem {
  id: string;
  title: string;
  body: string;
  author_id: string;
  author_name: string;
  created_at: string;
  likes: number;
}

interface HeroItem {
  id: string;
  display_name: string;
  score: number;
  messages: number;
  proposals: number;
  tags: string[];
}

interface StoryPayload {
  community?: { id: string; name: string };
  board?: {
    week_start: string;
    week_end: string;
    generated_at: string;
    active_issues: Array<{ id: string; title: string }>;
    agreements: Array<{ issue_id: string; issue_title: string }>;
    tasks: Array<{ id: string; description: string; status: string }>;
  };
  stats?: {
    total: number;
    resolved: number;
    active: number;
    participants: number;
    consensus_rate: number | null;
  };
  heroes?: HeroItem[];
}

interface MilestoneItem {
  kind: string;
  threshold: number;
  label: string;
  unit: string;
  flag: string;
  note: string;
  count: number;
  reached: boolean;
  remaining: number;
}

interface MilestonesPayload {
  reached?: MilestoneItem[];
  next?: MilestoneItem | null;
  stats?: Record<string, unknown>;
}

interface AgentThreadItem {
  id: string;
  role: "user" | "agent";
  text: string;
  cards?: ActionCard[];
  suggestions?: string[];
  confirmedNote?: string;
  source?: AgentReplySource;
  provider?: AgentReplyProvider | string;
  notice?: string | null;
  retryable?: boolean;
  routing?: {
    intent_label?: string;
    community_name?: string | null;
    context?: string;
  };
}

interface GroupMember {
  id: string;
  display_name: string;
  role: string;
  role_label: string;
  building: string;
  is_self: boolean;
  pending?: boolean;
}

interface PendingJoinRequest {
  user_id: string;
  display_name: string;
  building: string;
  created_at: string;
}

export interface DirectPeerInfo {
  id: string;
  display_name: string;
  role_label?: string;
  building?: string;
}

// 第六十九阶段：大群只保留“发起议题”；抽分歧/拉立场/推共识只属于议题群
const QUICK_COMMANDS = [{ label: "发起议题", text: "@小议 帮我把这件事发成议题：" }];

function shortTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  return `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
}

function firstChar(name: string): string {
  return (name || "邻").trim().slice(0, 1);
}

/**
 * 第六十四阶段：社区大群（微信群聊式消息流）。
 * - 居民正常说话：气泡、头像、时间
 * - 公告/互助/金点子/周报/达人/大事记：变成群内特殊消息卡，或收进群信息侧边抽屉
 * - 大事记同类模板只保留最新一条，其余折叠
 * - 第六十九阶段：大群定位日常交流/公告/互助/金点子；@小议 只发起议题并停在确认卡
 * - 确认创建议题后回调 onIssueCreated，自动出现在左侧会话列表（不跳旧议题广场）
 */
export function CommunityGroupChat({
  onIssueCreated,
  onOpenCompanion,
  onOpenDirect,
}: {
  onIssueCreated: (issue: { id: string; title: string }) => void;
  onOpenCompanion?: (label?: string) => void;
  onOpenDirect?: (peer: DirectPeerInfo) => void;
}) {
  const [groupName, setGroupName] = useState("社区大群");
  const [userId, setUserId] = useState<string | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [ideas, setIdeas] = useState<IdeaItem[]>([]);
  const [story, setStory] = useState<StoryPayload | null>(null);
  const [milestones, setMilestones] = useState<MilestonesPayload | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [membersTotal, setMembersTotal] = useState(0);
  const [canBroadcast, setCanBroadcast] = useState(false);
  const [membership, setMembership] = useState<"joined" | "pending" | "none" | "loading" | "error">("loading");
  const [needsCommunity, setNeedsCommunity] = useState(false);
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const [pendingRequests, setPendingRequests] = useState<PendingJoinRequest[]>([]);
  const [applying, setApplying] = useState(false);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [silentReminder, setSilentReminder] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedMember, setSelectedMember] = useState<GroupMember | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [agentThread, setAgentThread] = useState<AgentThreadItem[]>([]);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const [joiningIssueId, setJoiningIssueId] = useState<string | null>(null);
  const [gateResults, setGateResults] = useState<Array<{ id: string; name: string; region_label: string }>>([]);
  const [gateQuery, setGateQuery] = useState("");
  const [gateNewName, setGateNewName] = useState("");
  const [gateMode, setGateMode] = useState<"search" | "create">("search");
  const [currentCommunityId, setCurrentCommunityId] = useState("");
  const [gateBusy, setGateBusy] = useState(false);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mascotState, setMascotState] = useState<MascotState>("idle");
  const endRef = useRef<HTMLDivElement | null>(null);

  // 桌面端默认展开右侧「群信息」，首屏就能看到成员列表；移动端保持收起避免遮挡聊天
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 1024) setDrawerOpen(true);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      const safeJson = async (url: string) => {
        try {
          const response = await fetch(url, { cache: "no-store" });
          return response.ok ? await response.json() : null;
        } catch {
          return null;
        }
      };
      const [community, postsPayload, ideasPayload, storyPayload, milestonesPayload] = await Promise.all([
        safeJson("/api/messages/community"),
        safeJson("/api/community/posts"),
        safeJson("/api/community/ideas"),
        safeJson("/api/community/story"),
        safeJson("/api/community/milestones"),
      ]);
      if (!active) return;
      if (community?.group?.name) setGroupName(community.group.name);
      if (community?.group?.community_id) setCurrentCommunityId(community.group.community_id as string);
      if (community?.user?.id) setUserId(community.user.id);
      setMessages((community?.messages ?? []) as GroupMessage[]);
      const rawStatus = community?.membership?.status;
      const status: "joined" | "pending" | "none" | "error" =
        rawStatus === "joined" || rawStatus === "pending" || rawStatus === "none"
          ? rawStatus
          : community
            ? "none"
            : "error";
      setMembership(status);
      setNeedsCommunity(Boolean(community?.membership?.needs_community || community?.group?.needs_community));
      setMembersTotal(community ? Number(community.membership?.member_count) || 0 : 0);
      setPosts((postsPayload?.posts ?? []) as CommunityPost[]);
      setIdeas((ideasPayload?.ideas ?? []) as IdeaItem[]);
      if (storyPayload) setStory(storyPayload as StoryPayload);
      if (milestonesPayload) setMilestones(milestonesPayload as MilestonesPayload);

      if (status === "joined") {
        const [membersPayload, silentPayload] = await Promise.all([
          safeJson("/api/messages/community/members"),
          safeJson("/api/console/silent-members"),
        ]);
        if (!active) return;
        if (membersPayload) {
          setMembers((membersPayload.members ?? []) as GroupMember[]);
          setMembersTotal(Number(membersPayload.total) || (membersPayload.members ?? []).length);
          setCanBroadcast(Boolean(membersPayload.can_broadcast));
          setPendingRequests((membersPayload.pending_requests ?? []) as PendingJoinRequest[]);
        }
        if (silentPayload) {
          setSilentReminder(
            `本楼有 ${Number(silentPayload.viewer_building_count) || 0} 位未发声成员（${silentPayload.viewer_building || "未绑定楼栋"}）· 本小区共 ${Number(silentPayload.total) || 0} 位，不公开点名`
          );
        }
      } else {
        setMembers([]);
        setCanBroadcast(false);
        setPendingRequests([]);
        setSilentReminder(null);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, agentThread]);

  // 未加入时也能搜索已存在小区或申请创建新小区（不再默认绑定阳光花园）
  useEffect(() => {
    if (membership !== "none") return;
    let active = true;
    const timer = window.setTimeout(() => {
      fetch(`/api/communities/search?q=${encodeURIComponent(gateQuery.trim())}`, { cache: "no-store" })
        .then(async (response) => (response.ok ? await response.json() : null))
        .then((payload) => {
          if (active && Array.isArray(payload?.communities)) {
            setGateResults(
              (payload.communities as Array<{ id: string; name: string; region_label: string }>).slice(0, 8)
            );
          }
        })
        .catch(() => null);
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [membership, gateQuery]);

  async function applySelectedCommunity(communityId?: string) {
    if (gateBusy) return;
    setGateBusy(true);
    setGateNotice(null);
    try {
      const response = await fetchWithTimeout("/api/community/membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "apply", community_id: communityId ?? currentCommunityId }),
      });
      const payload = (await response.json()) as { status?: string; community_name?: string; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "提交加入申请失败");
      setGateNotice(
        payload.status === "joined"
          ? `你已经是「${payload.community_name ?? "该小区"}」成员，正在进入大群。`
          : `已提交，等「${payload.community_name ?? "该小区"}」管理员审批，通过后就能发言和私聊。`
      );
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setGateNotice(reason instanceof Error ? reason.message : "提交加入申请失败，请稍后再试");
    } finally {
      setGateBusy(false);
    }
  }

  async function createSelectedCommunity() {
    if (gateBusy) return;
    const name = gateNewName.trim();
    if (name.length < 2) {
      setGateNotice("小区名字至少 2 个字，再补充一下？");
      return;
    }
    setGateBusy(true);
    setGateNotice(null);
    try {
      const response = await fetchWithTimeout("/api/community/membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", name }),
      });
      const payload = (await response.json()) as { ok?: boolean; community_name?: string; message?: string; error?: string; community_id?: string };
      if (response.status === 409 && payload.community_id) {
        await applySelectedCommunity(payload.community_id);
        return;
      }
      if (!response.ok || !payload.ok) throw new Error(payload.message ?? payload.error ?? "申请创建新小区失败");
      setGateNotice(`「${payload.community_name ?? name}」已创建，你是首任管理员，正带你进入新小区大群。`);
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setGateNotice(reason instanceof Error ? reason.message : "申请创建新小区失败，请稍后再试");
    } finally {
      setGateBusy(false);
    }
  }

  async function applyJoin() {
    if (applying) return;
    setApplying(true);
    setNotice(null);
    try {
      const response = await fetch("/api/community/membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "apply", community_id: currentCommunityId || undefined }),
      });
      const payload = (await response.json()) as { status?: string; error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "申请失败");
      setMembership(payload.status === "joined" ? "joined" : "pending");
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "申请失败，请稍后再试");
    } finally {
      setApplying(false);
    }
  }

  async function reviewJoin(userIdToReview: string, decision: "approve" | "reject") {
    if (reviewBusyId) return;
    setReviewBusyId(userIdToReview);
    setNotice(null);
    try {
      const response = await fetch("/api/community/membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review", user_id: userIdToReview, decision }),
      });
      const payload = (await response.json()) as { ok?: boolean; error?: string; message?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.message ?? payload.error ?? "审批失败");
      setNotice(decision === "approve" ? "已通过加入申请，对方现在可以发言和私聊。" : "已拒绝该加入申请。");
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "审批失败");
    } finally {
      setReviewBusyId(null);
    }
  }

  const milestoneGroups = useMemo(
    () => dedupeMilestonesByKind((milestones?.reached ?? []) as MilestoneItem[]),
    [milestones]
  );

  type TimelineItem =
    | { type: "message"; at: string; key: string; message: GroupMessage }
    | { type: "post"; at: string; key: string; post: CommunityPost }
    | { type: "idea"; at: string; key: string; idea: IdeaItem };

  const timeline = useMemo(() => {
    const items: TimelineItem[] = [];
    for (const message of messages) {
      items.push({ type: "message", at: message.created_at, key: `m-${message.id}`, message });
    }
    for (const post of posts) {
      items.push({ type: "post", at: post.created_at, key: `p-${post.id}`, post });
    }
    for (const idea of ideas.slice(0, 4)) {
      items.push({ type: "idea", at: idea.created_at, key: `i-${idea.id}`, idea });
    }
    items.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return items;
  }, [messages, posts, ideas]);

  async function askAgent(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    if (membership !== "joined") {
      setNotice("加入社区大群后才能请小议帮忙；小议不会替你自动发言。");
      return;
    }
    setSending(true);
    setNotice(null);
    setRetryMessage(null);
    setInput("");
    setMascotState("thinking");
    setAgentThread((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: message }]);
    try {
      const response = await fetchWithTimeout("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          side: "resident",
          scene: "wechat_group",
          context: { kind: "community", id: "community", label: groupName },
        }),
      });
      const payload = (await response.json()) as {
        reply?: {
          agent: AgentId;
          text: string;
          cards?: ActionCard[];
          suggestions?: string[];
          source?: AgentReplySource;
          provider?: string;
          notice?: string | null;
          retryable?: boolean;
        };
        routing?: AgentThreadItem["routing"];
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.reply) {
        throw new Error(payload.message ?? payload.error ?? "小议暂时没接住，请稍后再试");
      }
      setAgentThread((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "agent",
          text: payload.reply!.text,
          cards: payload.reply!.cards ?? [],
          suggestions: payload.reply!.suggestions ?? [],
          source: payload.reply!.source,
          provider: payload.reply!.provider,
          notice: payload.reply!.notice ?? null,
          retryable: payload.reply!.retryable,
          routing: payload.routing,
        },
      ]);
      setMascotState("speaking");
      window.setTimeout(() => setMascotState("idle"), 2600);
    } catch (reason) {
      setMascotState("idle");
      const text = reason instanceof Error ? reason.message : "小议暂时没接住，请稍后再试";
      setNotice(`${text}（已停止等待，没有卡住）`);
      setRetryMessage(message);
      setInput(message);
    } finally {
      setSending(false);
    }
  }

  async function joinIssueFromCard(issueId: string, issueTitle: string) {
    if (joiningIssueId) return;
    if (membership !== "joined") {
      setNotice("加入社区大群并通过审批后，才能加入议题群。");
      return;
    }
    setJoiningIssueId(issueId);
    setNotice(null);
    try {
      const response = await fetchWithTimeout(
        `/api/issues/${issueId}/join`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stakeholder_type: "resident" }),
        },
        12000
      );
      const payload = (await response.json()) as {
        joined?: boolean;
        pending?: boolean;
        already_member?: boolean;
        is_member?: boolean;
        message?: string;
        error?: string;
      };
      if (response.status === 202 && payload.pending) {
        setNotice(`已提交加入「${issueTitle}」的申请，等待主持人审批。`);
        return;
      }
      if (!response.ok || !(payload.joined || payload.already_member || payload.is_member)) {
        throw new Error(payload.message ?? payload.error ?? "加入议题群失败");
      }
      onIssueCreated({ id: issueId, title: issueTitle });
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "加入议题群失败，请稍后再试");
    } finally {
      setJoiningIssueId(null);
    }
  }

  async function sendNormal(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    if (membership !== "joined") {
      setNotice(membership === "pending" ? "加入申请还在审批中，暂时不能在大群发言。" : "请先申请加入社区大群再发言。");
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const response = await fetch("/api/messages/community", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: message }),
      });
      const payload = (await response.json()) as {
        message?: GroupMessage | string;
        pending?: boolean;
        error?: string;
      };
      if (response.status === 202 && payload.pending) {
        setInput("");
        setNotice(typeof payload.message === "string" ? payload.message : "内容已进入待审队列，审核通过后发布。");
        return;
      }
      if (!response.ok || !payload.message || typeof payload.message === "string") {
        throw new Error(
          typeof payload.message === "string" ? payload.message : (payload.error ?? "发送失败，请稍后再试")
        );
      }
      setMessages((prev) => [...prev, payload.message as GroupMessage]);
      setInput("");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "发送失败，请稍后再试");
    } finally {
      setSending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    // 第七十二阶段：入口无界——直接说人话（@小议 / 帮我查 / 发起议题 / 催办 / 我的履约等）由总管家先路由
    if (text.startsWith("/议见") || isAssistantDirected(text)) {
      void askAgent(text);
    } else {
      void sendNormal(text);
    }
  }

  async function confirmCard(card: ActionCard) {
    if (cardBusy) return;
    if (card.primary?.action === "create_issue_from_wechat") {
      setCardBusy(card.id);
      setNotice(null);
      try {
        const response = await fetchWithTimeout(
          "/api/agent/action",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "create_issue_from_wechat",
              payload: {
                ...(card.primary.payload ?? {}),
                card_id: card.id,
                agent: card.agent,
                kind: card.kind,
              },
            }),
          },
          12000
        );
        const payload = (await response.json()) as {
          ok?: boolean;
          issue?: { id: string; title: string };
          error?: string;
          message?: string;
        };
        if (!response.ok || !payload.ok || !payload.issue) {
          throw new Error(payload.message ?? payload.error ?? "创建议题失败");
        }
        const issue = payload.issue;
        setAgentThread((prev) => [
          ...prev.map((item) => ({
            ...item,
            cards: item.cards?.filter((child) => child.id !== card.id),
          })),
          {
            id: `created-${Date.now()}`,
            role: "agent",
            text: `议题已创建：「${issue.title}」。已进入左侧会话列表，我也在大群发了“议题已发起”卡片，感兴趣邻居可点“加入议题群”；你可在议题群顶部“邀请邻居”按楼栋/角色发出站内邀请。`,
          },
        ]);
        setNotice(`已创建议题会话「${issue.title}」`);
        onIssueCreated(issue);
      } catch (reason) {
        setNotice(`${reason instanceof Error ? reason.message : "创建议题失败"}。可以直接再点一次按钮重试，不会卡住。`);
      } finally {
        setCardBusy(null);
      }
      return;
    }
    if (card.primary?.href) {
      window.location.href = card.primary.href;
      return;
    }
    setCardBusy(card.id);
    try {
      await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: card.primary?.action ?? "acknowledge",
          payload: {
            ...(card.primary?.payload ?? {}),
            card_id: card.id,
            agent: card.agent,
            kind: card.kind,
          },
        }),
      });
      setNotice("已确认。");
      setAgentThread((prev) =>
        prev.map((item) => ({
          ...item,
          cards: item.cards?.filter((child) => child.id !== card.id),
        }))
      );
    } catch {
      setNotice("确认失败，请稍后再试");
    } finally {
      setCardBusy(null);
    }
  }

  const stats = story?.stats;

  return (
    <div className="relative flex h-full min-h-0 w-full text-stone-800" data-testid="community-group-chat">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-orange-100 bg-white/85 px-3 py-2 backdrop-blur md:px-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-stone-900 md:text-base" data-testid="community-group-title">
              {groupName}
            </h2>
            <p className="truncate text-[10px] text-stone-400 md:text-[11px]">
              {membership === "loading"
                ? "正在确认成员身份…"
                : membership === "error"
                  ? "成员身份确认失败，请稍后刷新重试"
                  : membership === "joined"
                    ? `微信群聊式消息流 · ${membersTotal} 位成员 · 日常交流/公告/互助 · @小议 可发起议题`
                    : membership === "pending"
                      ? "加入申请待主持人审批 · 目前只能查看公开公告"
                      : "未加入 · 目前只能查看公开公告，不能发言或私聊"}
            </p>
          </div>
          <span
            data-testid="community-membership-status"
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
              membership === "joined"
                ? "bg-teal-50 text-teal-700 ring-1 ring-teal-100"
                : membership === "pending"
                  ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                  : "bg-stone-100 text-stone-600 ring-1 ring-stone-200"
            }`}
          >
            {membership === "joined"
              ? "已加入"
              : membership === "pending"
                ? "待审批"
                : membership === "loading"
                  ? "确认中"
                  : membership === "error"
                    ? "加载失败"
                    : "未加入"}
          </span>
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            aria-expanded={drawerOpen}
            data-testid="community-drawer-toggle"
            className="shrink-0 rounded-full border border-orange-200 bg-white px-3 py-1.5 text-[11px] text-orange-800 transition hover:bg-orange-50"
          >
            {drawerOpen ? "收起群信息" : "群信息"}
          </button>
        </div>

        <div
          className={`min-h-0 flex-1 overflow-y-auto px-3 py-3 md:px-6 ${membership === "joined" ? "" : "hidden"}`}
          data-testid="community-stream"
        >
          {membership === "joined" && (
            <WaitingRoomPanel joined onChanged={() => setRefreshKey((key) => key + 1)} />
          )}
          {timeline.length === 0 && agentThread.length === 0 && membership === "joined" && (
            <div
              data-testid="cold-start-community"
              className="mx-auto mb-3 flex max-w-md items-start gap-2 rounded-2xl border border-teal-100 bg-teal-50/50 px-3 py-2.5"
            >
              <XiaoyiFace size={28} state="speaking" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] leading-5 text-stone-700">
                  群里还很安静。别怕第一句说不好，我给你几个开头，发不发由你决定。
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {communityColdStartActions(false, false).map((action) => (
                    <button
                      key={action.key}
                      type="button"
                      title={action.hint}
                      data-testid={`cold-start-action-${action.key}`}
                      onClick={() => {
                        if (action.key === "first_line") {
                          setInput("各位邻居好，我想先问一件事：咱们楼里最想先解决的是哪一点？");
                        } else if (action.key === "first_announcement") {
                          setInput("@小议 帮我发第一条群公告：本群用来把小区分歧谈拢，不是吵架群");
                        } else {
                          setInput("@小议 帮我把这件事发成议题：");
                        }
                      }}
                      className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[10px] text-teal-800 hover:bg-teal-50"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[9px] text-stone-400" data-testid="cold-start-source">
                  {sourceLabel("template", "template")} · 按下可改，不会自动发送
                </p>
              </div>
            </div>
          )}

          {timeline.map((item) => {
            if (item.type === "message") {
              const message = item.message;
              if (message.kind === "issue_launch" && message.issue_id) {
                const issueId = message.issue_id;
                const issueTitle = message.issue_title ?? "新议题";
                return (
                  <div key={item.key} data-testid="community-issue-launch-card" data-issue-id={issueId} className="mb-2.5 flex justify-center">
                    <div className="w-full max-w-lg rounded-2xl border border-teal-200 bg-white px-3 py-2.5 shadow-sm">
                      <div className="flex items-start gap-2">
                        <XiaoyiFace size={28} state="speaking" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-medium text-teal-700">议题已发起 · 大群卡片</p>
                          <p className="mt-0.5 truncate text-sm font-semibold text-stone-900">{issueTitle}</p>
                          <p className="mt-0.5 text-[11px] leading-4 text-stone-500">{message.body}</p>
                          <button
                            type="button"
                            data-testid="community-issue-join-card"
                            disabled={joiningIssueId === issueId || membership !== "joined"}
                            onClick={() => void joinIssueFromCard(issueId, issueTitle)}
                            className="mt-2 rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-teal-800 disabled:bg-stone-300"
                          >
                            {joiningIssueId === issueId ? "正在加入…" : membership === "joined" ? "加入议题群" : "加入大群后可加入议题群"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }
              const mine = Boolean(userId && message.author_id === userId);
              return (
                <div
                  key={item.key}
                  data-testid="community-message"
                  className={`mb-2.5 flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}
                >
                  {!mine && (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-medium text-orange-800">
                      {firstChar(message.author_name)}
                    </span>
                  )}
                  <div className={`min-w-0 max-w-[78%] ${mine ? "order-1" : ""}`}>
                    {!mine && (
                      <p className="mb-0.5 text-[10px] text-stone-400">
                        {message.author_name} · {shortTime(message.created_at)}
                      </p>
                    )}
                    <div
                      className={
                        mine
                          ? "rounded-2xl rounded-br-sm bg-[#95ec69] px-3 py-2 text-sm leading-6 text-stone-800 shadow-sm"
                          : "rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm leading-6 text-stone-700 shadow-sm ring-1 ring-stone-100"
                      }
                    >
                      <p className="whitespace-pre-line break-words">{message.body}</p>
                    </div>
                    {mine && <p className="mt-0.5 text-right text-[10px] text-stone-400">{shortTime(message.created_at)}</p>}
                  </div>
                  {mine && (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-xs font-medium text-teal-800">
                      我
                    </span>
                  )}
                </div>
              );
            }
            if (item.type === "post") {
              const post = item.post;
              return (
                <details
                  key={item.key}
                  data-testid="community-special-post"
                  className={`group mx-auto mb-2 max-w-2xl rounded-xl border bg-white/85 px-3 py-2 ${
                    post.kind === "announcement" ? "border-orange-200" : "border-teal-200"
                  }`}
                >
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-xs">
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        post.kind === "announcement" ? "bg-orange-100 text-orange-800" : "bg-teal-100 text-teal-800"
                      }`}
                    >
                      {post.kind === "announcement" ? "群公告" : "邻居互助"}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-stone-700">{post.title ?? post.body}</span>
                    <span className="shrink-0 text-[10px] text-stone-400">
                      {post.author_name} · {shortTime(post.created_at)}
                    </span>
                    <span className="shrink-0 text-[10px] text-orange-600 group-open:hidden">展开</span>
                  </summary>
                  <div className="mt-2 border-t border-stone-100 pt-2">
                    {post.title && <h3 className="text-sm font-semibold text-stone-900">{post.title}</h3>}
                    <p className="mt-1 whitespace-pre-line break-words text-xs leading-5 text-stone-600">{post.body}</p>
                    {post.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={post.image_url} alt="动态图片" className="mt-2 max-h-60 rounded-xl object-cover" />
                    )}
                  </div>
                </details>
              );
            }
            const idea = item.idea;
            return (
              <details
                key={item.key}
                data-testid="community-special-idea"
                className="group mx-auto mb-2 max-w-2xl rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2"
              >
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs">
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900">
                    金点子
                  </span>
                  <span className="min-w-0 flex-1 truncate text-stone-700">{idea.title}</span>
                  <span className="shrink-0 text-[10px] text-stone-400">
                    {idea.author_name} · {idea.likes} 赞
                  </span>
                  <span className="shrink-0 text-[10px] text-amber-700 group-open:hidden">展开</span>
                </summary>
                <div className="mt-2 border-t border-amber-100 pt-2">
                  <p className="whitespace-pre-line break-words text-xs leading-5 text-stone-600">{idea.body}</p>
                  <p className="mt-1 text-[10px] text-stone-400">{shortTime(idea.created_at)}</p>
                </div>
              </details>
            );
          })}

          {ideas.length > 4 && (
            <p className="mb-3 text-center text-[10px] text-stone-400">
              还有 {ideas.length - 4} 条金点子，收进「群信息」抽屉里查看。
            </p>
          )}

          {agentThread.map((item) => (
            <div key={item.id} className={`mb-2.5 flex ${item.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className="min-w-0 max-w-[86%]">
                {item.role === "user" ? (
                  <div className="rounded-2xl rounded-br-sm bg-teal-600 px-3 py-2 text-sm leading-6 text-white shadow-sm">
                    <p className="whitespace-pre-line break-words">{item.text}</p>
                  </div>
                ) : (
                  <div
                    data-testid="community-agent-reply"
                    className="rounded-2xl rounded-bl-sm border border-teal-100 bg-white px-3 py-2.5 text-sm leading-6 text-stone-700 shadow-sm"
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] text-teal-700">
                      <XiaoyiFace size={22} state={item.cards && item.cards.length > 0 ? "speaking" : "idle"} />
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 font-medium">小议 · 群内主持</span>
                      <span className="text-stone-400">写入前必须经你确认</span>
                    </div>
                    <p className="whitespace-pre-line break-words text-xs leading-5">{item.text}</p>
                    {item.source && (
                      <p
                        data-testid="community-agent-source"
                        className={`mt-1 break-words text-[9px] leading-4 ${item.source === "rule_fallback" ? "text-amber-700" : "text-stone-400"}`}
                      >
                        {sourceLabel(item.source, item.provider)}
                        {item.notice ? ` · ${item.notice}` : ""}
                      </p>
                    )}
                    {item.routing && (
                      <p data-testid="community-agent-routing" className="mt-1 flex flex-wrap gap-x-1.5 text-[9px] leading-4 text-stone-400">
                        {item.routing.intent_label && <span>意图：{item.routing.intent_label}</span>}
                        {item.routing.community_name && <span>· {item.routing.community_name}</span>}
                        {item.routing.context && <span>· 上下文：{item.routing.context}</span>}
                      </p>
                    )}
                    {item.cards && item.cards.length > 0 && (() => {
                      // 第六十七阶段：群内小议只留一句短消息 + 一个按钮，不铺多张卡片
                      const card = item.cards[0];
                      const label = card.confirm_label ?? card.primary?.label ?? "查看";
                      return (
                        <button
                          type="button"
                          data-testid="community-agent-action"
                          disabled={cardBusy === card.id}
                          onClick={() => void confirmCard(card)}
                          className="mt-2 rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-teal-800 disabled:opacity-50"
                        >
                          {cardBusy === card.id ? "处理中…" : label}
                        </button>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {/* 未加入 / 待审批：只能看公开公告；不能发言、不能看成员列表与私聊 */}
        {membership !== "joined" && (
          <div
            data-testid="community-membership-gate"
            className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-6"
          >
            <div className="mx-auto max-w-md space-y-2.5">
              {membership === "pending" ? (
                <div data-testid="community-membership-pending">
                  <WaitingRoomPanel onChanged={() => setRefreshKey((key) => key + 1)} />
                </div>
              ) : membership === "none" ? (
                <section
                  data-testid="community-membership-none"
                  className="rounded-2xl border border-orange-200 bg-white p-3.5 shadow-sm"
                >
                  <div className="flex items-center gap-2">
                    <XiaoyiFace size={30} state="speaking" />
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600">未加入</span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-stone-800">
                    {needsCommunity ? "先选择 / 申请加入小区" : `还没有加入 ${groupName}`}
                  </h3>
                  <p className="mt-1 text-[11px] leading-5 text-stone-500">
                    {needsCommunity
                      ? "你还没有选择小区。先搜索并申请加入一个小区（或申请创建新小区），管理员通过后再进大群、看公告和参与议事。"
                      : "未加入只能看公开公告。申请通过后才能在群里发言、查看成员与发起私聊。"}
                  </p>
                  {notice && <p className="mt-1.5 text-[11px] text-amber-800">{notice}</p>}
                  <div className="mt-2.5 flex gap-1.5">
                    <button
                      type="button"
                      data-testid="community-gate-tab-search"
                      onClick={() => setGateMode("search")}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${
                        gateMode === "search" ? "bg-teal-700 text-white" : "border border-stone-200 bg-white text-stone-500"
                      }`}
                    >
                      搜索小区申请加入
                    </button>
                    <button
                      type="button"
                      data-testid="community-gate-tab-create"
                      onClick={() => setGateMode("create")}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${
                        gateMode === "create" ? "bg-teal-700 text-white" : "border border-stone-200 bg-white text-stone-500"
                      }`}
                    >
                      申请创建新小区
                    </button>
                  </div>
                  {gateNotice && (
                    <p data-testid="community-gate-notice" className="mt-2 rounded-lg bg-teal-50 px-2.5 py-1.5 text-[11px] leading-5 text-teal-900">
                      {gateNotice}
                    </p>
                  )}
                  <WhitelistQuickJoinForm
                    communityId={needsCommunity ? null : currentCommunityId}
                    onChanged={() => setRefreshKey((key) => key + 1)}
                    fallbackApply={needsCommunity ? undefined : applyJoin}
                  />
                  {gateMode === "search" ? (
                    <div className="mt-2 space-y-1.5">
                      <input
                        value={gateQuery}
                        onChange={(event) => setGateQuery(event.target.value)}
                        data-testid="community-gate-search"
                        placeholder="搜小区名，例如：阳光花园 / 桂花苑"
                        className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-400"
                      />
                      <div className="max-h-36 space-y-1 overflow-y-auto">
                        {gateResults.map((item) => (
                          <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border border-orange-100 bg-white px-2.5 py-1.5">
                            <span className="min-w-0 flex-1 truncate text-[11px] text-stone-700">
                              {item.name}
                              <span className="ml-1 text-[10px] text-stone-400">{item.region_label}</span>
                            </span>
                            <button
                              type="button"
                              disabled={gateBusy}
                              data-testid="community-gate-apply"
                              data-community-id={item.id}
                              onClick={() => void applySelectedCommunity(item.id)}
                              className="shrink-0 rounded-full bg-orange-600 px-2.5 py-1 text-[10px] font-medium text-white disabled:opacity-50"
                            >
                              申请加入
                            </button>
                          </div>
                        ))}
                      </div>
                      {!needsCommunity && (
                        <button
                          type="button"
                          data-testid="community-join-button"
                          disabled={applying || gateBusy}
                          onClick={() => void applyJoin()}
                          className="rounded-full border border-teal-200 bg-teal-50/70 px-3 py-1 text-[10px] text-teal-800 disabled:opacity-50"
                        >
                          {applying ? "提交中…" : `申请加入当前显示的 ${groupName}`}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2 space-y-1.5">
                      <input
                        value={gateNewName}
                        onChange={(event) => setGateNewName(event.target.value)}
                        data-testid="community-gate-create-name"
                        placeholder="新小区名称，例如：桂花苑小区"
                        className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs outline-none focus:border-orange-400"
                      />
                      <button
                        type="button"
                        disabled={gateBusy || !gateNewName.trim()}
                        data-testid="community-gate-create"
                        onClick={() => void createSelectedCommunity()}
                        className="rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
                      >
                        {gateBusy ? "提交中…" : "申请创建并成为首任管理员"}
                      </button>
                    </div>
                  )}
                </section>
              ) : membership === "loading" ? (
                <p data-testid="community-membership-loading" className="text-center text-xs text-stone-400">
                  正在确认成员身份…
                </p>
              ) : (
                <div data-testid="community-membership-error" className="mx-auto max-w-xs text-center">
                  <p className="text-xs text-rose-600">成员身份确认失败，请检查网络后再试。</p>
                  <button
                    type="button"
                    onClick={() => {
                      setMembership("loading");
                      setRefreshKey((key) => key + 1);
                    }}
                    className="mt-2 rounded-full border border-orange-200 bg-white px-3 py-1 text-[11px] text-orange-800 hover:bg-orange-50"
                  >
                    重新加载
                  </button>
                </div>
              )}

              {posts.length > 0 && (
                <section data-testid="community-public-announcements">
                  <h3 className="px-1 text-[11px] font-medium text-stone-500">公开公告（未加入也能看）</h3>
                  <div className="mt-1.5 space-y-1.5">
                    {posts.map((post) => (
                      <details
                        key={post.id}
                        data-testid="community-public-post"
                        className="group rounded-xl border border-orange-100 bg-white/85 px-3 py-2"
                      >
                        <summary className="flex cursor-pointer list-none items-center gap-2 text-xs">
                          <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] text-orange-800">
                            {post.kind === "announcement" ? "群公告" : "邻居互助"}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-stone-700">{post.title ?? post.body}</span>
                          <span className="shrink-0 text-[10px] text-stone-400">展开</span>
                        </summary>
                        <div className="mt-2 border-t border-stone-100 pt-2 text-xs leading-5 text-stone-600">
                          <p className="whitespace-pre-line break-words">{post.body}</p>
                          <p className="mt-1 text-[10px] text-stone-400">
                            {post.author_name} · {shortTime(post.created_at)}
                          </p>
                        </div>
                      </details>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        <div className={`shrink-0 border-t border-orange-100 bg-[#fffbf5]/95 px-3 py-2 backdrop-blur ${membership === "joined" ? "" : "hidden"}`}>
          {notice && (
            <div className="mb-1.5 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900" data-testid="community-notice">
              <span className="min-w-0 flex-1 break-words">{notice}</span>
              {retryMessage && !sending && (
                <button
                  type="button"
                  data-testid="community-retry-agent"
                  onClick={() => void askAgent(retryMessage)}
                  className="shrink-0 rounded-full bg-orange-600 px-2.5 py-1 text-[10px] font-medium text-white"
                >
                  重试
                </button>
              )}
            </div>
          )}
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="community-capabilities-toggle"
              aria-expanded={capabilitiesOpen}
              onClick={() => setCapabilitiesOpen((prev) => !prev)}
              className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] text-teal-800 transition hover:bg-teal-50"
            >
              {capabilitiesOpen ? "收起小议能力层 ▴" : "展开小议能力层（发起议题 / 查依据…）▾"}
            </button>
          </div>
          {capabilitiesOpen && (
            <div className="mb-1.5 flex gap-1.5 overflow-x-auto pb-0.5" data-testid="community-capabilities">
              {QUICK_COMMANDS.map((command) => (
                <button
                  key={command.label}
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    if (command.text.endsWith("：")) {
                      setInput(command.text);
                    } else {
                      void askAgent(command.text);
                    }
                  }}
                  className="shrink-0 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] text-teal-800 transition hover:bg-teal-50 disabled:opacity-50"
                >
                  {command.label}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={submit} className="flex items-center gap-2">
            {/* 移动端：输入框旁保留“小议”胶囊，不再额外悬浮 */}
            <button
              type="button"
              data-testid="community-xiaoyi-capsule"
              onClick={() => setInput((prev) => (prev.startsWith("@小议") ? prev : `@小议 ${prev}`))}
              className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-2 text-[11px] font-medium text-teal-800 md:hidden"
            >
              小议
            </button>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onFocus={() => setMascotState((prev) => (prev === "thinking" ? prev : "listening"))}
              onBlur={() => setMascotState((prev) => (prev === "listening" ? "idle" : prev))}
              maxLength={300}
              data-testid="community-input"
              placeholder="直接说事，或 @小议：发起议题 / 查依据 / 问判例…"
              className="min-w-0 flex-1 rounded-2xl border border-orange-200 bg-white px-3.5 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
            />
            <button
              type="button"
              data-testid="community-ask-xiaoyi"
              onClick={() => onOpenCompanion?.(groupName)}
              title="让小议把当前上下文切到社区大群，私下给你建议"
              className="shrink-0 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-2 text-[11px] font-medium text-orange-800 transition hover:bg-orange-100"
            >
              问小议
            </button>
            <button
              type="submit"
              disabled={sending || !input.trim()}
              data-testid="community-send"
              className="shrink-0 rounded-2xl bg-[#0D9488] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-teal-700 disabled:bg-stone-300"
            >
              {sending ? "接住中…" : isAssistantDirected(input) ? "让小议接住" : "发送"}
            </button>
          </form>
        </div>
        {membership !== "joined" && (
          <div
            data-testid="community-gate-footer"
            className="shrink-0 border-t border-orange-100 bg-[#fffbf5]/95 px-3 py-2 text-center text-[11px] text-stone-400"
          >
            {membership === "pending" ? "待审批中，暂时不能发言；通过后即可加入聊天与私聊" : "加入社区大群后才能发言、查看成员和私聊"}
          </div>
        )}
      </div>

      {/* 群信息侧边抽屉：公告/互助/金点子/周报/达人/大事记完整版，默认收起 */}
      {drawerOpen && (
        <button
          type="button"
          aria-label="关闭群信息"
          onClick={() => setDrawerOpen(false)}
          className="absolute inset-0 z-30 bg-black/20 lg:hidden"
        />
      )}
      {/* 桌面端右下角唯一悬浮小议：可点击、可拖拽、可展开；移动端不悬浮（输入框旁有“小议”胶囊） */}
      <XiaoyiMascot
        state={mascotState}
        edgeOffset={drawerOpen ? 300 : 0}
        onOpenCompanion={onOpenCompanion}
      />

      {drawerOpen && (
        <aside
          data-testid="community-drawer"
          className="absolute inset-y-0 right-0 z-40 w-[84%] max-w-xs overflow-y-auto border-l border-orange-100 bg-white p-3 shadow-2xl lg:static lg:z-0 lg:w-[280px] lg:max-w-none lg:shrink-0 lg:shadow-none"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-stone-900">群信息</h3>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-full px-2 py-0.5 text-xs text-stone-400 hover:bg-stone-50"
            >
              收起
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-5 text-stone-500">
            {groupName} · {membersTotal} 位成员。公告与金点子以一行摘要出现在消息流里，点开再看详情。
          </p>

          <section className="mt-3" data-testid="community-members">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-stone-700">群成员</h4>
              <span data-testid="community-member-count" className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] text-orange-700">
                {membersTotal} 人
              </span>
            </div>
            {canBroadcast && (
              <p className="mt-1 rounded-lg bg-stone-50 px-2 py-1 text-[10px] leading-4 text-stone-500">
                主持人可 @全体或发公告（公告能力保留在主任台与社区公告接口）。
              </p>
            )}
            {canBroadcast && silentReminder && (
              <p
                data-testid="community-silent-hint"
                className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-900 ring-1 ring-amber-100"
              >
                沉默者代表：{silentReminder}
              </p>
            )}
            {canBroadcast && pendingRequests.length > 0 && (
              <div
                data-testid="community-join-requests"
                className="mt-1.5 rounded-xl border border-orange-100 bg-orange-50/50 px-2 py-1.5"
              >
                <p className="text-[10px] font-medium text-orange-800">待审批加入申请（{pendingRequests.length}）</p>
                <ul className="mt-1 space-y-1">
                  {pendingRequests.map((request) => (
                    <li key={request.user_id} data-testid="community-join-request" className="rounded-lg bg-white px-2 py-1.5">
                      <p className="text-[11px] font-medium text-stone-800">
                        {request.display_name}
                        <span className="ml-1 text-[10px] font-normal text-stone-400">
                          {request.building || "楼栋未绑定"}
                        </span>
                      </p>
                      <div className="mt-1 flex gap-1.5">
                        <button
                          type="button"
                          data-testid="join-request-approve"
                          disabled={reviewBusyId === request.user_id}
                          onClick={() => void reviewJoin(request.user_id, "approve")}
                          className="rounded-full bg-teal-700 px-2.5 py-0.5 text-[10px] font-medium text-white disabled:opacity-50"
                        >
                          通过
                        </button>
                        <button
                          type="button"
                          data-testid="join-request-reject"
                          disabled={reviewBusyId === request.user_id}
                          onClick={() => void reviewJoin(request.user_id, "reject")}
                          className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[10px] text-stone-500 disabled:opacity-50"
                        >
                          拒绝
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-1.5 max-h-56 space-y-1 overflow-y-auto pr-1">
              {members.length === 0 && (
                <p className="text-[11px] text-stone-400">
                  {membership === "joined" ? "正在读取群成员…" : "加入社区大群后可查看成员列表与私聊"}
                </p>
              )}
              {members.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  data-testid="community-member"
                  data-member-id={member.id}
                  data-pending={member.pending ? "true" : undefined}
                  disabled={Boolean(member.pending)}
                  onClick={() => {
                    if (!member.pending) setSelectedMember(member);
                  }}
                  className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition ${
                    member.pending ? "cursor-default bg-amber-50/60" : "hover:bg-orange-50/70"
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-medium text-orange-800">
                    {firstChar(member.display_name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-medium text-stone-800">
                      {member.display_name}
                      {member.is_self ? "（我）" : ""}
                    </span>
                    <span className="block truncate text-[10px] text-stone-400">
                      {member.role_label}
                      {member.building ? ` · ${member.building}` : " · 楼栋未绑定"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          {(story || milestoneGroups.visible.length > 0) && (
            <section
              data-testid="community-overview"
              className="mt-4 rounded-xl bg-teal-50/60 px-2.5 py-2 ring-1 ring-teal-100"
            >
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="rounded-full bg-teal-100 px-2 py-0.5 font-medium text-teal-800">社区速览</span>
                <span className="text-stone-400">周报 · 达人 · 大事记</span>
              </div>
              {story?.board && (
                <p className="mt-1.5 rounded-lg bg-white/80 px-2 py-1.5 text-[10px] leading-4 text-stone-600">
                  本周：进行中 {story.board.active_issues.length} 个议题，达成 {story.board.agreements.length} 项共识，待办 {story.board.tasks.length} 项。
                </p>
              )}
              <p className="mt-1.5 text-[10px] leading-4 text-stone-600">
                <span className="font-medium text-stone-700">社区达人：</span>
                {story?.heroes && story.heroes.length > 0
                  ? story.heroes.slice(0, 4).map((hero) => hero.display_name).join("、")
                  : "暂无达人"}
              </p>
              <div className="mt-1" data-testid="community-milestones">
                <p className="text-[10px] font-medium text-stone-600">大事记</p>
                {milestoneGroups.visible.length > 0 ? (
                  <div className="mt-0.5 space-y-0.5">
                    {milestoneGroups.visible.map((item) => (
                      <p key={`${item.kind}-${item.threshold}`} className="text-[10px] leading-4 text-stone-500">
                        {item.flag} {item.label}（已达 {item.count} {item.unit}）
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="mt-0.5 text-[10px] text-stone-400">等第一件大事谈拢。</p>
                )}
                {milestoneGroups.folded.length > 0 && (
                  <details className="mt-0.5" data-testid="community-milestone-folded">
                    <summary className="cursor-pointer text-[10px] text-stone-400">
                      另有 {milestoneGroups.folded.length} 条同类已折叠
                    </summary>
                    <div className="mt-0.5 space-y-0.5">
                      {milestoneGroups.folded.map((item) => (
                        <p key={`m-${item.kind}-${item.threshold}`} className="text-[10px] leading-4 text-stone-400">
                          {item.flag} {item.label}
                        </p>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            </section>
          )}

          {stats && (
            <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
              <div className="rounded-xl bg-orange-50/70 px-2.5 py-1.5">
                <span className="block text-stone-400">议题总数</span>
                <span className="font-medium text-stone-800">{stats.total}</span>
              </div>
              <div className="rounded-xl bg-teal-50/70 px-2.5 py-1.5">
                <span className="block text-stone-400">已化解</span>
                <span className="font-medium text-stone-800">{stats.resolved}</span>
              </div>
              <div className="rounded-xl bg-amber-50/70 px-2.5 py-1.5">
                <span className="block text-stone-400">参与居民</span>
                <span className="font-medium text-stone-800">{stats.participants}</span>
              </div>
              <div className="rounded-xl bg-sky-50/70 px-2.5 py-1.5">
                <span className="block text-stone-400">共识率</span>
                <span className="font-medium text-stone-800">
                  {stats.consensus_rate == null
                    ? "—"
                    : `${Math.round(stats.consensus_rate > 1 ? stats.consensus_rate : stats.consensus_rate * 100)}%`}
                </span>
              </div>
            </div>
          )}

          <section className="mt-4">
            <h4 className="text-xs font-semibold text-stone-700">公告与互助</h4>
            <div className="mt-1.5 space-y-1.5">
              {posts.length === 0 && <p className="text-[11px] text-stone-400">暂无公告与互助信息。</p>}
              {posts.slice(0, 8).map((post) => (
                <div key={post.id} className="rounded-xl bg-stone-50 px-2.5 py-2">
                  <span className="text-[10px] text-orange-700">
                    {post.kind === "announcement" ? "社区公告" : "邻居互助"}
                  </span>
                  <p className="text-[11px] font-medium text-stone-800">{post.title ?? post.body.slice(0, 16)}</p>
                  <p className="line-clamp-2 text-[10px] leading-4 text-stone-500">{post.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-4">
            <h4 className="text-xs font-semibold text-stone-700">金点子</h4>
            <div className="mt-1.5 space-y-1.5">
              {ideas.length === 0 && <p className="text-[11px] text-stone-400">还没有金点子。</p>}
              {ideas.map((idea) => (
                <div key={idea.id} className="rounded-xl bg-amber-50/70 px-2.5 py-2">
                  <p className="text-[11px] font-medium text-stone-800">{idea.title}</p>
                  <p className="line-clamp-2 text-[10px] leading-4 text-stone-500">{idea.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-4">
            <h4 className="text-xs font-semibold text-stone-700">社区达人</h4>
            <div className="mt-1.5 space-y-1">
              {(story?.heroes ?? []).length === 0 && <p className="text-[11px] text-stone-400">暂无达人。</p>}
              {(story?.heroes ?? []).slice(0, 6).map((hero) => (
                <p key={hero.id} className="rounded-xl bg-teal-50/60 px-2.5 py-1.5 text-[11px] text-stone-700">
                  {hero.display_name}
                  {hero.tags && hero.tags.length > 0 ? ` · ${hero.tags.slice(0, 2).join(" / ")}` : ""}
                </p>
              ))}
            </div>
          </section>

          <section className="mt-4">
            <h4 className="text-xs font-semibold text-stone-700">大事记</h4>
            <div className="mt-1.5 space-y-1">
              {milestoneGroups.visible.map((item) => (
                <p key={`d-${item.kind}-${item.threshold}`} className="rounded-xl bg-stone-50 px-2.5 py-1.5 text-[11px] text-stone-700">
                  {item.flag} {item.label} · 已达 {item.count} {item.unit}
                </p>
              ))}
              {milestoneGroups.folded.length > 0 && (
                <details className="rounded-xl bg-stone-50 px-2.5 py-1.5">
                  <summary className="cursor-pointer text-[10px] text-stone-400">
                    另有 {milestoneGroups.folded.length} 条同类大事记已折叠
                  </summary>
                  <div className="mt-1 space-y-1">
                    {milestoneGroups.folded.map((item) => (
                      <p key={`df-${item.kind}-${item.threshold}`} className="text-[10px] text-stone-400">
                        {item.flag} {item.label}
                      </p>
                    ))}
                  </div>
                </details>
              )}
              {milestoneGroups.visible.length === 0 && <p className="text-[11px] text-stone-400">暂无大事记。</p>}
            </div>
          </section>
        </aside>
      )}

      {/* 群成员资料卡：点击成员后打开，提供“发私信”入口 */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4"
          onClick={() => setSelectedMember(null)}
        >
          <div
            data-testid="member-profile-card"
            className="w-full max-w-xs rounded-2xl bg-white p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-orange-100 text-base font-semibold text-orange-800">
                {firstChar(selectedMember.display_name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-stone-900">{selectedMember.display_name}</p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {selectedMember.role_label}
                  {selectedMember.building ? ` · ${selectedMember.building}` : " · 楼栋未绑定"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                aria-label="关闭资料卡"
                className="rounded-full px-1.5 text-sm text-stone-400 hover:text-stone-600"
              >
                ×
              </button>
            </div>
            <p className="mt-3 rounded-xl bg-stone-50 px-2.5 py-2 text-[11px] leading-5 text-stone-500">
              私信只对你们两个人可见，不会写入社区大群聊天流；左侧会话列表会出现“与 {selectedMember.display_name} 的私聊”。
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                className="rounded-full border border-stone-200 px-3 py-1.5 text-xs text-stone-500"
              >
                关闭
              </button>
              {!selectedMember.is_self && (
                <button
                  type="button"
                  data-testid="member-dm-button"
                  onClick={() => {
                    onOpenDirect?.({
                      id: selectedMember.id,
                      display_name: selectedMember.display_name,
                      role_label: selectedMember.role_label,
                      building: selectedMember.building,
                    });
                    setSelectedMember(null);
                  }}
                  className="rounded-full bg-[#0D9488] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-teal-700"
                >
                  发私信
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
