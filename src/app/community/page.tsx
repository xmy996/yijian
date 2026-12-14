"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { AvatarFigure } from "@/components/avatar";
import { CommunityMilestoneWall } from "@/components/community-milestone-wall";
import { Skeleton } from "@/components/ui/skeleton";
import { avatarFromSeed } from "@/lib/avatar";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";

interface CommunityHero {
  id: string;
  display_name: string;
  score: number;
  messages: number;
  proposals: number;
  tags: string[];
  highlights: Array<{
    text: string;
    issue_id: string;
    issue_title: string;
    source_id: string;
    source_type: "message" | "position_card";
    created_at: string;
  }>;
  adopted_contributions: Array<{
    issue_id: string;
    issue_title: string;
    bundle_id: string;
    bundle_label: string;
    condition: string;
    position_card_id: string;
  }>;
}

interface StoryPayload {
  community: { id: string; name: string };
  board: {
    week_start: string;
    week_end: string;
    generated_at: string;
    active_issues: Array<{
      id: string;
      title: string;
      stage: string;
      updated_at: string;
      latest_progress: string;
    }>;
    agreements: Array<{
      issue_id: string;
      issue_title: string;
      confirmed_at: string;
      items: string[];
    }>;
    tasks: Array<{
      id: string;
      issue_id: string;
      issue_title: string;
      description: string;
      assignee_type: string | null;
      due_date: string | null;
      status: string;
    }>;
  };
  stats: {
    total: number;
    resolved: number;
    active: number;
    participants: number;
    consensus_rate: number | null;
  };
  heroes: CommunityHero[];
  memories: Array<{ issue_id: string; issue_title: string; title: string; poem: string; closing: string }>;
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
  liked: boolean;
  threshold: number;
  upgraded_issue_id: string | null;
  can_upgrade: boolean;
}

interface FeedPayload {
  community_name: string;
  logged_in: boolean;
  can_publish_announcement: boolean;
  user_id?: string | null;
  helped_post_ids?: string[];
  posts: CommunityPost[];
  setup_required?: boolean;
}

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "待发起",
  FRAMING: "梳理分歧",
  POSITIONING: "表达立场",
  HYBRIDIZING: "讨论方案",
  CONSOLIDATING: "确认共识",
  PAUSED: "暂时休会",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const TASK_STATUS_LABEL: Record<string, string> = {
  pending: "待办理",
  in_progress: "办理中",
  done: "已办成",
  cancelled: "已取消",
};

function shortDate(value: string) {
  const date = value.slice(0, 10);
  const [, month, day] = date.split("-");
  return month && day ? `${Number(month)}月${Number(day)}日` : value;
}

