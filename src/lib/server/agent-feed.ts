import type { createAdminClient } from "@/lib/supabase/admin";
import {
  makeActionCard,
  sortActionCards,
  type ActionCard,
  type ActionCardEvidence,
} from "@/lib/agent-router";
import { loadFidelityLedger, loadOverdueTasks } from "@/lib/server/fidelity-store";
import { summarizeLedger, overdueLevel, overdueLabel, buildFidelityNudge, FALLBACK_ISSUE_TITLE } from "@/lib/fidelity-ledger";
import { resolveFidelityIssueTitle } from "@/lib/server/fidelity-nudge";
import { recordOverdueFlow } from "@/lib/server/handoff-flow";
import { listPrecedents } from "@/lib/server/precedent-store";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { getLifecycleState, LIFECYCLE_LABEL } from "@/lib/issue-lifecycle";
import { buildStepDownLine, detectPersonalStruggle } from "@/lib/behavior-intel";
import type { PrecedentRecord } from "@/lib/precedent";
import { loadRelayCards } from "@/lib/server/redline-relay";

type Admin = ReturnType<typeof createAdminClient>;

const ACTIVE_STAGES = ["DRAFT", "FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "PAUSED", "PAUSED_REPORT"];

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asText(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/** 当前社区议题（沿用 issue_community 审计映射，与「议见厅」保持一致；无社区时返回空，绝不返回全站） */
async function loadScopedIssues(admin: Admin, communityId: string | null) {
  if (!communityId) return [];
  const { data } = await admin
    .from("issues")
    .select("id, title, template_type, current_stage, created_at, updated_at, closed_at")
    .order("updated_at", { ascending: false })
    .limit(500);
  const rows = data ?? [];
  const map = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  return rows.filter((row) => resolveIssueCommunity(row.id as string, map) === communityId);
}

function keywordScore(query: string, text: string): number {
  const clean = (value: string) => value.toLowerCase().replace(/[\s，。！？、,.!?：:；;"'“”‘’（）()【】\[\]…—\-~]/g, "");
  const q = clean(query);
  const t = clean(text);
  if (!q || !t) return 0;
  const grams = new Set<string>();
  for (let i = 0; i < q.length - 1; i += 1) grams.add(q.slice(i, i + 2));
  if (grams.size === 0) return 0;
  let hits = 0;
  for (const gram of grams) if (t.includes(gram)) hits += 1;
  return hits;
}

/* ------------------------------------------------------------------ */
/* 居民端：个人会话里的主动卡片（待表态 / 待确认 / 履约承诺）            */
/* ------------------------------------------------------------------ */

export async function loadResidentCards(
  admin: Admin,
  userId: string,
  communityId: string | null
): Promise<ActionCard[]> {
  const cards: ActionCard[] = [];
  const { data: membershipRows } = await admin
    .from("issue_members")
    .select("issue_id")
    .eq("user_id", userId)
    .limit(200);
  const issueIds = [...new Set((membershipRows ?? []).map((row) => row.issue_id as string))];
  const scoped = await loadScopedIssues(admin, communityId);
  const myIssues = scoped.filter((issue) => issueIds.includes(issue.id as string));

  if (myIssues.length > 0) {
    const myIssueIds = myIssues.map((issue) => issue.id as string);
    const [{ data: publishedRows }, { data: consensusRows }] = await Promise.all([
      admin
        .from("position_cards")
        .select("issue_id")
        .eq("user_id", userId)
        .eq("status", "published")
        .in("issue_id", myIssueIds),
      admin
        .from("consensus_cards")
        .select("issue_id, status")
        .in("issue_id", myIssueIds)
        .eq("status", "draft"),
    ]);
    const publishedSet = new Set((publishedRows ?? []).map((row) => row.issue_id as string));

    for (const issue of myIssues) {
      if (issue.current_stage === "POSITIONING" && !publishedSet.has(issue.id as string)) {
        cards.push(
          makeActionCard({
            id: `stance-${issue.id}`,
            agent: "xiaoyi",
            kind: "status",
            tone: "action",
            title: `待你表态：${asText(issue.title, "未命名议题")}`,
            detail: "大家已经在亮立场了。不想写长篇，也可以先选一个态度或让小议帮你组织成立场卡（草稿仍需你确认）。",
            basis: `议题处于 ${issue.current_stage} 阶段，你还没有发布立场卡`,
            requires_confirmation: false,
            primary: { label: "去议题群表态", href: `/messages?c=${issue.id}` },
          })
        );
      }
    }

    const draftIssueIds = [...new Set((consensusRows ?? []).map((row) => row.issue_id as string))];
    for (const issueId of draftIssueIds.slice(0, 3)) {
      const issue = myIssues.find((item) => item.id === issueId);
      cards.push(
        makeActionCard({
          id: `confirm-consensus-${issueId}`,
          agent: "xiaoyi",
          kind: "confirm",
          tone: "confirm",
          title: `谈拢卡待你逐项确认：${asText(issue?.title, "未命名议题")}`,
          detail: "谈拢卡不会自动生效。小议只负责整理草稿，是否同意、少数意见是否完整，都要由你亲自确认。",
          basis: `议题「${asText(issue?.title, "未命名议题")}」的谈拢卡状态为 draft，尚未逐项确认`,
          requires_confirmation: true,
          confirm_label: "去逐项确认",
          primary: { label: "去逐项确认", href: `/messages?c=${issueId}` },
        })
      );
    }
  }

  // 我的履约承诺
  const commitments = await loadFidelityLedger(admin, userId, communityId);
  if (commitments.length > 0) {
    const snapshot = summarizeLedger(userId, commitments);
    if (snapshot.overdue_list.length > 0) {
      const first = snapshot.overdue_list[0];
      cards.push(
        makeActionCard({
          id: `my-overdue-${first.id}`,
          agent: "fidelity",
          kind: "fidelity",
          tone: "urgent",
          title: `你有 ${snapshot.overdue_list.length} 项承诺已逾期`,
          detail: `例如「${first.description}」${first.issue_title ? `（${first.issue_title}）` : ""}。逾期只做提醒，不扣分；如果遇到困难，可以在议见厅说明情况并重新约定时间。`,
          basis: `履约台账：承诺项「${first.description}」${first.issue_title ? `（${first.issue_title}）` : ""}已逾期`,
          requires_confirmation: false,
          primary: { label: "查看我的承诺", href: "/messages?c=companion&tool=fidelity" },
        })
      );
    } else if (snapshot.upcoming.length > 0) {
      const next = snapshot.upcoming[0];
      cards.push(
        makeActionCard({
          id: `my-upcoming-${next.id}`,
          agent: "fidelity",
          kind: "fidelity",
          tone: "info",
          title: `近期承诺：${next.description}`,
          detail: `当前兑现率 ${snapshot.on_time_rate}%。${next.due_date ? `截止 ${next.due_date.slice(0, 10)}。` : ""}完成情况由你或主持人更新，不采用惩罚性评分。`,
          basis: `履约台账：承诺项「${next.description}」${next.due_date ? `截止 ${next.due_date.slice(0, 10)}` : "近期到期"}`,
          requires_confirmation: false,
          primary: { label: "查看我的承诺", href: "/messages?c=companion&tool=fidelity" },
        })
      );
    }
  }

  return sortActionCards(cards).slice(0, 6);
}

/* ------------------------------------------------------------------ */
/* 管理端：主任智能体的今日行动卡片                                     */
/* ------------------------------------------------------------------ */

async function loadSilentIssues(admin: Admin, communityId: string | null) {
  const scoped = await loadScopedIssues(admin, communityId);
  const active = scoped.filter((issue) => ACTIVE_STAGES.includes(issue.current_stage as string));
  if (active.length === 0) return [];
  const ids = active.map((issue) => issue.id as string);
  const { data: messageRows } = await admin
    .from("room_messages")
    .select("issue_id, created_at")
    .in("issue_id", ids)
    .order("created_at", { ascending: false })
    .limit(2000);
  const lastAt = new Map<string, string>();
  for (const row of messageRows ?? []) {
    if (!lastAt.has(row.issue_id as string)) lastAt.set(row.issue_id as string, row.created_at as string);
  }
  const now = new Date();
  return active
    .map((issue) => {
      const last = lastAt.get(issue.id as string) ?? (issue.updated_at as string | null) ?? (issue.created_at as string);
      const hours = Math.max(0, Math.round((now.getTime() - new Date(last).getTime()) / 3600000));
      const lifecycle = getLifecycleState({
        id: issue.id as string,
        current_stage: issue.current_stage as string,
        last_activity_at: last,
        closed_at: (issue.closed_at as string | null) ?? null,
        now,
      });
      return {
        id: issue.id as string,
        title: asText(issue.title, "未命名议题"),
        hours,
        lifecycle,
      };
    })
    .filter((item) => item.hours >= 72)
    .sort((a, b) => b.hours - a.hours);
}

function buildSilentLine(title: string, hours: number): string {
  const days = Math.round(hours / 24);
  return `这个议题「${title}」安静了约 ${days >= 1 ? `${days} 天` : `${hours} 小时`}。${buildStepDownLine("long_silence")}`;
}

export async function loadDirectorCards(admin: Admin, communityId: string | null): Promise<ActionCard[]> {
  const cards: ActionCard[] = [];
  const cid = communityId ?? "";

  // 1) 逾期履约红色督办卡 + 催办话术
  const [{ overdue }, precedents, silentIssues] = await Promise.all([
    loadOverdueTasks(admin, cid),
    cid ? listPrecedents(admin, cid, { status: "pending", limit: 30 }) : Promise.resolve([] as PrecedentRecord[]),
    loadSilentIssues(admin, communityId),
  ]);

  const overdueTop = overdue.slice(0, 5);
  const overdueTitles = await Promise.all(
    overdueTop.map((row) =>
      resolveFidelityIssueTitle(admin, { issueId: row.issue_id, issueTitle: row.issue_title })
    )
  );
  for (const [index, row] of overdueTop.entries()) {
    const level = overdueLevel(row.days_overdue);
    const label = overdueLabel(level);
    const issueTitle = overdueTitles[index] ?? FALLBACK_ISSUE_TITLE;
    const draft = buildFidelityNudge({
      issueTitle,
      description: row.description,
      daysOverdue: row.days_overdue,
      assigneeLabel: row.assignee_label,
    });
    cards.push(
      makeActionCard({
        id: `overdue-${row.id}`,
        agent: "fidelity",
        kind: "nudge",
        tone: "urgent",
        title: `逾期 ${row.days_overdue} 天 · ${row.description || "承诺项"}`,
        detail: `议题「${issueTitle}」的承诺项已逾期（${label}）。催办话术已起草，确认后才会以小议身份发出。`,
        basis: `履约台账：议题「${issueTitle}」的承诺项「${row.description || "承诺项"}」已逾期 ${row.days_overdue} 天`,
        requires_confirmation: true,
        confirm_label: "确认发送催办",
        primary: {
          label: "确认发送催办",
          action: "confirm_nudge",
          payload: { issue_id: row.issue_id, task_id: row.id, body: draft, source: "fidelity" },
        },
        secondary: { label: "查看议题", href: `/messages?c=${row.issue_id}` },
        meta: {
          nudge_draft: draft,
          level,
          label,
          days_overdue: row.days_overdue,
          assignee_label: row.assignee_label,
          issue_title: issueTitle,
        },
      })
    );
    if (cid && row.issue_id) {
      await recordOverdueFlow(admin, {
        communityId: cid,
        issueId: row.issue_id,
        taskId: row.id,
        description: row.description || "承诺项",
        daysOverdue: row.days_overdue,
        issueTitle,
        nudgeBody: draft,
        source: "fidelity",
      });
    }
  }

  // 2) 静默议题：小议温和提醒（确认卡）
  for (const item of silentIssues.slice(0, 3)) {
    cards.push(
      makeActionCard({
        id: `silent-${item.id}`,
        agent: "director",
        kind: "nudge",
        tone: "review",
        title: `「${item.title}」已安静约 ${item.hours} 小时`,
        detail: `生命周期：${LIFECYCLE_LABEL[item.lifecycle]}。可以由小议发一条温和提醒，不替任何人表态。`,
        basis: `议题「${item.title}」最近一次发言在约 ${item.hours} 小时前（超过 72 小时无新增有效信息）`,
        requires_confirmation: true,
        confirm_label: "让小议温和提醒",
        primary: {
          label: "让小议温和提醒",
          action: "confirm_nudge",
          payload: {
            issue_id: item.id,
            body: buildSilentLine(item.title, item.hours),
            source: "director",
          },
        },
        secondary: { label: "查看议题", href: `/messages?c=${item.id}` },
        meta: { hours: item.hours, lifecycle: item.lifecycle },
      })
    );
  }

  // 3) 红线拦截判例（待核实）→ 合规证据智能体
  const redlines = precedents.filter((item) => item.trigger === "redline");
  for (const item of redlines.slice(0, 3)) {
    cards.push(
      makeActionCard({
        id: `redline-${item.id}`,
        agent: "compliance",
        kind: "compliance",
        tone: "urgent",
        title: `红线拦截待核实：${item.title}`,
        detail: `卡点：${item.stuck_points.slice(0, 3).join("；") || "程序未补齐"}。AI 只提示风险，是否生效请以住建/司法等正式审查为准。`,
        basis: `合规判例「${item.title}」触发红线拦截，状态待人工核实`,
        requires_confirmation: true,
        confirm_label: "去核实红线判例",
        primary: { label: "去核实", href: "/console/precedents" },
        secondary: { label: "查看来源议题", href: `/messages?c=${item.source_issue_id}` },
        meta: { precedent_id: item.id, source_issue_id: item.source_issue_id },
      })
    );
  }

  // 4) 待核实判例 → 知识判例智能体
  const pendingPrecedents = precedents.filter((item) => item.trigger !== "redline");
  if (pendingPrecedents.length > 0) {
    cards.push(
      makeActionCard({
        id: "precedents-pending",
        agent: "knowledge",
        kind: "review",
        tone: "review",
        title: `有 ${pendingPrecedents.length} 条新判例待人工核实`,
        detail: "AI 沉淀的判例只是草稿，居委会核实来源后才会成为正式判例，供小议在下次梳理分歧时引用。",
        basis: `${pendingPrecedents.length} 条新判例处于待核实状态，核实后才可作为正式依据`,
        requires_confirmation: true,
        confirm_label: "去核实判例",
        primary: { label: "去核实判例", href: "/console/precedents" },
      })
    );
  }

  // 5) 知识库待审核条目
  if (cid) {
    const { count: pendingKb } = await admin
      .from("kb_entries")
      .select("id", { count: "exact", head: true })
      .eq("approved", false)
      .eq("community_id", cid);
    if ((pendingKb ?? 0) > 0) {
      cards.push(
        makeActionCard({
          id: "kb-pending",
          agent: "knowledge",
          kind: "review",
          tone: "review",
          title: `有 ${pendingKb} 条新知识待审核`,
          detail: "知识层收进了能力层，但未经人工核实的条目不会被小议当作正式依据引用。",
          basis: `${pendingKb} 条知识条目 approved=false，等待人工审核`,
          requires_confirmation: true,
          confirm_label: "去审核知识",
          primary: { label: "去审核", href: "/console/admin?tab=kb" },
        })
      );
    }
  }

  // 6) 待逐项确认的谈拢卡
  const scoped = await loadScopedIssues(admin, communityId);
  const activeIds = scoped
    .filter((issue) => ACTIVE_STAGES.includes(issue.current_stage as string))
    .map((issue) => issue.id as string);
  if (activeIds.length > 0) {
    const { data: drafts } = await admin
      .from("consensus_cards")
      .select("issue_id")
      .in("issue_id", activeIds)
      .eq("status", "draft");
    const draftIssueIds = [...new Set((drafts ?? []).map((row) => row.issue_id as string))];
    if (draftIssueIds.length > 0) {
      cards.push(
        makeActionCard({
          id: "consensus-pending",
          agent: "director",
          kind: "confirm",
          tone: "confirm",
          title: `有 ${draftIssueIds.length} 张谈拢卡等待逐项确认`,
          detail: "相关方还没走完确认流程，拖久了容易反复。确认卡必须由相关方本人逐项点确认，AI 不代签。",
          basis: `${draftIssueIds.length} 张谈拢卡状态为 draft，相关方尚未逐项确认`,
          requires_confirmation: true,
          confirm_label: "去跟进确认",
          primary: { label: "去跟进确认", href: "/console/admin?tab=issues" },
        })
      );
    }
  }

  // 7) 第七十二阶段：红线协同接力的主任台行动卡（只来自真实接力日志）
  cards.push(...(await loadRelayCards(admin, communityId)));

  return sortActionCards(cards).slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* 对话回复：居民端议小伴                                                 */
/* ------------------------------------------------------------------ */

export interface AgentReply {
  agent: ActionCard["agent"];
  text: string;
  cards: ActionCard[];
  suggestions: string[];
}

interface KbRow {
  id: string;
  layer: "normative" | "case" | "procedural";
  title: string;
  content: string;
  source_ref: string;
}

const LAYER_LABEL: Record<string, string> = { normative: "规范层", case: "案例层", procedural: "程序层" };

async function searchKb(admin: Admin, communityId: string | null, query: string) {
  const { data } = await admin
    .from("kb_entries")
    .select("id, layer, title, content, source_ref, community_id")
    .eq("approved", true)
    .order("created_at", { ascending: false })
    .limit(120);
  const rows = ((data ?? []) as Array<KbRow & { community_id: string | null }>).filter(
    (row) => row.community_id == null || row.community_id === communityId
  );
  return rows
    .map((row) => ({ row, score: keywordScore(query, `${row.title} ${row.content}`) }))
    .filter((item) => item.score >= 2)
    .sort((a, b) => b.score - a.score || (a.row.community_id ? -1 : 1))
    .slice(0, 3)
    .map((item) => item.row);
}

async function searchPrecedents(admin: Admin, communityId: string | null, query: string) {
  if (!communityId) return [];
  const list = await listPrecedents(admin, communityId, { status: "verified", limit: 60 });
  return list
    .map((item) => ({
      item,
      score: keywordScore(query, `${item.title} ${item.scenario} ${item.stuck_points.join(" ")} ${item.compromise.join(" ")}`),
    }))
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((entry) => entry.item);
}

export async function buildResidentReply(
  admin: Admin,
  input: { userId: string; communityId: string | null; message: string; routeAgent: ActionCard["agent"]; routeLabel: string | null; scene: string }
): Promise<AgentReply> {
  const { communityId } = input;
  const message = input.message.trim();

  if (input.routeAgent === "knowledge") {
    const isPrecedent = input.routeLabel === "案例/判例";
    if (isPrecedent) {
      const precedents = await searchPrecedents(admin, communityId, message);
      if (precedents.length === 0) {
        return {
          agent: "knowledge",
          text: "本小区还没有检索到已核实的相似判例。我不会编造案例；可以先由居委会把相关结案沉淀成判例，或直接去议见厅听大家的真实关切。",
          cards: [
            makeActionCard({
              id: "precedent-empty",
              agent: "knowledge",
              kind: "precedent",
              tone: "calm",
              title: "未找到可溯源判例，建议人工核实",
              detail: "判例必须来自本小区已核实的真实记录；未找到时，小议只提示人工核实，不拼凑相似故事。",
              requires_confirmation: false,
              primary: { label: "去社区大群看看", href: "/messages?c=community" },
            }),
          ],
          suggestions: ["帮我查一下政策依据", "我的承诺履约情况怎么样？", "我不知道怎么开口"],
        };
      }
      const evidence: ActionCardEvidence[] = precedents.map((item) => ({
        label: `${item.title}（卡点：${item.stuck_points[0] ?? "未记录"}）`,
        source_ref: `判例 · 来源议题「${item.source_issue_title}」`,
        layer: "case",
      }));
      return {
        agent: "knowledge",
        text: `找到 ${precedents.length} 条本小区已核实判例，看看别人当时卡在哪、靠什么条件谈拢。`,
        cards: [
          makeActionCard({
            id: "precedent-result",
            agent: "knowledge",
            kind: "precedent",
            tone: "info",
            title: "本小区已核实判例",
            detail: precedents
              .map((item, index) => `${index + 1}. ${item.title}｜可借鉴：${item.compromise[0] ?? "先补事实再谈方案"}`)
              .join("\n"),
            requires_confirmation: false,
            evidence,
          }),
        ],
        suggestions: ["帮我查一下政策依据", "这些判例的程序有哪些？"],
      };
    }

    const rows = await searchKb(admin, communityId, message);
    if (rows.length === 0) {
      return {
        agent: "knowledge",
        text: "我在规范层、案例层和程序层都没有找到可溯源的依据。未找到可溯源依据，建议人工核实——我不会编造政策条文或案例。",
        cards: [
          makeActionCard({
            id: "kb-empty",
            agent: "knowledge",
            kind: "kb_answer",
            tone: "calm",
            title: "未找到可溯源依据，建议人工核实",
            detail: "可以换一个更具体的关键词（例如“维修基金”“加装电梯”“双过半”），或请居委会在后台补充对应条目。",
            requires_confirmation: false,
          }),
        ],
        suggestions: ["看一个本小区判例", "加装电梯需要什么程序？", "我不知道怎么开口"],
      };
    }
    const evidence: ActionCardEvidence[] = rows.map((row) => ({
      label: `${row.title}：${row.content.slice(0, 64)}${row.content.length > 64 ? "…" : ""}`,
      source_ref: row.source_ref,
      layer: row.layer,
    }));
    return {
      agent: "knowledge",
      text: `找到 ${rows.length} 条可溯源依据，来自${[...new Set(rows.map((row) => LAYER_LABEL[row.layer]))].join(" / ")}。每一条都附了来源，点开就能核对原文。`,
      cards: [
        makeActionCard({
          id: "kb-result",
          agent: "knowledge",
          kind: "kb_answer",
          tone: "info",
          title: "跨层召回结果",
          detail: "以下依据按相关性排序；如果和本小区实际不符，请以居委会核实后的正式条文为准。",
          requires_confirmation: false,
          evidence,
        }),
      ],
      suggestions: ["看一个本小区判例", "帮我查履约情况", "我不知道怎么开口"],
    };
  }

  if (input.routeAgent === "fidelity") {
    const commitments = await loadFidelityLedger(admin, input.userId, communityId);
    const snapshot = summarizeLedger(input.userId, commitments);
    if (snapshot.total === 0) {
      return {
        agent: "fidelity",
        text: "你目前还没有被派发的承诺项。等有任务派给你，我会在这里提醒截止时间；逾期也只提醒，不做惩罚性评分。",
        cards: [],
        suggestions: ["帮我查政策依据", "我不知道怎么开口"],
      };
    }
    return {
      agent: "fidelity",
      text: `你的兑现率是 ${snapshot.on_time_rate}%：已完成 ${snapshot.done} 项，进行中 ${snapshot.pending} 项${snapshot.overdue > 0 ? `，逾期 ${snapshot.overdue} 项` : ""}。`,
      cards: [
        makeActionCard({
          id: "fidelity-self",
          agent: "fidelity",
          kind: "fidelity",
          tone: snapshot.overdue > 0 ? "urgent" : "info",
          title: "我的履约信用摘要",
          detail:
            snapshot.overdue_list.length > 0
              ? `需要留意：${snapshot.overdue_list.slice(0, 2).map((item) => item.description).join("；")}。逾期只做提醒，有困难可以直接在议见厅说明。`
              : snapshot.upcoming.length > 0
                ? `近期承诺：${snapshot.upcoming.slice(0, 2).map((item) => item.description).join("；")}。`
                : "目前没有待履行的承诺，保持得不错。",
          requires_confirmation: false,
          primary: { label: "查看我的承诺台账", href: "/messages?c=companion&tool=fidelity" },
        }),
      ],
      suggestions: ["帮我查政策依据", "看一个本小区判例"],
    };
  }

  if (input.routeAgent === "compliance") {
    return {
      agent: "compliance",
      text: "合规证据智能体会帮你核对程序红线：维修基金是否用于公共区域、参与业主是否双过半、万元以上采买是否有多方比价、会议与签字是否留痕。它只提示风险，不替代正式审查。",
      cards: [
        makeActionCard({
          id: "compliance-guide",
          agent: "compliance",
          kind: "compliance",
          tone: "info",
          title: "合规自查四步",
          detail:
            "1. 维修基金只能用于共用部位与共用设施；2. 公共维修/公共资金议题需业主参与双过半；3. 预算 1 万元以上至少 2 家书面报价；4. 导出纪要前核对证据链指纹。",
          requires_confirmation: false,
          primary: { label: "去社区大群看看", href: "/messages?c=community" },
        }),
      ],
      suggestions: ["帮我查政策依据", "我的履约情况怎么样？"],
    };
  }

  if (input.routeAgent === "xiaoyi") {
    return {
      agent: "xiaoyi",
      text: `如果群里出现重复争论、情绪升级、偏题或沉默过久，我会先给你一句台阶话术，确认后才会在议题里发出。${buildStepDownLine("repeat_loop")}`,
      cards: [
        makeActionCard({
          id: "host-stepdown",
          agent: "xiaoyi",
          kind: "stepdown",
          tone: "review",
          title: "小议的台阶话术（待确认）",
          detail: buildStepDownLine("repeat_loop"),
          requires_confirmation: true,
          confirm_label: "去议见厅让小议说",
          primary: { label: "去议见厅", href: "/messages" },
        }),
      ],
      suggestions: ["我不知道怎么开口", "帮我查政策依据", "看一个本小区判例"],
    };
  }

  // companion / 默认
  const whisper = detectPersonalStruggle(message, [message]);
  if (whisper) {
    return {
      agent: "companion",
      text: whisper.whisper,
      cards: [
        makeActionCard({
          id: `whisper-${whisper.kind}`,
          agent: "companion",
          kind: "template",
          tone: "info",
          title: whisper.title,
          detail: whisper.templates.map((item, index) => `${index + 1}. ${item}`).join("\n"),
          requires_confirmation: true,
          confirm_label: "用第一个模板改写",
          meta: { templates: whisper.templates, struggle: whisper.kind },
        }),
      ],
      suggestions: ["帮我查政策依据", "看一个本小区判例", "我的承诺履约情况怎么样？"],
    };
  }

  return {
    agent: "companion",
    text: "我在，只对你一个人说话。你可以直接告诉我：不知道怎么开口、被人怼了、想查依据、想看看本小区判例或履约情况。我给你的话术都不会自动发出去。",
    cards: [],
    suggestions: ["我不知道怎么开口", "帮我查政策依据", "看一个本小区判例", "我的履约情况怎么样？", "我是不是被怼了要怎么说"],
  };
}

/* ------------------------------------------------------------------ */
/* 对话回复：管理端主任智能体                                             */
/* ------------------------------------------------------------------ */

export async function buildManagementReply(
  cards: ActionCard[],
  input: { message: string; routeAgent: ActionCard["agent"]; scene: string; emptyCommunity?: boolean }
): Promise<AgentReply> {
  const byAgent = cards.filter((card) => card.agent === input.routeAgent);
  const scene = input.scene;
  const suggestions = ["今天有什么要处理的？", "哪些议题静默了？", "有逾期履约吗？", "有红线或待核实的吗？"];

  // 第七十阶段：空社区只显示空社区引导，不显示任何别的小区数据
  if (input.emptyCommunity) {
    return {
      agent: "director",
      text: "本小区还没有数据，先建立社区信息 / 发起第一个议题。",
      cards: [],
      suggestions: ["去建立社区信息", "去发起第一个议题"],
    };
  }

  if (scene === "console_overdue" || input.routeAgent === "fidelity") {
    const overdue = cards.filter((card) => card.id.startsWith("overdue-"));
    return {
      agent: "fidelity",
      text:
        overdue.length > 0
          ? `我筛出 ${overdue.length} 项逾期履约，已经生成红色督办卡和催办话术。催办话术会先共情再给期限，确认后才会以小议身份发出。`
          : "目前没有逾期未完成的履约承诺。",
      cards: overdue.slice(0, 4),
      suggestions,
    };
  }

  if (scene === "console_silent" || (input.routeAgent === "director" && scene !== "console_triage")) {
    const silent = cards.filter((card) => card.id.startsWith("silent-"));
    return {
      agent: "director",
      text:
        silent.length > 0
          ? `有 ${silent.length} 个议题超过 72 小时没动静。我可以让“小议”发一条温和的台阶提醒，不点名、不催表态；是否需要发出由您确认。`
          : "目前没有超过 72 小时静默的进行中议题。",
      cards: silent.slice(0, 4),
      suggestions,
    };
  }

  if (scene === "console_redline" || input.routeAgent === "compliance") {
    const redlines = cards.filter((card) => card.agent === "compliance");
    return {
      agent: "compliance",
      text:
        redlines.length > 0
          ? `有 ${redlines.length} 条红线拦截记录待核实。它们只是程序风险提示，是否生效请以住建/司法等正式审查为准。`
          : "目前没有待核实的红线拦截记录。",
      cards: redlines.slice(0, 4),
      suggestions,
    };
  }

  if (scene === "console_verify" || input.routeAgent === "knowledge") {
    const verify = cards.filter((card) => card.agent === "knowledge");
    return {
      agent: "knowledge",
      text:
        verify.length > 0
          ? `有 ${verify.length} 项知识/判例待人工核实。核实前它们不会被小议当作正式依据引用。`
          : "知识库与判例库暂时没有待核实的条目。",
      cards: verify.slice(0, 4),
      suggestions,
    };
  }

  // console_triage 默认：今天行动卡片总览
  return {
    agent: "director",
    text:
      cards.length > 0
        ? `今天为您整理了 ${cards.length} 张行动卡：逾期督办、静默议题、红线/待核实与谈拢卡确认都在这了。点击确认前，我不会替您执行任何处置。`
        : "今天社区运行平稳，没有需要您立即处理的行动卡。",
    cards: cards.slice(0, 5),
    suggestions,
  };
}