export default function CommunityPage() {
  const [story, setStory] = useState<StoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const selectedHero = story?.heroes.find((hero) => hero.id === selectedHeroId) ?? null;

  // 第四十三阶段：社区公告 / 邻居互助
  const [feed, setFeed] = useState<FeedPayload | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [composeKind, setComposeKind] = useState<"announcement" | "mutual_aid" | null>(null);
  const [composeTitle, setComposeTitle] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeImage, setComposeImage] = useState<File | null>(null);
  const [composeBusy, setComposeBusy] = useState(false);
  const [composeNotice, setComposeNotice] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);
  const [helpedIds, setHelpedIds] = useState<Set<string>>(new Set());
  const [helpBusy, setHelpBusy] = useState<string | null>(null);
  const [helpNotice, setHelpNotice] = useState<string | null>(null);

  // 第五十六阶段：金点子规则共创（复用 audit_logs，不新增表）
  const [ideas, setIdeas] = useState<IdeaItem[]>([]);
  const [ideaLoading, setIdeaLoading] = useState(true);
  const [ideaComposeOpen, setIdeaComposeOpen] = useState(false);
  const [ideaTitle, setIdeaTitle] = useState("");
  const [ideaBody, setIdeaBody] = useState("");
  const [ideaBusy, setIdeaBusy] = useState(false);
  const [ideaNotice, setIdeaNotice] = useState<string | null>(null);
  const [ideaCanPost, setIdeaCanPost] = useState(false);
  const [ideaCanManage, setIdeaCanManage] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [ideaThreshold, setIdeaThreshold] = useState(10);
  const [ideaLikeBusy, setIdeaLikeBusy] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void fetch("/api/community/posts", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as FeedPayload) : null))
      .then((payload) => {
        if (active && payload) {
          setFeed(payload);
          setHelpedIds(new Set(payload.helped_post_ids ?? []));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setFeedLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function publishPost() {
    if (!composeKind || composeBusy) return;
    if (!composeBody.trim()) {
      setComposeNotice("先写一句话吧");
      return;
    }
    setComposeBusy(true);
    setComposeNotice(null);
    try {
      const form = new FormData();
      form.append("kind", composeKind);
      form.append("title", composeTitle);
      form.append("body", composeBody);
      if (composeImage) form.append("image", composeImage);
      const response = await fetch("/api/community/posts", { method: "POST", body: form });
      const payload = (await response.json()) as { post?: CommunityPost; message?: string };
      if (!response.ok || !payload.post) {
        setComposeNotice(payload.message ?? "发布失败，请稍后再试");
        return;
      }
      const created = payload.post;
      setFeed((prev) => (prev ? { ...prev, posts: [created, ...prev.posts] } : prev));
      setComposeKind(null);
      setComposeTitle("");
      setComposeBody("");
      setComposeImage(null);
      setComposeNotice(null);
    } catch {
      setComposeNotice("网络异常，稍后再试");
    } finally {
      setComposeBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/community/ideas", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload: {
        ideas?: IdeaItem[];
        threshold?: number;
        can_post?: boolean;
        can_manage?: boolean;
        user_id?: string | null;
      } | null) => {
        if (!active || !payload) return;
        setIdeas(payload.ideas ?? []);
        setIdeaThreshold(payload.threshold ?? 10);
        setIdeaCanPost(Boolean(payload.can_post));
        setIdeaCanManage(Boolean(payload.can_manage));
        setViewerId(payload.user_id ?? null);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setIdeaLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitIdea() {
    if (ideaBusy) return;
    if (ideaTitle.trim().length < 4) {
      setIdeaNotice("标题至少写 4 个字，比如「宠物牵绳规则改进」");
      return;
    }
    if (ideaBody.trim().length < 5) {
      setIdeaNotice("再多说一句：这条规则现在哪里不方便？");
      return;
    }
    setIdeaBusy(true);
    setIdeaNotice(null);
    try {
      const response = await fetch("/api/community/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: ideaTitle, body: ideaBody }),
      });
      const payload = (await response.json()) as { idea?: IdeaItem; message?: string };
      if (!response.ok || !payload.idea) {
        setIdeaNotice(payload.message ?? "发布失败，稍后再试");
        return;
      }
      setIdeas((prev) => [payload.idea as IdeaItem, ...prev]);
      setIdeaComposeOpen(false);
      setIdeaTitle("");
      setIdeaBody("");
    } catch {
      setIdeaNotice("网络异常，稍后再试");
    } finally {
      setIdeaBusy(false);
    }
  }

  async function toggleIdeaLike(idea: IdeaItem) {
    if (ideaLikeBusy.includes(idea.id)) return;
    setIdeaNotice(null);
    const nextLiked = !idea.liked;
    setIdeaLikeBusy((prev) => [...prev, idea.id]);
    // 先乐观更新，服务端慢时也不会让用户以为没点上
    setIdeas((prev) =>
      prev.map((item) =>
        item.id === idea.id
          ? { ...item, liked: nextLiked, likes: Math.max(0, item.likes + (nextLiked ? 1 : -1)) }
          : item
      )
    );
    try {
      const response = await fetch(`/api/community/ideas/${idea.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: nextLiked ? "like" : "unlike" }),
      });
      const payload = (await response.json()) as { idea?: IdeaItem; message?: string };
      if (!response.ok || !payload.idea) {
        throw new Error(payload.message ?? "操作失败，稍后再试");
      }
      setIdeas((prev) => prev.map((item) => (item.id === idea.id ? (payload.idea as IdeaItem) : item)));
    } catch (reason) {
      setIdeas((prev) =>
        prev.map((item) =>
          item.id === idea.id
            ? { ...item, liked: idea.liked, likes: idea.likes }
            : item
        )
      );
      setIdeaNotice(reason instanceof Error ? reason.message : "网络异常，稍后再试");
    } finally {
      setIdeaLikeBusy((prev) => prev.filter((id) => id !== idea.id));
    }
  }

  async function upgradeIdea(idea: IdeaItem) {
    setIdeaNotice(null);
    try {
      const response = await fetch(`/api/community/ideas/${idea.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "upgrade" }),
      });
      const payload = (await response.json()) as {
        idea?: IdeaItem;
        issue_id?: string;
        message?: string;
      };
      if (!response.ok || !payload.idea) {
        setIdeaNotice(payload.message ?? "升级失败，稍后再试");
        return;
      }
      setIdeas((prev) => prev.map((item) => (item.id === idea.id ? (payload.idea as IdeaItem) : item)));
      setIdeaNotice("已升级为正式议题，去议见厅把规则谈拢。");
    } catch {
      setIdeaNotice("网络异常，稍后再试");
    }
  }

  async function helpNeighbor(post: CommunityPost) {
    if (helpBusy) return;
    setHelpBusy(post.id);
    setHelpNotice(null);
    try {
      const response = await fetch(`/api/community/posts/${post.id}/help`, { method: "POST" });
      const payload = (await response.json()) as { ok?: boolean; warmth_points?: number; message?: string };
      if (!response.ok) {
        setHelpNotice(payload.message ?? "暂时没接上，稍后再试");
        return;
      }
      setHelpedIds((prev) => new Set(prev).add(post.id));
      setHelpNotice(`已记录。您和 ${post.author_name} 都会获得社区温度积分，记得当面交接。`);
    } catch {
      setHelpNotice("网络异常，稍后再试");
    } finally {
      setHelpBusy(null);
    }
  }

  function renderCompose(kind: "announcement" | "mutual_aid") {    return (
      <div className="mt-3 rounded-2xl bg-white/95 p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-stone-600">
            {kind === "announcement" ? "发布一条社区公告" : "发起一次邻居互助"}
          </p>
          <button
            type="button"
            onClick={() => {
              setComposeKind(null);
              setComposeNotice(null);
            }}
            className="text-xs text-stone-400"
          >
            取消
          </button>
        </div>
        <input
          value={composeTitle}
          onChange={(event) => setComposeTitle(event.target.value)}
          maxLength={40}
          placeholder={kind === "announcement" ? "标题（选填，如：本周六停水通知）" : "标题（选填，如：周末楼下羽毛球局）"}
          className="mt-2 w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-none placeholder:text-gray-400"
        />
        <CompanionTextareaGuide scene={kind === "announcement" ? "community_announcement" : "mutual_aid"} className="mt-2">
          <textarea
            value={composeBody}
            onChange={(event) => setComposeBody(event.target.value)}
            rows={3}
            maxLength={300}
            placeholder={
              kind === "announcement"
                ? "例如：本周六 9:00—15:00 清洗水箱，请提前储水。"
                : "例如：谁家有多余的退烧药？孩子半夜发烧，先谢过邻居。"
            }
            className="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-none placeholder:text-gray-400"
          />
        </CompanionTextareaGuide>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded-full bg-gray-50 px-3 py-1.5 text-xs text-stone-600">
            {composeImage ? `已选：${composeImage.name}` : "配一张图（选填）"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(event) => setComposeImage(event.target.files?.[0] ?? null)}
            />
          </label>
          <button
            type="button"
            onClick={() => void publishPost()}
            disabled={composeBusy}
            className="ml-auto rounded-full bg-[#FF7A45] px-4 py-1.5 text-xs font-medium text-white transition hover:-translate-y-0.5 hover:bg-[#ff8a5c] disabled:opacity-50"
          >
            {composeBusy ? "发布中…" : "发布"}
          </button>
        </div>
        {composeNotice && <p className="mt-2 text-xs text-amber-700">{composeNotice}</p>}
      </div>
    );
  }

  function renderPosts(kind: "announcement" | "mutual_aid") {
    const posts = (feed?.posts ?? []).filter((post) => post.kind === kind);
    if (feedLoading) {
      return (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      );
    }
    if (posts.length === 0) {
      return (
        <p className="mt-3 rounded-2xl border border-dashed border-stone-200 bg-white/60 p-4 text-sm leading-6 text-stone-500">
          {kind === "announcement"
            ? "还没有新公告。居委会停水、修剪绿化、发放物资，都可以贴在这里。"
            : "还没有邻居开口。问一句谁家有退烧药，或者约一场楼下羽毛球，都算。"}
        </p>
      );
    }
    return (
      <ul className="mt-3 space-y-2">
        {posts.slice(0, 5).map((post) => (
          <li key={post.id} className="rounded-2xl bg-white/95 p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">{post.author_name}</span>
              <span>{new Date(post.created_at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            {post.title && <p className="mt-2 text-sm font-semibold text-stone-800">{post.title}</p>}
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-stone-700">{post.body}</p>
            {post.kind === "mutual_aid" && feed?.logged_in && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {post.author_id === feed.user_id ? (
                  <span className="text-[11px] text-stone-400">这是您发的求助，AI 已在后台找同楼栋的邻居</span>
                ) : helpedIds.has(post.id) ? (
                  <span className="rounded-full bg-teal-50 px-3 py-1 text-[11px] text-teal-800">
                    您已接下这件事 · 温度积分 +5
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid={`mutual-help-${post.id}`}
                    onClick={() => void helpNeighbor(post)}
                    disabled={helpBusy === post.id}
                    className="rounded-full border border-teal-200 bg-white px-3 py-1 text-[11px] font-medium text-teal-800 transition hover:bg-teal-50 disabled:opacity-50"
                  >
                    {helpBusy === post.id ? "正在记录…" : "我来搭把手"}
                  </button>
                )}
              </div>
            )}
            {post.image_url && (
              <button
                type="button"
                onClick={() => setViewer({ url: post.image_url as string, name: post.title ?? "社区图片" })}
                className="mt-2 block overflow-hidden rounded-xl bg-stone-100"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={post.image_url} alt={post.title ?? "社区配图"} className="max-h-48 w-auto object-cover" />
              </button>
            )}
          </li>
        ))}
      </ul>
    );
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/community/story")
      .then(async (response) => {
        if (!response.ok) throw new Error("社区故事加载失败");
        return (await response.json()) as StoryPayload;
      })
      .then((payload) => {
        if (active) setStory(payload);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="community-page min-h-screen bg-[#fdf6ee] text-stone-900">
      <div className="no-print"><AppNav /></div>
      <main className="community-main mx-auto max-w-4xl px-4 pb-16 pt-6">
        <section className="no-print rounded-3xl border border-orange-100 bg-gradient-to-br from-orange-50 via-white to-teal-50 p-6 shadow-sm">
          <p className="text-xs tracking-wide text-orange-700">我们的社区</p>
          <h1 className="mt-2 text-2xl font-semibold">{story?.community.name ?? "议见社区"}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-stone-600">
            这里记着我们一起解决过的事，也记着那些愿意多说一句、多让一步的邻居。
          </p>
        </section>

        <section className="no-print mt-5 grid gap-4 lg:grid-cols-2" data-testid="community-feed">
          {feed?.setup_required && (
            <p className="rounded-2xl bg-amber-50 p-3 text-xs leading-5 text-amber-800 lg:col-span-2">
              社区动态数据表还没初始化：请先在 Supabase SQL Editor 执行
              supabase/migrations/0010_rich_media.sql，公告与邻居互助就会显示在这里。
            </p>
          )}
          <div className="rounded-3xl bg-white/70 p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">社区公告</h2>
                <p className="mt-0.5 text-xs text-stone-500">停水、施工、绿化修剪，居委会一句话说清楚。</p>
              </div>
              {feed?.can_publish_announcement && (
                <button
                  type="button"
                  data-testid="compose-announcement"
                  onClick={() => setComposeKind(composeKind === "announcement" ? null : "announcement")}
                  className="shrink-0 rounded-full bg-[#0D9488] px-3 py-1.5 text-xs font-medium text-white transition hover:-translate-y-0.5 hover:bg-teal-700"
                >
                  + 发公告
                </button>
              )}
            </div>
            {composeKind === "announcement" && renderCompose("announcement")}
            {renderPosts("announcement")}
          </div>

          <div className="rounded-3xl bg-white/70 p-5 shadow-sm" id="mutual-aid">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">邻居互助</h2>
                <p className="mt-0.5 text-xs text-stone-500">借一盒药、约一场球，从“吵架”回到“生活”。</p>
              </div>
              {feed?.logged_in && (
                <button
                  type="button"
                  data-testid="compose-mutual-aid"
                  onClick={() => setComposeKind(composeKind === "mutual_aid" ? null : "mutual_aid")}
                  className="shrink-0 rounded-full bg-[#FF7A45] px-3 py-1.5 text-xs font-medium text-white transition hover:-translate-y-0.5 hover:bg-[#ff8a5c]"
                >
                  + 求帮忙
                </button>
              )}
            </div>
            {composeKind === "mutual_aid" && renderCompose("mutual_aid")}
            {helpNotice && (
              <p data-testid="mutual-help-notice" className="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900">
                {helpNotice}
              </p>
            )}
            {renderPosts("mutual_aid")}
          </div>
        </section>

        <section
          data-testid="community-ideas"
          className="no-print mt-5 rounded-3xl border border-orange-100 bg-gradient-to-br from-white via-orange-50/40 to-teal-50/40 p-5 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">金点子 · 规则共创</h2>
              <p className="mt-0.5 text-xs leading-5 text-stone-500">
                觉得哪条社区规则不方便？写下来。超过 {ideaThreshold} 位邻居点赞，就能一键升级成正式议题。
              </p>
            </div>
            {ideaCanPost && (
              <button
                type="button"
                data-testid="idea-compose-open"
                onClick={() => {
                  setIdeaComposeOpen((open) => !open);
                  setIdeaNotice(null);
                }}
                className="shrink-0 rounded-full bg-[#0D9488] px-3 py-1.5 text-xs font-medium text-white transition hover:-translate-y-0.5 hover:bg-teal-700"
              >
                + 提个金点子
              </button>
            )}
          </div>

          {ideaComposeOpen && (
            <div className="mt-3 rounded-2xl bg-white/95 p-4 shadow-sm">
              <input
                value={ideaTitle}
                onChange={(event) => setIdeaTitle(event.target.value)}
                maxLength={40}
                placeholder="标题（如：宠物牵绳时间能不能放宽到 21 点）"
                className="w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-none placeholder:text-gray-400"
              />
              <textarea
                value={ideaBody}
                onChange={(event) => setIdeaBody(event.target.value)}
                rows={3}
                maxLength={200}
                placeholder="说说现在卡在哪、你希望怎么改。越具体，越容易被邻居接住。"
                className="mt-2 w-full rounded-xl bg-gray-50 px-3 py-2 text-sm outline-none placeholder:text-gray-400"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[10px] text-stone-400">{ideaBody.length}/200</span>
                <button
                  type="button"
                  data-testid="idea-submit"
                  onClick={() => void submitIdea()}
                  disabled={ideaBusy}
                  className="rounded-full bg-[#FF7A45] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  {ideaBusy ? "发布中…" : "发布点子"}
                </button>
              </div>
            </div>
          )}

          {ideaNotice && (
            <p data-testid="idea-notice" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {ideaNotice}
            </p>
          )}

          {ideaLoading ? (
            <div className="mt-3 space-y-2">
              <Skeleton className="h-20 w-full rounded-2xl" />
              <Skeleton className="h-20 w-full rounded-2xl" />
            </div>
          ) : ideas.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-orange-200 bg-white/60 p-4 text-sm leading-6 text-stone-500">
              还没有金点子。第一条不用很完美，只要说出你每天真正遇到的那点不方便。
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {ideas.map((idea) => {
                const reach = idea.upgraded_issue_id
                  ? 100
                  : Math.min(100, Math.round((idea.likes / Math.max(1, idea.threshold)) * 100));
                const mayUpgrade = idea.can_upgrade && (idea.author_id === viewerId || ideaCanManage);
                return (
                  <li key={idea.id} data-testid={`idea-${idea.id}`} className="rounded-2xl bg-white/95 p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-[11px] text-stone-400">
                      <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-700">{idea.author_name}</span>
                      <span>
                        {new Date(idea.created_at).toLocaleString("zh-CN", {
                          month: "numeric",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-stone-800">{idea.title}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-stone-600">{idea.body}</p>

                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        className={`h-full rounded-full transition-all ${idea.upgraded_issue_id ? "bg-teal-500" : "bg-[#FF7A45]"}`}
                        style={{ width: `${reach}%` }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid={`idea-like-${idea.id}`}
                        onClick={() => void toggleIdeaLike(idea)}
                        disabled={idea.upgraded_issue_id !== null || ideaLikeBusy.includes(idea.id)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                          idea.liked
                            ? "bg-[#FF7A45] text-white"
                            : "border border-orange-200 bg-white text-orange-700 hover:bg-orange-50"
                        }`}
                      >
                        {idea.liked ? "已点赞" : "我也这么想"} · {idea.likes}
                      </button>
                      <span className="text-[11px] text-stone-400">
                        {idea.upgraded_issue_id
                          ? "已升级为正式议题"
                          : idea.likes >= idea.threshold
                            ? "点子很受欢迎，可以升级为正式议题了"
                            : `还差 ${idea.threshold - idea.likes} 个赞达标`}
                      </span>
                      {mayUpgrade && (
                        <button
                          type="button"
                          data-testid={`idea-upgrade-${idea.id}`}
                          onClick={() => void upgradeIdea(idea)}
                          className="ml-auto rounded-full bg-[#0D9488] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-teal-700"
                        >
                          一键升级为正式议题
                        </button>
                      )}
                      {idea.upgraded_issue_id && (
                        <Link
                          href={`/issue/${idea.upgraded_issue_id}/room`}
                          className="ml-auto rounded-full bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800"
                        >
                          去议见厅谈规则 →
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {loading && (
          <div aria-busy="true" aria-label="正在整理社区记忆" className="mt-6 space-y-3">
            <div className="rounded-3xl bg-white/70 p-6 shadow-sm">
              <div className="flex items-center gap-4">
                <Skeleton className="h-16 w-16 rounded-2xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-64" />
                </div>
              </div>
              <Skeleton className="mt-4 h-3 w-full" />
              <Skeleton className="mt-2 h-3 w-5/6" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-28 w-full rounded-2xl" />
              <Skeleton className="h-28 w-full rounded-2xl" />
            </div>
          </div>
        )}
        {error && <p className="no-print mt-6 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}

        {story && (
          <>
            <dl className="no-print mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-orange-100 bg-white/95 p-4">
                <dt className="text-xs text-stone-500">解决过的大事</dt>
                <dd className="mt-1 text-2xl font-semibold text-orange-700">{story.stats.resolved}</dd>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white/95 p-4">
                <dt className="text-xs text-stone-500">正在讨论</dt>
                <dd className="mt-1 text-2xl font-semibold text-teal-700">{story.stats.active}</dd>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white/95 p-4">
                <dt className="text-xs text-stone-500">参与过的邻居</dt>
                <dd className="mt-1 text-2xl font-semibold text-stone-800">{story.stats.participants}</dd>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white/95 p-4">
                <dt className="text-xs text-stone-500">结案共识率</dt>
                <dd className="mt-1 text-2xl font-semibold text-emerald-700">
                  {story.stats.consensus_rate === null ? "—" : `${story.stats.consensus_rate}%`}
                </dd>
              </div>
            </dl>

            <section className="weekly-board-section mt-8 scroll-mt-24" aria-labelledby="weekly-board-heading">
              <div className="no-print mb-3 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="weekly-board-heading" className="text-lg font-semibold">本周社区进度</h2>
                  <p className="mt-1 text-xs leading-5 text-stone-500">
                    一张给所有邻居看的公开看板。可打印贴到公告栏，也可截图成长图发到微信群。
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="print-weekly-board"
                  onClick={() => window.print()}
                  className="min-h-11 rounded-full bg-orange-600 px-5 py-2 text-sm font-medium text-white shadow-sm hover:bg-orange-700"
                >
                  打印本周看板
                </button>
              </div>

              <article
                data-testid="weekly-board"
                className="weekly-board overflow-hidden rounded-[1.75rem] border border-teal-900/10 bg-[#fffdf8] shadow-xl shadow-teal-950/10"
              >
                <header className="relative overflow-hidden bg-[#123f3b] px-5 py-7 text-white sm:px-8 sm:py-9">
                  <div className="absolute -right-10 -top-16 h-44 w-44 rounded-full border-[28px] border-orange-400/20" />
                  <div className="absolute bottom-0 right-16 h-16 w-16 rotate-12 bg-teal-300/10" />
                  <p className="relative text-[11px] font-semibold tracking-[0.28em] text-orange-200">YIJIAN · WEEKLY</p>
                  <h3 className="relative mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                    咱们小区，<br />这周办到哪了？
                  </h3>
                  <p className="relative mt-4 text-sm text-teal-50/85">
                    {story.community.name} · {shortDate(story.board.week_start)}—{shortDate(story.board.week_end)}
                  </p>
                  <dl className="relative mt-6 grid grid-cols-3 divide-x divide-white/20 border-t border-white/20 pt-4 text-center">
                    <div className="px-1">
                      <dd className="text-2xl font-bold text-orange-200">{story.board.active_issues.length}</dd>
                      <dt className="mt-0.5 text-[11px] text-teal-50/75">正在商量</dt>
                    </div>
                    <div className="px-1">
                      <dd className="text-2xl font-bold text-orange-200">{story.board.agreements.length}</dd>
                      <dt className="mt-0.5 text-[11px] text-teal-50/75">本周谈拢</dt>
                    </div>
                    <div className="px-1">
                      <dd className="text-2xl font-bold text-orange-200">
                        {story.board.tasks.filter((task) => task.status !== "done" && task.status !== "cancelled").length}
                      </dd>
                      <dt className="mt-0.5 text-[11px] text-teal-50/75">正在办理</dt>
                    </div>
                  </dl>
                </header>

                <section className="border-b border-dashed border-stone-300 px-5 py-6 sm:px-8">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-orange-600">01</span>
                    <div>
                      <h4 className="text-lg font-bold">大家正在商量</h4>
                      <p className="text-xs text-stone-500">不看谁声音大，只看事情有了什么新进展。</p>
                    </div>
                  </div>
                  {story.board.active_issues.length === 0 ? (
                    <p className="mt-4 rounded-2xl bg-stone-100 p-4 text-sm text-stone-500">本周没有进行中的议题，有事可以随时发起。</p>
                  ) : (
                    <ol className="mt-4 space-y-3">
                      {story.board.active_issues.map((issue) => (
                        <li key={issue.id} className="min-w-0 rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h5 className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-6">{issue.title}</h5>
                            <span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-medium text-orange-800">
                              {STAGE_LABEL[issue.stage] ?? issue.stage}
                            </span>
                          </div>
                          <p className="mt-2 break-words text-sm leading-6 text-stone-600">{issue.latest_progress}</p>
                          <p className="mt-2 text-[11px] text-stone-400">最近更新：{shortDate(issue.updated_at)}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                <section className="border-b border-dashed border-stone-300 bg-[#f1f8f3] px-5 py-6 sm:px-8">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-teal-700">02</span>
                    <div>
                      <h4 className="text-lg font-bold">这周谈拢了</h4>
                      <p className="text-xs text-stone-500">共识由相关居民逐项确认，少数意见仍完整保留。</p>
                    </div>
                  </div>
                  {story.board.agreements.length === 0 ? (
                    <p className="mt-4 rounded-2xl border border-dashed border-teal-200 p-4 text-sm text-stone-500">
                      本周暂无新确认的共识。没谈拢不等于没进展，分歧和条件都已留档。
                    </p>
                  ) : (
                    <ul className="mt-4 space-y-3">
                      {story.board.agreements.map((agreement) => (
                        <li key={agreement.issue_id} className="rounded-2xl border-l-4 border-teal-600 bg-white p-4 shadow-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h5 className="break-words text-[15px] font-semibold">{agreement.issue_title}</h5>
                            <span className="text-[11px] text-teal-700">{shortDate(agreement.confirmed_at)} 确认</span>
                          </div>
                          <p className="mt-2 break-words text-sm leading-6 text-stone-700">
                            {agreement.items.length > 0 ? agreement.items.join("；") : "共识事项已记入谈拢卡，可扫描平台查看完整纪要。"}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="px-5 py-6 sm:px-8">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-orange-600">03</span>
                    <div>
                      <h4 className="text-lg font-bold">居委会正在办</h4>
                      <p className="text-xs text-stone-500">谈拢不是终点，接下来的每一步都公开留痕。</p>
                    </div>
                  </div>
                  {story.board.tasks.length === 0 ? (
                    <p className="mt-4 rounded-2xl bg-stone-100 p-4 text-sm text-stone-500">当前没有待执行任务。</p>
                  ) : (
                    <ul className="mt-4 space-y-3">
                      {story.board.tasks.map((task) => (
                        <li key={task.id} className="min-w-0 border-b border-stone-200 pb-3 last:border-0 last:pb-0">
                          <div className="flex flex-wrap items-start gap-2">
                            <span
                              className={`mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                task.status === "done"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : task.status === "in_progress"
                                    ? "bg-orange-100 text-orange-800"
                                    : "bg-stone-100 text-stone-600"
                              }`}
                            >
                              {TASK_STATUS_LABEL[task.status] ?? task.status}
                            </span>
                            <p className="min-w-0 flex-1 break-words text-sm font-medium leading-6">{task.description}</p>
                          </div>
                          <p className="mt-1 break-words pl-0 text-[11px] leading-5 text-stone-500 sm:pl-16">
                            {task.issue_title}
                            {task.assignee_type ? ` · 负责人 ${task.assignee_type}` : ""}
                            {task.due_date ? ` · 计划 ${shortDate(task.due_date)}前` : ""}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <footer className="bg-orange-50 px-5 py-5 text-center sm:px-8">
                  <p className="text-sm font-semibold text-orange-900">不记谁输谁赢，只记事情办到哪一步。</p>
                  <p className="mt-1 text-[11px] tracking-wide text-orange-800/70">议见，直到谈拢。 · 小议依据公开进度整理</p>
                </footer>
              </article>
            </section>

            <section className="no-print mt-6" data-testid="community-heroes">
              <h2 className="text-sm font-medium">社区达人</h2>
              <p className="mt-1 text-xs text-stone-500">参与度高、愿意提出具体方案的邻居。</p>
              {story.heroes.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-dashed border-orange-200 bg-white/70 p-4 text-sm text-stone-500">
                  还没有社区达人。第一场议事结束后，这里会记住第一个愿意多说一句的人。
                </p>
              ) : (
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {story.heroes.map((hero, index) => (
                    <li key={hero.id}>
                      <button
                        type="button"
                        data-testid={`community-hero-${hero.id}`}
                        onClick={() => setSelectedHeroId(hero.id)}
                        className="flex min-h-28 w-full items-center gap-3 rounded-2xl border border-orange-100 bg-white/95 p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-md"
                      >
                        <div className="shrink-0">
                          <AvatarFigure avatar={avatarFromSeed(hero.id)} size={48} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {hero.display_name}
                            {index === 0 && (
                              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">
                                最活跃
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-stone-500">
                            发言 {hero.messages} 条 · 立场卡 {hero.proposals} 份
                          </p>
                          <span className="mt-2 flex flex-wrap gap-1">
                            {hero.tags.slice(0, 2).map((tag) => (
                              <span key={tag} className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] text-teal-800">【{tag}】</span>
                            ))}
                          </span>
                        </div>
                        <span className="shrink-0 text-xs text-orange-700">高光时刻 →</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="no-print mt-6" data-testid="community-memories">
              <h2 className="text-sm font-medium">社区大事记</h2>
              <p className="mt-1 text-xs text-stone-500">每次结案后，小议会留下一段话，不评功过，只记住我们一起走过。</p>
              {story.memories.length === 0 ? (
                <div className="mt-3 rounded-2xl border border-dashed border-orange-200 bg-white/70 p-5 text-sm leading-6 text-stone-500">
                  这里还很安静。等第一件大事谈拢，社区大事记就会写下第一行。
                  <Link href="/" className="ml-1 font-medium text-orange-700 underline underline-offset-2">
                    去发起第一次议事 →
                  </Link>
                </div>
              ) : (
                <ul className="mt-3 space-y-3">
                  {story.memories.map((memory) => (
                    <li key={memory.issue_id} className="rounded-2xl border border-rose-100 bg-white/95 p-5 shadow-sm">
                      <p className="text-xs text-rose-700">{memory.title}</p>
                      <p className="mt-2 text-sm leading-7 text-stone-800">{memory.poem}</p>
                      {memory.closing && <p className="mt-2 text-xs text-stone-500">{memory.closing}</p>}
                      <Link
                        href={`/issue/${memory.issue_id}/minutes`}
                        className="mt-2 inline-block text-xs text-orange-700 underline underline-offset-2"
                      >
                        读纪要与《社区调停手记》 →
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <CommunityMilestoneWall />
          </>
        )}
      </main>

      {viewer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`查看图片：${viewer.name}`}
          className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setViewer(null)}
        >
          <button
            type="button"
            aria-label="关闭图片"
            onClick={() => setViewer(null)}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-2xl text-white"
          >
            ×
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={viewer.url}
            alt={viewer.name}
            className="max-h-full max-w-full rounded-xl object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}

      {selectedHero && (
        <div className="no-print fixed inset-0 z-[70] flex items-end justify-center bg-stone-950/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={() => setSelectedHeroId(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="hero-moments-title"
            data-testid="hero-moments"
            className="max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-t-[1.75rem] border border-orange-200 bg-[#fffaf2] p-5 shadow-2xl sm:rounded-[1.75rem] sm:p-7"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <AvatarFigure avatar={avatarFromSeed(selectedHero.id)} size={56} />
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.2em] text-orange-700">社区达人 · 高光时刻</p>
                  <h2 id="hero-moments-title" className="mt-1 text-xl font-semibold">{selectedHero.display_name}</h2>
                  <p className="mt-0.5 text-xs text-stone-500">公开发言 {selectedHero.messages} 条 · 立场卡 {selectedHero.proposals} 份</p>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedHeroId(null)} className="min-h-11 min-w-11 rounded-full border border-stone-200 bg-white text-sm text-stone-500" aria-label="关闭达人详情">×</button>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {selectedHero.tags.map((tag) => (
                <span key={tag} className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800">【{tag}】</span>
              ))}
            </div>

            <section className="mt-6">
              <h3 className="font-serif text-lg font-semibold text-stone-900">高光语录</h3>
              <p className="mt-1 text-xs text-stone-500">从本人真实公开发言与已发布立场卡中选出，可回到原议题核对。</p>
              {selectedHero.highlights.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-orange-200 p-4 text-sm text-stone-500">还没有足够具体的公开语录。</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {selectedHero.highlights.map((quote) => (
                    <blockquote key={`${quote.source_type}-${quote.source_id}`} className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                      <p className="font-serif text-[15px] leading-7 text-stone-800">“{quote.text}”</p>
                      <footer className="mt-2 text-xs text-stone-500">
                        {quote.source_type === "position_card" ? "已发布立场卡" : "议见厅公开发言"} · {quote.issue_title}
                        <Link href={`/issue/${quote.issue_id}/room`} className="ml-2 text-orange-700 underline underline-offset-2">回到原记录</Link>
                      </footer>
                    </blockquote>
                  ))}
                </div>
              )}
            </section>

            <section className="mt-6">
              <h3 className="font-serif text-lg font-semibold text-stone-900">被采纳的妥协方案</h3>
              <p className="mt-1 text-xs text-stone-500">只展示阈值审计确认实际应用、且能追溯到本人立场卡条件的方案。</p>
              {selectedHero.adopted_contributions.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/40 p-4 text-sm leading-6 text-stone-500">
                  暂无“实际采用”的方案记录。提出过方案不等于被采纳，这里不替居民记一份没有发生的功劳。
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {selectedHero.adopted_contributions.map((item) => (
                    <li key={`${item.bundle_id}-${item.position_card_id}-${item.condition}`} className="rounded-xl border border-teal-200 bg-teal-50/60 p-4">
                      <p className="text-xs font-medium text-teal-800">{item.bundle_label} · {item.issue_title}</p>
                      <p className="mt-1 text-sm leading-6 text-stone-800">{item.condition}</p>
                      <Link href={`/issue/${item.issue_id}/minutes`} className="mt-2 inline-block text-xs text-teal-800 underline underline-offset-2">查看结案纪要</Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <p className="mt-6 border-t border-orange-100 pt-4 text-[10px] leading-5 text-stone-400">
              标签由公开行为自动整理：首位表达、数据依据、公开让步和实际采用。它们不代表居民排名，也不用于评价谁的观点更正确。
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
