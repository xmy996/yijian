"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { Issue, RoomMessage } from "@/lib/types/db";
import { ISSUE_STAGES } from "@/lib/stage-machine";
import { stageGuide } from "@/lib/stage-guide";
import { type KbResponse } from "@/lib/kb";
import { AvatarFigure } from "@/components/avatar";
import { InterestMetricsCard } from "@/components/room/interest-metrics-card";
import { CompromiseCard } from "@/components/room/compromise-card";
import { normalizeCompromiseSuggestion } from "@/lib/compromise";
import {
  metricValuesToBoundaries,
  type InterestGap,
  type InterestMetric,
  type InterestMetricValue,
} from "@/lib/interest-metrics";
import { avatarFromSeed, type AvatarConfig } from "@/lib/avatar";
import { CompanionDrawer } from "@/components/room/companion-drawer";
import { XiaoyiFace, XiaoyiMascot, type MascotMood, type MascotState } from "@/components/room/xiaoyi-mascot";
import { Confetti } from "@/components/confetti";
import { heatFromBodies } from "@/lib/sentiment";

/** 未读消息超过该阈值时，议见厅顶部出现「小议帮你划重点」胶囊 */
const SUMMARY_THRESHOLD = 20;

/** 雷区预警：本社区历史相似议题（含上次卡点） */
interface RoomMemory {
  issue_id: string;
  title: string;
  month_label: string;
  blocked_point: string;
  url: string;
}

/** 议题模板 → 议见分身关注领域：用于“小议主动提醒” */
const TEMPLATE_CONCERN_DOMAIN: Record<string, string> = {
  resource_allocation: "车位与资源",
  parking: "车位与资源",
  behavior_norms: "养宠与噪音",
  pet: "养宠与噪音",
  noise: "养宠与噪音",
  public_repair: "公共维修",
  public_funds: "公共资金",
};
import { CitationAnchor, InsufficientEvidence } from "@/components/room/kb-citation";
import {
  BundleBoard,
  DivergenceMapCard,
  PauseReportCard,
  StressTestPanel,
  type BundleRow,
  type PauseReportRow,
  type StressTestPayload,
} from "@/components/room/stage-artifacts";
import { buildFramingSummary, type DivergenceNode } from "@/lib/agents/framing";
import { scopeLabel } from "@/lib/grid";
import { SteppedLoader } from "@/components/room/stepped-loader";
import { HoldToTalkButton } from "@/components/room/hold-to-talk-button";
import { HostMenu } from "@/components/room/host-menu";
import { SharePosterButton } from "@/components/room/share-poster";
import { AiDisclaimer, KbSourceNote, RealtimeBanner } from "@/components/room/trust-notes";
import { useDraftAutosave, clearDraft } from "@/lib/use-draft-autosave";
import { useKeyboardOffset } from "@/lib/use-keyboard-offset";
import { useSpeech } from "@/lib/use-speech";
import { SpeakButton } from "@/components/room/speak-button";
import {
  buildOptimisticMessage,
  settleOptimistic,
  type OutboxState,
} from "@/lib/optimistic";

type PositionDraft = {
  cardId: string;
  position: string;
  reasons: string;
  boundaries: string;
  missing: string[];
  note: string;
};

interface DelegationPayload {
  members: Array<{ user_id: string; display_name: string; stakeholder_type?: string }>;
  active: Array<{
    delegator_id: string;
    delegator_name: string;
    delegate_id: string;
    delegate_name: string;
    scope: string;
    created_at: string | null;
  }>;
  my_delegation: {
    delegate_id: string;
    delegate_name: string;
    scope: string;
    created_at: string | null;
  } | null;
  delegators: Array<{
    delegator_id: string;
    delegator_name: string;
    scope: string;
    created_at: string | null;
  }>;
}

interface DissentResponse {
  memo: {
    title: string;
    summary: string;
    dissenters: Array<{ user_id: string; reason: string }>;
    minority: Array<{ opinion?: string; held_by?: string; reason_not_adopted?: string }>;
    protection_points: string[];
    reconsideration: {
      window_days: number;
      threshold_ratio: number;
      required_votes: number;
      deadline: string | null;
      open: boolean;
    };
  };
  granted: boolean;
  reconsideration: {
    votes: number;
    required: number;
    participant_count: number;
    threshold_ratio: number;
    open: boolean;
    deadline: string | null;
    my_vote: boolean;
    passed: boolean;
  };
}

const LAYER_LABELS: Record<string, string> = {
  normative: "规范层",
  case: "案例层",
  procedural: "程序层",
};

function senderLabel(message: RoomMessage, userId: string | null) {
  const payload = (message.payload ?? {}) as Record<string, unknown>;
  if (payload.author_name === "小议") return "小议";
  if (message.sender_id === userId) return "我";
  const name = payload.author_name;
  return typeof name === "string" ? name : "议题成员";
}

export function RoomClient({ issueId }: { issueId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  // 第二十一阶段：区分“还没确认登录态”和“确认是访客”，避免登录用户短暂看到访客遮罩
  const [authReady, setAuthReady] = useState(false);
  const [guestBlocked, setGuestBlocked] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  // 第二十三阶段：历史消息按需加载，首屏只要最近 100 条，手机端不卡顿
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const realtimeQueueRef = useRef<RoomMessage[]>([]);
  const realtimeTimerRef = useRef<number | null>(null);
  const lastSendAtRef = useRef(0);
  const [text, setText] = useState("");
  const [asSystem, setAsSystem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 第二十阶段：乐观更新发件箱（temp id → 发送中 / 失败）
  const [outbox, setOutbox] = useState<Record<string, OutboxState>>({});
  const retryRef = useRef<
    Map<
      string,
      {
        kind: "text" | "stance";
        body?: string;
        messageType?: string;
        stance?: "support" | "oppose" | "abstain";
        onBehalfOf?: string;
      }
    >
  >(new Map());

  const [draftOpen, setDraftOpen] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [draft, setDraft] = useState<PositionDraft | null>(null);

  const [kbOpen, setKbOpen] = useState(false);
  const [kbQuery, setKbQuery] = useState("");
  const [kbLayer, setKbLayer] = useState("");
  const [kbResult, setKbResult] = useState<KbResponse | null>(null);
  const [memories, setMemories] = useState<RoomMemory[]>([]);
  const [memoryHidden, setMemoryHidden] = useState(false);

  // 雷区预警：进厅时比对本社区已结案 / 已休会的议题，只在有相似雷区时提示
  useEffect(() => {
    if (!issueId) return;
    let active = true;
    void fetch(`/api/issues/memory?issue_id=${encodeURIComponent(issueId)}`, { cache: "no-store" })
      .then(async (response) =>
        response.ok ? ((await response.json()) as { memories?: RoomMemory[] }) : null
      )
      .then((payload) => {
        if (active) setMemories(payload?.memories ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [issueId]);

  const [isHost, setIsHost] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const frozen = issue ? issue.current_stage === "PAUSED" || issue.current_stage === "CLOSED" : false;

  const [divergence, setDivergence] = useState<{
    nodes: DivergenceNode[];
    stage_version: number;
  } | null>(null);
  const [pauseReport, setPauseReport] = useState<PauseReportRow | null>(null);
  const [pauseDecision, setPauseDecision] = useState<{
    triggered: boolean;
    trigger_type: string | null;
    reason: string;
  } | null>(null);
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [bundleThreshold, setBundleThreshold] = useState<number | null>(null);
  const [absenteeNote, setAbsenteeNote] = useState<string | null>(null);
  const [stanceStats, setStanceStats] = useState<{ quick: number; deep: number; total: number } | null>(null);
  // 第十八阶段：委托投票（委托 / 代理）
  const [delegationMembers, setDelegationMembers] = useState<DelegationPayload["members"]>([]);
  const [delegations, setDelegations] = useState<DelegationPayload["active"]>([]);
  const [myDelegation, setMyDelegation] = useState<DelegationPayload["my_delegation"]>(null);
  const [delegators, setDelegators] = useState<DelegationPayload["delegators"]>([]);
  const [delegationOpen, setDelegationOpen] = useState(false);
  const [delegateChoice, setDelegateChoice] = useState("");
  const [onBehalfOf, setOnBehalfOf] = useState("");
  // 第十九阶段：异议保护备忘录与复议
  const [dissent, setDissent] = useState<DissentResponse | null>(null);
  const [mutedUsers, setMutedUsers] = useState<string[]>([]);
  const [messageMenuId, setMessageMenuId] = useState<string | null>(null);
  const isMuted = Boolean(userId && mutedUsers.includes(userId));
  const [ownCardId, setOwnCardId] = useState<string | null>(null);
  const [stressOpen, setStressOpen] = useState(false);
  const [stressRaw, setStressRaw] = useState("");
  const [stressResult, setStressResult] = useState<StressTestPayload | null>(null);
  const [bundleNotice, setBundleNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [realtimeStatus, setRealtimeStatus] = useState("CONNECTING");
  const [isMember, setIsMember] = useState(false);
  const [membershipLoaded, setMembershipLoaded] = useState(false);
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [issueScope, setIssueScope] = useState<{ scope: "community" | "building"; buildings: string[] }>({
    scope: "community",
    buildings: [],
  });
  const [scopeBlocked, setScopeBlocked] = useState(false);
  const [joining, setJoining] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [interestMetrics, setInterestMetrics] = useState<InterestMetric[]>([]);
  const [interestValues, setInterestValues] = useState<InterestMetricValue[]>([]);
  const [interestGaps, setInterestGaps] = useState<InterestGap[]>([]);
  const [interestCardCount, setInterestCardCount] = useState(0);
  const [metricsBusy, setMetricsBusy] = useState(false);
  const compromiseBusyRef = useRef(false);
  const [icebreaker, setIcebreaker] = useState<{
    roadmap: { headline: string; deadlock: string; steps: Array<{ action: string; detail: string }>; takeaway: string };
    source: "llm" | "rule_fallback";
    fallback_reason: string | null;
    cases: Array<{ id: string; title: string; source_ref: string }>;
  } | null>(null);
  const [icebreakerLoading, setIcebreakerLoading] = useState(false);
  const [draftSource, setDraftSource] = useState<"llm" | "rule_fallback" | null>(null);
  const [draftFallback, setDraftFallback] = useState<string | null>(null);
  const [bufferHint, setBufferHint] = useState<string | null>(null);
  const [lastPause, setLastPause] = useState<{
    trigger_reason: string;
    reached_consensus: Array<{ condition: string; supported_by: string[] }>;
    unresolved: Array<{ description: string }>;
    missing_info: string | null;
    created_at: string;
  } | null>(null);
  const [stressSource, setStressSource] = useState<"llm" | "rule_fallback" | null>(null);
  const [joinPending, setJoinPending] = useState(false);
  const [draftLoading, setDraftLoading] = useState(false);
  const [kbLoading, setKbLoading] = useState(false);
  const [myStakeholder, setMyStakeholder] = useState<string | null>(null);
  const [officialMap, setOfficialMap] = useState<Record<string, string>>({});
  const [joinRole, setJoinRole] = useState<"resident" | "committee" | "property_management">("resident");
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [announcementText, setAnnouncementText] = useState("");
  const isOfficial = myStakeholder === "committee" || myStakeholder === "property_management";

  // 第十二阶段：头像、小议视觉状态与私域议小伴
  const [avatars, setAvatars] = useState<Record<string, AvatarConfig>>({});
  const [mascotState, setMascotState] = useState<MascotState>("idle");
  const [mascotSpeech, setMascotSpeech] = useState("");
  const [mascotSpeechKey, setMascotSpeechKey] = useState("");
  const [concernDomains, setConcernDomains] = useState<string[]>([]);
  const [companionOpen, setCompanionOpen] = useState(false);
  const [roomMode, setRoomMode] = useState<"simple" | "professional">("simple");
  const [moreOpen, setMoreOpen] = useState(false);
  const [companionStartMode, setCompanionStartMode] = useState<"advise" | "sandbox">("advise");
  // 第三十二阶段：未读计数 + 小议划重点 + 实时火药味氛围
  const [unreadCount, setUnreadCount] = useState(0);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const professionalMode = canManage && roomMode === "professional";
  const inputRef = useRef<HTMLInputElement>(null);
  const hostSeenRef = useRef<string | null>(null);
  const hostInitRef = useRef(false);
  const speakTimerRef = useRef<number | null>(null);
  const autoSpokeRef = useRef<string | null>(null);
  const {
    supported: ttsSupported,
    speakingId,
    speak,
    stop: stopSpeaking,
    autoPlay,
    toggleAutoPlay,
  } = useSpeech();

  // 移动端软键盘上浮 + 输入草稿本地防丢
  const keyboardOffset = useKeyboardOffset();
  const messageDraftKey = `yijian.draft.${issueId}.message`;
  const rawDraftKey = `yijian.draft.${issueId}.raw`;
  useDraftAutosave(messageDraftKey, text, setText);
  useDraftAutosave(rawDraftKey, rawInput, setRawInput);
  // 第二十一阶段：公告与结构化立场卡草稿同样本地留存，刷新后恢复
  useDraftAutosave(`yijian.draft.${issueId}.announcement`, announcementText, setAnnouncementText);

  // 第三十二阶段：从已加载消息实时推导火药味 → 驱动小议表情与议见厅氛围色
  const heat = useMemo(() => heatFromBodies(messages.map((item) => item.body)), [messages]);
  const celebrating = Boolean(
    issue && issue.current_stage === "CLOSED" && (issue as { closure_type?: string }).closure_type === "closed_with_consensus"
  );
  const mascotMood: MascotMood = celebrating
    ? "celebrate"
    : summaryLoading
      ? "summarizing"
      : heat.heat === "hot" && !frozen
        ? "heated"
        : "calm";

  // 情绪氛围写在 body 上：吵架时顶部极弱泛红，结案共识时整页微泛暖绿
  useEffect(() => {
    const body = document.body;
    body.classList.toggle("yj-mood-heated", mascotMood === "heated");
    body.classList.toggle("yj-mood-celebrate", mascotMood === "celebrate");
    return () => {
      body.classList.remove("yj-mood-heated");
      body.classList.remove("yj-mood-celebrate");
    };
  }, [mascotMood]);

  // 未读检测：滚动接近底部时清零；消息到达时若不在底部则累加
  useEffect(() => {
    const measure = () => {
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 140;
      atBottomRef.current = nearBottom;
      setAtBottom(nearBottom);
      if (nearBottom) setUnreadCount(0);
    };
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    measure();
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);

  // 内容渲染后（图片、卡片异步撑开）重新测量一次，避免初次进入长议题时误判为“已读到底”
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 140;
      atBottomRef.current = nearBottom;
      setAtBottom(nearBottom);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages.length]);

  // 划重点入口：实时未读优先；若只是停在长议题中段（存量消息很多），同样给出入口
  const summaryCount =
    unreadCount >= SUMMARY_THRESHOLD
      ? unreadCount
      : !atBottom && messages.length > SUMMARY_THRESHOLD
        ? messages.length
        : 0;

  // 小议划重点：拉取最近上下文生成 3 句话总结，并跳转到最新消息
  async function runSummary() {
    if (summaryLoading) return;
    setSummaryLoading(true);
    setMascotState("thinking");
    try {
      const response = await fetch(`/api/issues/${issueId}/messages/summary`, { cache: "no-store" });
      const payload = (await response.json()) as {
        summary?: string;
        source?: string;
        error?: string;
        ai_unavailable?: boolean;
        ai_message?: string | null;
      };
      if (!response.ok) throw new Error(payload.error ?? "总结生成失败");
      if (payload.ai_unavailable) {
        // 平台/社区 AI 不可用：优雅提示，不白屏；仍展示不编造的兜底统计
        setNotice(payload.ai_message ?? "当前社区未配置有效的 AI 模型，请主持人前往治理台配置自带的 API Key。");
        if (payload.summary) setSummaryText(payload.summary);
        setMascotState("idle");
      } else if (payload.summary) {
        setSummaryText(payload.summary);
        setMascotSpeech(payload.summary);
        setMascotSpeechKey(`summary-${Date.now()}`);
        setMascotState("speaking");
      } else {
        throw new Error("总结生成失败");
      }
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "小议暂时没法划重点，请稍后再试。");
      setMascotState("idle");
    } finally {
      setSummaryLoading(false);
    }
    // 等总结面板渲染完成后再滚动：否则面板撑高页面，滚动会落在距底部十几像素的位置
    window.setTimeout(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
    }, 150);
    setUnreadCount(0);
  }

  // 默认始终极简；只有主持人/居委会显式打开专业模式才恢复完整调解工具
  useEffect(() => {
    if (!canManage) {
      setRoomMode("simple");
      return;
    }
    try {
      if (window.localStorage.getItem("yijian.room-mode") === "professional") {
        setRoomMode("professional");
      }
    } catch {
      // 存储不可用时保持极简
    }
  }, [canManage]);

  function changeRoomMode(next: "simple" | "professional") {
    if (next === "professional" && !canManage) return;
    setRoomMode(next);
    setMoreOpen(false);
    if (next === "simple") {
      setStressOpen(false);
      setAsSystem(false);
    }
    try {
      window.localStorage.setItem("yijian.room-mode", next);
    } catch {
      // 忽略存储失败
    }
  }

  async function nudgeRoom() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/nudge`, { method: "POST" });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "催办失败");
      setNotice("已向议题成员发出温和提醒，大家回到议题后就能接着聊。");
      setReloadTick((tick) => tick + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "催办失败");
    } finally {
      setBusy(false);
    }
  }

  const positionDraftKey = `yijian.draft.${issueId}.position`;
  useEffect(() => {
    try {
      if (draft) window.localStorage.setItem(positionDraftKey, JSON.stringify(draft));
      else window.localStorage.removeItem(positionDraftKey);
    } catch {
      // 忽略隐私模式下的存储失败
    }
  }, [draft, positionDraftKey]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(positionDraftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PositionDraft;
      if (parsed && typeof parsed.position === "string") {
        setDraft(parsed);
        setDraftOpen(true);
        setNotice("已恢复你上次未提交的立场卡草稿，可继续修改或发布。");
      }
    } catch {
      // 草稿损坏时直接丢弃
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionDraftKey]);

  // 小议状态：用户打字=倾听，AI 整理/检索=思考
  useEffect(() => {
    if (draftLoading || kbLoading) {
      setMascotState("thinking");
      return;
    }
    setMascotState((previous) => {
      if (previous === "speaking") return previous;
      return text.trim() ? "listening" : "idle";
    });
  }, [text, draftLoading, kbLoading]);

  // 新的“小议”主持消息到达：展开气泡、播放提示音并轻微震动
  useEffect(() => {
    const hostMessages = messages.filter((message) => {
      const payload = (message.payload ?? {}) as Record<string, unknown>;
      return payload.author_name === "小议";
    });
    const last = hostMessages[hostMessages.length - 1];
    if (!last) return;
    if (!hostInitRef.current) {
      hostInitRef.current = true;
      hostSeenRef.current = last.id;
      return;
    }
    if (hostSeenRef.current === last.id) return;
    hostSeenRef.current = last.id;
    setMascotSpeech((last.body ?? "").trim());
    setMascotSpeechKey(last.id);
    setMascotState("speaking");
    if (speakTimerRef.current) window.clearTimeout(speakTimerRef.current);
    speakTimerRef.current = window.setTimeout(() => {
      setMascotState((previous) => (previous === "speaking" ? "idle" : previous));
    }, 8000);
  }, [messages]);

  // 无障碍：开启“自动播报”后，新消息到达自动朗读（不读自己发的）
  useEffect(() => {
    if (!autoPlay || !ttsSupported) return;
    const latest = messages[messages.length - 1];
    if (!latest) return;
    if (autoSpokeRef.current === null) {
      autoSpokeRef.current = latest.id;
      return;
    }
    if (autoSpokeRef.current === latest.id) return;
    autoSpokeRef.current = latest.id;
    if (latest.sender_id && latest.sender_id === userId) return;
    speak(latest.body ?? "", latest.id);
  }, [messages, autoPlay, ttsSupported, userId, speak]);

  useEffect(() => {
    return () => {
      if (speakTimerRef.current) window.clearTimeout(speakTimerRef.current);
    };
  }, []);

  function fillFromCompanion(value: string) {
    setText(value);
    setCompanionOpen(false);
    setNotice("话术已填入输入框。请你自己确认、修改后，亲自点“发送”——议小伴不会替你发。");
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 240);
  }

  function applyInterestMetrics(metrics: InterestMetric[]) {
    setInterestMetrics(metrics);
    setInterestValues((previous) =>
      metrics.map((metric) => {
        const existing = previous.find((item) => item.id === metric.id)?.value;
        return {
          id: metric.id,
          label: metric.label,
          unit: metric.unit,
          value: typeof existing === "number" ? existing : metric.default_value,
        };
      })
    );
  }

  async function requestCompromise() {
    if (compromiseBusyRef.current) return;
    compromiseBusyRef.current = true;
    try {
      const response = await fetch(`/api/issues/${issueId}/compromise`, { method: "POST" });
      if (!response.ok) return;
      const payload = (await response.json()) as { created?: boolean; message?: RoomMessage };
      if (payload.created && payload.message) mergeMessage(payload.message);
    } catch {
      // 折中建议生成失败不阻断发言与原有暂停流程
    } finally {
      compromiseBusyRef.current = false;
    }
  }

  async function loadInterestMetrics() {
    if (!userId) return;
    try {
      const response = await fetch(`/api/issues/${issueId}/interest-metrics`);
      if (!response.ok) return;
      const payload = (await response.json()) as {
        metrics?: InterestMetric[];
        gaps?: InterestGap[];
        card_count?: number;
      };
      const metrics = payload.metrics ?? [];
      setInterestGaps(payload.gaps ?? []);
      setInterestCardCount(payload.card_count ?? 0);
      if (metrics.length > 0) {
        applyInterestMetrics(metrics);
        if ((payload.gaps ?? []).some((gap) => gap.samples >= 2 && gap.gap > 0)) void requestCompromise();
        return;
      }
      if (["POSITIONING", "HYBRIDIZING"].includes(issue?.current_stage ?? "")) {
        setMetricsBusy(true);
        const generated = await fetch(`/api/issues/${issueId}/interest-metrics`, { method: "POST" });
        if (generated.ok) {
          const created = (await generated.json()) as { metrics?: InterestMetric[] };
          applyInterestMetrics(created.metrics ?? []);
          setNotice("小议已把本议题的关键利益点拆成可量化指标，滑动到你的真实底线。");
        }
      }
    } catch {
      // 指标生成失败不阻塞议事
    } finally {
      setMetricsBusy(false);
    }
  }

  useEffect(() => {
    if (!issue || !userId) return;
    if (!["POSITIONING", "HYBRIDIZING"].includes(issue.current_stage)) return;
    void loadInterestMetrics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue?.current_stage, userId, canManage, reloadTick]);

  async function refreshStage3(userId: string) {
    // 分歧地图 / 暂停报告 / 自己的立场卡 / 方案包 / 暂停信号：全部并发
    const [mapsResult, reportsResult, ownCardResult, bundlesResponse, pauseResponse] = await Promise.all([
      supabase
        .from("divergence_maps")
        .select("nodes, stage_version")
        .eq("issue_id", issueId)
        .order("stage_version", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("pause_reports")
        .select("id, trigger_reason, reached_consensus, unresolved, missing_info, minority_opinions, created_at")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("position_cards")
        .select("id")
        .eq("issue_id", issueId)
        .eq("user_id", userId)
        .eq("status", "published")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      fetch(`/api/issues/${issueId}/bundles`).catch(() => null),
      fetch(`/api/issues/${issueId}/pause`).catch(() => null),
    ]);

    const maps = mapsResult.data;
    const reports = reportsResult.data;
    const ownCard = ownCardResult.data;

    if (maps) {
      setDivergence({ nodes: (maps.nodes ?? []) as DivergenceNode[], stage_version: maps.stage_version as number });
    } else {
      setDivergence(null);
    }
    setPauseReport((reports as PauseReportRow | null) ?? null);
    setOwnCardId((ownCard?.id as string | undefined) ?? null);

    try {
      if (bundlesResponse?.ok) {
        const payload = (await bundlesResponse.json()) as {
          bundles: BundleRow[];
          can_manage: boolean;
          consensus_threshold?: number;
          absentee_note?: string | null;
        };
        setBundles(payload.bundles ?? []);
        setCanManage((current) => current || payload.can_manage);
        if (typeof payload.consensus_threshold === "number") setBundleThreshold(payload.consensus_threshold);
        if (payload.absentee_note) setAbsenteeNote(payload.absentee_note);
      }
    } catch {
      // 非成员或尚未登录时忽略
    }

    try {
      if (pauseResponse?.ok) {
        const payload = (await pauseResponse.json()) as {
          decision: { triggered: boolean; trigger_type: string | null; reason: string };
        };
        setPauseDecision(payload.decision);
      }
    } catch {
      // 忽略只读信号获取失败
    }
  }

  useEffect(() => {
    let active = true;

    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active) return;
      setUserId(user?.id ?? null);
      setAuthReady(true);

      // 访客只读：通过公开预览接口读议题与消息；楼栋级议题不对外开放
      if (!user) {
        try {
          const response = await fetch(`/api/issues/${issueId}/guest-preview`);
          if (response.status === 403) {
            if (active) setGuestBlocked(true);
          } else if (response.ok) {
            const preview = (await response.json()) as {
              issue: Issue;
              scope: { scope: "community" | "building"; buildings: string[] };
              member_count: number | null;
              messages: RoomMessage[];
            };
            if (!active) return;
            if (preview.issue) setIssue(preview.issue);
            if (preview.scope) setIssueScope(preview.scope);
            if (typeof preview.member_count === "number") setMemberCount(preview.member_count);
            if (Array.isArray(preview.messages)) setMessages(preview.messages);
          }
        } catch {
          // 访客预览失败时保持空态，不阻塞页面
        }
        if (active) setMembershipLoaded(true);
        return;
      }

      // 议题、个人角色、消息流互不依赖：登录态确认后一次性并发拉取
      const [{ data: issueRow }, profileResult, { data: rows }] = await Promise.all([
        supabase.from("issues").select("*").eq("id", issueId).maybeSingle(),
        user
          ? supabase.from("profiles").select("role").eq("id", user.id).maybeSingle()
          : Promise.resolve({ data: null as { role?: string } | null }),
        supabase
          .from("room_messages")
          .select("*")
          .eq("issue_id", issueId)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      if (!active) return;

      const latestRows = ((rows ?? []) as RoomMessage[]).slice().reverse();
      setHasMoreHistory((rows ?? []).length >= 100);

      if (issueRow) {
        const row = issueRow as Issue;
        setIssue(row);
        setIsHost(Boolean(user) && row.created_by === user?.id);
      }

      if (user) {
        const role = (profileResult?.data?.role as string | undefined) ?? "resident";
        setCanManage(
          Boolean(issueRow && (issueRow as Issue).created_by === user.id) ||
            role === "facilitator" ||
            role === "admin"
        );
      }

      setMessages((previous) => {
        const merged = [...latestRows, ...previous];
        return Array.from(new Map(merged.map((row) => [row.id, row])).values()).sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        );
      });
    })();

    const channel = supabase
      .channel(`room:${issueId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "room_messages", filter: `issue_id=eq.${issueId}` },
        (payload) => {
          const row = payload.new as RoomMessage;
          // 突发大量消息时先入队，每 160ms 合并上屏一次，避免 Realtime 风暴把页面卡死
          if (!realtimeQueueRef.current.some((item) => item.id === row.id)) {
            realtimeQueueRef.current.push(row);
          }
          if (realtimeTimerRef.current === null) {
            realtimeTimerRef.current = window.setTimeout(() => {
              realtimeTimerRef.current = null;
              const batch = realtimeQueueRef.current.splice(0);
              if (batch.length === 0) return;
              setMessages((prev) => {
                const map = new Map(prev.map((item) => [item.id, item]));
                for (const item of batch) map.set(item.id, item);
                return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
              });
              // 用户没在底部时，新到的消息计入未读，用于触发「小议帮你划重点」
              if (!atBottomRef.current) {
                setUnreadCount((count) => count + batch.length);
              }
            }, 160);
          }
          const kind = (row.payload as Record<string, unknown> | null)?.kind;
          if (row.message_type === "proposal_bundle" || kind === "pause_report" || kind === "divergence_map") {
            setReloadTick((tick) => tick + 1);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "issues", filter: `id=eq.${issueId}` },
        (payload) => setIssue(payload.new as Issue)
      )
      .subscribe((status) => {
        if (active) setRealtimeStatus(status);
      });

    return () => {
      active = false;
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [issueId, supabase]);

  useEffect(() => {
    if (!userId) return;
    void refreshStage3(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, issue?.current_stage, reloadTick]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/quick-stance`)
      .then(async (response) => (response.ok ? ((await response.json()) as typeof stanceStats) : null))
      .then((stats) => {
        if (active && stats) setStanceStats(stats);
      })
      .catch(() => {
        // 统计失败不影响表态
      });
    return () => {
      active = false;
    };
  }, [userId, issueId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/moderation`)
      .then(async (response) =>
        response.ok
          ? ((await response.json()) as { muted_user_ids?: string[] })
          : null
      )
      .then((payload) => {
        if (active && payload) setMutedUsers(payload.muted_user_ids ?? []);
      })
      .catch(() => {
        // 秩序状态读取失败不影响查看
      });
    return () => {
      active = false;
    };
  }, [userId, issueId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetch("/api/me")
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload: { persona?: { concern_domains?: string[] } } | null) => {
        if (active && payload?.persona) setConcernDomains(payload.persona.concern_domains ?? []);
      })
      .catch(() => {
        // 未登录或读取失败时不打扰
      });
    return () => {
      active = false;
    };
  }, [userId]);

  // 议小伴主动提醒：新议题命中用户关注领域时，由小议气泡说一句
  useEffect(() => {
    if (!issue?.template_type || concernDomains.length === 0) return;
    const domain = TEMPLATE_CONCERN_DOMAIN[issue.template_type];
    if (!domain || !concernDomains.includes(domain)) return;
    const key = `yijian.domain-hint.${issueId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      return;
    }
    setMascotSpeech(`我看您一直关注【${domain}】，这个新议题可能和您有关，要不要去看看？`);
    setMascotSpeechKey(`companion-hint-${issueId}`);
    setMascotState("speaking");
  }, [issue?.template_type, concernDomains, issueId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}`)
      .then(async (response) => {
        if (response.status === 401) return;
        const payload = (await response.json()) as {
          is_member?: boolean;
          can_manage?: boolean;
          member_count?: number;
          pending_approval?: boolean;
          stakeholder_type?: string | null;
          scope?: "community" | "building";
          buildings?: string[];
          scope_blocked?: boolean;
          members?: Array<{ user_id: string; stakeholder_type: string }>;
          avatars?: Record<string, AvatarConfig>;
          host_nudge?: RoomMessage | null;
          last_pause_report?: {
            trigger_reason: string;
            reached_consensus: Array<{ condition: string; supported_by: string[] }>;
            unresolved: Array<{ description: string }>;
            missing_info: string | null;
            created_at: string;
          } | null;
        };
        if (!active || !response.ok) return;
        setIsMember(Boolean(payload.is_member));
        setJoinPending(Boolean(payload.pending_approval));
        setMemberCount(typeof payload.member_count === "number" ? payload.member_count : null);
        setIssueScope({
          scope: payload.scope === "building" ? "building" : "community",
          buildings: payload.buildings ?? [],
        });
        setScopeBlocked(Boolean(payload.scope_blocked));
        setMyStakeholder(payload.stakeholder_type ?? null);
        const officials: Record<string, string> = {};
        for (const member of payload.members ?? []) {
          if (member.stakeholder_type === "committee" || member.stakeholder_type === "property_management") {
            officials[member.user_id] = member.stakeholder_type;
          }
        }
        setOfficialMap(officials);
        setAvatars(payload.avatars ?? {});
        setLastPause(payload.last_pause_report ?? null);
        if (payload.host_nudge) mergeMessage(payload.host_nudge);
        if (payload.can_manage) setCanManage(true);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setMembershipLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [userId, issueId]);

  // 委托投票关系：进入房间与切换用户时刷新
  useEffect(() => {
    if (!userId) return;
    void refreshDelegations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, issueId]);

  // 异议备忘录：结案后与复议后刷新
  useEffect(() => {
    if (!issue) return;
    void refreshDissent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue?.id, issue?.current_stage]);

  async function joinIssue() {
    if (!userId) return;
    setError(null);
    setNotice(null);
    setJoining(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stakeholder_type: joinRole }),
      });
      if (!response.ok && response.status !== 202) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as { joined?: boolean; pending?: boolean };
      if (payload.pending) {
        setJoinPending(true);
        setNotice("已提交加入申请，请等待主持人审批。");
        return;
      }
      setIsMember(true);
      setJoinPending(false);
      setNotice(
        joinRole === "resident"
          ? "你已加入议题，可以发言、提交立场卡与查依据了。"
          : "你已以居委会/物业身份加入，可发布公告、查依据或发起休会。"
      );
      setReloadTick((tick) => tick + 1);
    } finally {
      setJoining(false);
    }
  }

  async function copyInviteLink() {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/issue/${issueId}/room`;
    try {
      await navigator.clipboard.writeText(url);
      setInviteCopied(true);
      setNotice("邀请链接已复制，发给其他居民登录后即可加入本议题。");
      setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      setNotice(`邀请链接：${url}`);
    }
  }

  function mergeMessage(message: RoomMessage) {
    setMessages((prev) => (prev.some((item) => item.id === message.id) ? prev : [...prev, message]));
  }

  async function loadHistory() {
    if (historyBusy || !hasMoreHistory) return;
    const oldest = messages.find((message) => !message.id.startsWith("temp-"))?.created_at;
    if (!oldest) return;
    setHistoryBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/issues/${issueId}/messages?before=${encodeURIComponent(oldest)}&limit=100`
      );
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as { messages?: RoomMessage[]; has_more?: boolean };
      const older = payload.messages ?? [];
      if (older.length > 0) {
        setMessages((previous) => {
          const map = new Map(previous.map((item) => [item.id, item]));
          for (const item of older) if (!map.has(item.id)) map.set(item.id, item);
          return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
        });
      }
      setHasMoreHistory(Boolean(payload.has_more));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "历史消息加载失败");
    } finally {
      setHistoryBusy(false);
    }
  }

  async function readError(response: Response): Promise<string> {
    try {
      const body = (await response.json()) as { message?: string; error?: string };
      return body.message ?? body.error ?? `请求失败（${response.status}）`;
    } catch {
      return `请求失败（${response.status}）`;
    }
  }

  async function postTextMessage(tempId: string, body: string, messageType: string) {
    try {
      const response = await fetch(`/api/issues/${issueId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message_type: messageType, body }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as { message: RoomMessage; host_message?: RoomMessage | null };
      if (payload.message) {
        setMessages((prev) => settleOptimistic(prev, tempId, payload.message));
      }
      if (payload.host_message) mergeMessage(payload.host_message);
      if (interestMetrics.length > 0) void requestCompromise();
      retryRef.current.delete(tempId);
      setOutbox((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
    } catch (reason) {
      // 失败回滚：消息保留为“发送失败”气泡，内容回填输入框（用户已继续输入则不覆盖）
      setOutbox((prev) => ({ ...prev, [tempId]: "failed" }));
      setText((current) => (current.trim() ? current : body));
      setError(
        `${reason instanceof Error ? reason.message : "消息发送失败"}。内容已保留，网络恢复后可点“重试”。`
      );
    }
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const draft = text.trim();
    if (!draft) return;
    // 节流：大会议中连续狂点发送时，半秒内只处理一条，避免重复提交
    const now = Date.now();
    if (now - lastSendAtRef.current < 600) {
      setNotice("发言太快了，稍等半秒再发，避免重复。");
      return;
    }
    lastSendAtRef.current = now;
    const messageType = asSystem ? "system" : "text";
    // 乐观更新：先上屏（半透明“发送中”），后台请求成功后再结算为实体消息。
    const optimistic = buildOptimisticMessage({ issueId, userId, body: draft, messageType });
    setMessages((prev) => [...prev, optimistic]);
    setOutbox((prev) => ({ ...prev, [optimistic.id]: "sending" }));
    retryRef.current.set(optimistic.id, { kind: "text", body: draft, messageType });
    setText("");
    setBusy(true);
    try {
      await postTextMessage(optimistic.id, draft, messageType);
    } finally {
      setBusy(false);
    }
  }

  function retryMessage(tempId: string) {
    const info = retryRef.current.get(tempId);
    if (!info) return;
    setOutbox((prev) => ({ ...prev, [tempId]: "sending" }));
    if (info.kind === "text" && info.body) void postTextMessage(tempId, info.body, info.messageType ?? "text");
    if (info.kind === "stance" && info.stance) void postQuickStance(tempId, info.stance, info.onBehalfOf ?? "");
  }

  // 弱网恢复：浏览器重新联网后，自动重发失败消息
  useEffect(() => {
    const handleOnline = () => {
      const failed = Object.keys(outbox).filter((id) => outbox[id] === "failed");
      for (const id of failed) retryMessage(id);
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outbox]);

  async function sendAnnouncement() {
    if (!announcementText.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/announcements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: announcementText }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as { message: RoomMessage };
      if (payload.message) mergeMessage(payload.message);
      setAnnouncementText("");
      setAnnouncementOpen(false);
      setNotice("官方公告已发布。");
    } finally {
      setBusy(false);
    }
  }

  async function createDraft() {
    setError(null);
    setNotice(null);
    setDraftLoading(true);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/position-cards/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw_text: rawInput }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        card_id: string;
        source: "llm" | "rule_fallback";
        fallback_reason: string | null;
        buffer_hint?: string | null;
        draft: {
          position: string;
          reasons: string;
          acceptable_boundaries: string[];
          missing_fields: string[];
          note: string;
        };
      };
      setDraftSource(payload.source);
      setDraftFallback(payload.fallback_reason);
      setBufferHint(payload.buffer_hint ?? null);
      setDraft({
        cardId: payload.card_id,
        position: payload.draft.position,
        reasons: payload.draft.reasons,
        boundaries: payload.draft.acceptable_boundaries.join("\n"),
        missing: payload.draft.missing_fields,
        note: payload.draft.note,
      });
    } finally {
      setDraftLoading(false);
      setBusy(false);
    }
  }

  async function publishDraft() {
    if (!draft) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const manualBoundaries = draft.boundaries.split("\n").map((item) => item.trim()).filter(Boolean);
      const metricBoundaries = metricValuesToBoundaries(interestValues);
      const response = await fetch(`/api/issues/${issueId}/position-cards/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          card_id: draft.cardId,
          position: draft.position,
          reasons: draft.reasons,
          acceptable_boundaries: Array.from(new Set([...manualBoundaries, ...metricBoundaries])),
          interest_values: interestValues,
          confirmed: true,
          on_behalf_of: onBehalfOf || undefined,
        }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as { message: RoomMessage };
      if (payload.message) mergeMessage(payload.message);
      setDraft(null);
      setRawInput("");
      clearDraft(rawDraftKey);
      setDraftOpen(false);
      void loadInterestMetrics();
      setNotice(
        onBehalfOf
          ? `已代 ${delegators.find((item) => item.delegator_id === onBehalfOf)?.delegator_name ?? "委托人"} 发布立场卡，消息带“代”字标识。`
          : "立场卡已发布，议题成员现在可以看到它。"
      );
      setOnBehalfOf("");
    } finally {
      setBusy(false);
    }
  }

  async function searchKb() {
    setError(null);
    setNotice(null);
    setKbResult(null);
    setKbLoading(true);
    setBusy(true);
    try {
      const response = await fetch("/api/kb/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issue_id: issueId, query: kbQuery, layer: kbLayer || undefined }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setKbResult((await response.json()) as KbResponse);
    } finally {
      setKbLoading(false);
      setBusy(false);
    }
  }

  async function searchIcebreaker() {
    setError(null);
    setNotice(null);
    setKbOpen(true);
    setKbResult(null);
    setKbLoading(true);
    setBusy(true);
    const query = `${issue?.title ?? "社区议题"} 别人怎么解决 折中方案 案例`;
    setKbQuery(query);
    setKbLayer("case");
    setIcebreaker(null);
    setIcebreakerLoading(true);
    try {
      const [response, iceResponse] = await Promise.all([
        fetch("/api/kb/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ issue_id: issueId, query, layer: "case" }),
        }),
        fetch(`/api/issues/${issueId}/icebreaker`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        }),
      ]);
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setKbResult((await response.json()) as KbResponse);
      if (iceResponse.ok) {
        setIcebreaker(await iceResponse.json());
      }
      setNotice("下面是别的社区遇到类似问题时的折中做法，供参考，不是标准答案。");
    } finally {
      setIcebreakerLoading(false);
      setKbLoading(false);
      setBusy(false);
    }
  }

  async function advanceStage(nextStage: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ next_stage: nextStage }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  async function generateFraming() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/framing`, { method: "POST" });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        nodes: DivergenceNode[];
        framing_summary: string;
        source: "llm" | "rule_fallback";
        fallback_reason: string | null;
        message: RoomMessage;
      };
      setDivergence({ nodes: payload.nodes, stage_version: (divergence?.stage_version ?? 0) + 1 });
      if (payload.message) mergeMessage(payload.message);
      setNotice(
        `分歧地图已生成（${payload.source === "llm" ? "AI 结构化" : "规则版结构"}）。${
          payload.fallback_reason ? ` 说明：${payload.fallback_reason}` : ""
        }`
      );
      setReloadTick((tick) => tick + 1);
    } finally {
      setBusy(false);
    }
  }

  async function requestPause(triggerType: "manual_pause" | "loop_detected" | "missing_info_timeout") {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/pause`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trigger_type: triggerType }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        report: PauseReportRow;
        message: RoomMessage;
        issue: Issue;
      };
      setPauseReport(payload.report);
      if (payload.message) mergeMessage(payload.message);
      if (payload.issue) setIssue(payload.issue);
      setNotice("已休会，阶段性报告已保存。下次复会时会自动置顶遗留待办，事情还在往前走。");
      setReloadTick((tick) => tick + 1);
    } finally {
      setBusy(false);
    }
  }

  async function nextRound() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/rounds/next`, { method: "POST" });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as { positioning_round: number; message: RoomMessage };
      if (payload.message) mergeMessage(payload.message);
      setNotice(`已进入第 ${payload.positioning_round} 轮讨论。`);
    } finally {
      setBusy(false);
    }
  }

  async function generateBundles() {
    setError(null);
    setBundleNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/bundles`, { method: "POST" });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        bundles: unknown[];
        note: string;
        source: "llm" | "rule_fallback";
        fallback_reason: string | null;
        absentee_note?: string | null;
      };
      if (payload.absentee_note) setAbsenteeNote(payload.absentee_note);
      setBundleNotice(
        `已生成 ${payload.bundles.length} 个可溯源方案包（${
          payload.source === "llm" ? "AI 组合" : "规则组合"
        }）。${payload.note}${payload.fallback_reason ? ` 说明：${payload.fallback_reason}` : ""}`
      );
      setReloadTick((tick) => tick + 1);
    } finally {
      setBusy(false);
    }
  }

  async function evaluateBundle(bundleId: string, evaluation: string) {
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/bundles/${bundleId}/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evaluation }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        stats: BundleRow["stats"];
      };
      setBundles((prev) =>
        prev.map((bundle) =>
          bundle.id === bundleId
            ? { ...bundle, my_evaluation: evaluation, stats: payload.stats, evaluated: true }
            : bundle
        )
      );
    } finally {
      setBusy(false);
    }
  }

  async function checkBundle(bundleId: string) {
    setError(null);
    setBundleNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/bundles/${bundleId}/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apply: true }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        result: { reached: boolean; reason: string };
        applied: boolean;
        note: string | null;
      };
      setBundleNotice(
        `${payload.result.reason}。${payload.applied ? "议题已进入 CONSOLIDATING。" : payload.note ?? "未推进阶段。"}`
      );
      if (payload.applied) {
        setIssue((prev) => (prev ? { ...prev, current_stage: "CONSOLIDATING" } : prev));
        setReloadTick((tick) => tick + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  async function withdrawMessage(messageId: string) {
    setError(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/messages/${messageId}`, { method: "DELETE" });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      setMessages((current) => current.filter((message) => message.id !== messageId));
      setMessageMenuId(null);
    } catch {
      setError("撤回失败，请稍后再试");
    }
  }

  async function moderateMessage(action: "warn" | "mute" | "unmute", targetUserId: string) {
    setError(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/moderation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, user_id: targetUserId }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        message?: RoomMessage;
        muted_user_ids?: string[];
      };
      if (payload.message) mergeMessage(payload.message);
      if (payload.muted_user_ids) setMutedUsers(payload.muted_user_ids);
      setMessageMenuId(null);
    } catch {
      setError("操作失败，请稍后再试");
    }
  }

  async function refreshDissent() {
    try {
      const response = await fetch(`/api/issues/${issueId}/dissent`);
      if (!response.ok) return;
      setDissent((await response.json()) as DissentResponse);
    } catch {
      // 网络异常时不打扰
    }
  }

  async function requestReconsideration() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/dissent`, { method: "POST" });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as { message?: string };
      setNotice(payload.message ?? "复议联署已记录。");
      await refreshDissent();
      const issueResponse = await fetch(`/api/issues/${issueId}`);
      if (issueResponse.ok) {
        const refreshed = (await issueResponse.json()) as { issue?: Issue };
        if (refreshed.issue) setIssue(refreshed.issue);
      }
    } finally {
      setBusy(false);
    }
  }

  function applyDelegationPayload(payload: DelegationPayload) {
    setDelegationMembers(payload.members ?? []);
    setDelegations(payload.active ?? []);
    setMyDelegation(payload.my_delegation ?? null);
    setDelegators(payload.delegators ?? []);
    setOnBehalfOf((previous) => {
      if (!previous) return "";
      return (payload.delegators ?? []).some((item) => item.delegator_id === previous) ? previous : "";
    });
  }

  async function refreshDelegations() {
    try {
      const response = await fetch(`/api/issues/${issueId}/delegations`);
      if (!response.ok) return;
      applyDelegationPayload((await response.json()) as DelegationPayload);
    } catch {
      // 未加入议题或网络异常时不打扰
    }
  }

  async function delegateVote() {
    if (!delegateChoice) {
      setError("请先选择一位本议题成员作为你的代理人");
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/delegations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delegate_id: delegateChoice, scope: "vote" }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as DelegationPayload;
      applyDelegationPayload(payload);
      setDelegateChoice("");
      setDelegationOpen(false);
      setNotice("委托已生效：代理人可在快速表态或立场卡上选择“代表你”，发言会带“代”字标识。");
    } finally {
      setBusy(false);
    }
  }

  async function revokeMyDelegation() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/delegations`, { method: "DELETE" });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as DelegationPayload;
      applyDelegationPayload(payload);
      setNotice("委托已撤销，代理人不能再代表你表态。");
    } finally {
      setBusy(false);
    }
  }

  const STANCE_PREVIEW: Record<
    "support" | "oppose" | "abstain",
    { position: string; reasons: string }
  > = {
    support: { position: "我投支持", reasons: "尽快推进" },
    oppose: { position: "我投反对", reasons: "目前条件还不成熟" },
    abstain: { position: "我没意见（弃权）", reasons: "先听大家怎么说" },
  };

  async function postQuickStance(
    tempId: string,
    stance: "support" | "oppose" | "abstain",
    onBehalf: string
  ) {
    try {
      const response = await fetch(`/api/issues/${issueId}/quick-stance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stance, on_behalf_of: onBehalf || undefined }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as {
        message?: RoomMessage;
        stats?: { quick: number; deep: number; total: number };
      };
      if (payload.message) {
        setMessages((prev) => settleOptimistic(prev, tempId, payload.message as RoomMessage));
      }
      if (payload.stats) setStanceStats(payload.stats);
      retryRef.current.delete(tempId);
      setOutbox((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
      setNotice(
        onBehalf
          ? `已代 ${delegators.find((item) => item.delegator_id === onBehalf)?.delegator_name ?? "委托人"} 表态，消息带“代”字标识。`
          : "已生成一句话立场卡并直接发入消息流。想补充理由，随时可以再发正式立场卡。"
      );
      setOnBehalfOf("");
    } catch (reason) {
      setOutbox((prev) => ({ ...prev, [tempId]: "failed" }));
      setError(
        `${reason instanceof Error ? reason.message : "表态失败"}。网络恢复后可点气泡上的“重试”。`
      );
    }
  }

  async function submitQuickStance(stance: "support" | "oppose" | "abstain") {
    setError(null);
    setNotice(null);
    const onBehalf = onBehalfOf;
    const copy = STANCE_PREVIEW[stance];
    const onBehalfName = onBehalf
      ? delegators.find((item) => item.delegator_id === onBehalf)?.delegator_name ?? "委托人"
      : null;
    const body = onBehalfName
      ? `（代 ${onBehalfName}）${copy.position}，理由：${copy.reasons}。`
      : `${copy.position}，理由：${copy.reasons}。`;
    // 乐观更新：快速表态也先上屏，避免“点了没反应”的迟滞感
    const optimistic = buildOptimisticMessage({
      issueId,
      userId,
      body,
      messageType: "position_card",
      payload: {
        kind: "quick_stance",
        quick_stance: true,
        stance,
        position: copy.position,
        reasons: copy.reasons,
        acceptable_boundaries: [],
        ...(onBehalfName ? { on_behalf_of_id: onBehalf, on_behalf_of_name: onBehalfName, delegated: true } : {}),
      },
    });
    setMessages((prev) => [...prev, optimistic]);
    setOutbox((prev) => ({ ...prev, [optimistic.id]: "sending" }));
    retryRef.current.set(optimistic.id, { kind: "stance", stance, onBehalfOf: onBehalf });
    setBusy(true);
    try {
      await postQuickStance(optimistic.id, stance, onBehalf);
    } finally {
      setBusy(false);
    }
  }

  async function runStressTest() {
    setError(null);
    setNotice(null);
    setStressResult(null);
    setStressSource(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/stress-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ownCardId ? { card_id: ownCardId } : { raw_text: stressRaw }),
      });
      if (!response.ok) {
        setError(await readError(response));
        return;
      }
      const payload = (await response.json()) as {
        stress_test: StressTestPayload;
        source: "llm" | "rule_fallback";
        fallback_reason: string | null;
      };
      setStressResult(payload.stress_test);
      setStressSource(payload.source);
    } finally {
      setBusy(false);
    }
  }

  const groupedKb = (["normative", "case", "procedural"] as const).map((layer) => ({
    layer,
    rows: kbResult?.results.filter((row) => row.layer === layer) ?? [],
  }));

  const guide = stageGuide(issue?.current_stage);
  const showMinutesLink = ["CONSOLIDATING", "PAUSED_REPORT", "CLOSED"].includes(issue?.current_stage ?? "");

  if (guestBlocked) {
    return (
      <main className="mx-auto max-w-md px-4 py-16" data-testid="guest-blocked">
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center">
          <p className="text-3xl" aria-hidden="true">🔐</p>
          <h1 className="mt-3 text-lg font-semibold text-amber-950">该议题仅对指定楼栋开放</h1>
          <p className="mt-2 text-sm leading-6 text-amber-900/80">
            访客只能查看全小区公开议题。登录并绑定所属楼栋后，即可查看本楼栋的专属讨论。
          </p>
          <Link
            href={`/login?redirectTo=${encodeURIComponent(`/issue/${issueId}/room`)}`}
            className="mt-4 inline-block rounded-xl bg-amber-700 px-4 py-2 text-sm font-medium text-white"
          >
            登录后查看
          </Link>
          <Link href="/" className="mt-2 block text-xs text-amber-800/70 hover:underline">
            返回首页
          </Link>
        </div>
      </main>
    );
  }

  if (scopeBlocked) {
    return (
      <main className="mx-auto max-w-md px-4 py-16" data-testid="scope-blocked">
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center">
          <p className="text-3xl" aria-hidden="true">🏢</p>
          <h1 className="mt-3 text-lg font-semibold text-amber-950">这是一个楼栋专属议题</h1>
          <p className="mt-2 text-sm leading-6 text-amber-900/80">
            本议题仅限 <strong>{scopeLabel(issueScope.scope, issueScope.buildings)}</strong> 的居民参与。
            你当前绑定的楼栋不在此范围，所以暂时不能进入。
          </p>
          <p className="mt-2 text-[11px] leading-5 text-amber-800/70">
            这是为了隔离无关楼栋的数据；绑定正确楼栋后即可查看和参与。
          </p>
          <Link
            href="/me"
            className="mt-4 inline-block rounded-xl bg-amber-700 px-4 py-2 text-sm font-medium text-white"
          >
            去“我的”绑定所属楼栋
          </Link>
          <Link href="/" className="mt-2 block text-xs text-amber-800/70 hover:underline">
            返回首页看看全小区议题
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <RealtimeBanner status={realtimeStatus} />

      {summaryCount > 0 && (
        <button
          type="button"
          onClick={runSummary}
          data-testid="summary-capsule"
          className="yj-press sticky top-2 z-20 mx-auto mb-3 flex w-fit items-center gap-2 rounded-full border border-orange-200 bg-white/95 px-4 py-2 text-sm font-medium text-orange-700 shadow-sm backdrop-blur"
        >
          <XiaoyiFace className="h-6 w-6" />
          <span>小议帮你划重点 · {summaryCount} 条待看</span>
        </button>
      )}
      {summaryText && (
        <div className="mb-4 rounded-2xl border border-teal-100 bg-teal-50/60 p-3 text-sm leading-relaxed text-stone-700">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-teal-700">
            <XiaoyiFace className="h-4 w-4" /> 小议划重点
          </div>
          <p>{summaryText}</p>
          <div className="mt-2 flex items-center justify-between">
            <button type="button" onClick={() => setSummaryText(null)} className="yj-press text-[11px] text-stone-400">
              收起
            </button>
            <button type="button" onClick={runSummary} className="yj-press text-[11px] text-teal-700">
              {summaryLoading ? "生成中…" : "重新划重点"}
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">{issue?.title ?? "议见厅"}</h1>
          <p className="mt-1 text-xs text-black/50">议题 {issueId}</p>
          <p
            data-testid="realtime-status"
            className={`mt-1 text-[11px] ${realtimeStatus === "SUBSCRIBED" ? "text-teal-700" : "text-amber-700"}`}
          >
            {realtimeStatus === "SUBSCRIBED" ? "Realtime 已连接" : `Realtime：${realtimeStatus}`}
          </p>
          {typeof memberCount === "number" && (
            <p className="mt-0.5 text-[11px] text-black/40">{memberCount} 位成员</p>
          )}
          <p className="mt-0.5 text-[11px] text-amber-700" data-testid="issue-scope">
            {scopeLabel(issueScope.scope, issueScope.buildings)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <span
            data-testid="current-stage"
            className="rounded-full border border-black/20 bg-white px-3 py-1 text-xs"
          >
            {guide?.label ?? issue?.current_stage ?? "加载中"}
          </span>
          {canManage && (
            <button
              type="button"
              data-testid="room-mode-toggle"
              onClick={() => changeRoomMode(professionalMode ? "simple" : "professional")}
              className={
                professionalMode
                  ? "rounded-full border border-teal-500 bg-teal-700 px-3 py-1 text-[11px] text-white"
                  : "rounded-full border border-orange-200 bg-white px-3 py-1 text-[11px] text-stone-600"
              }
            >
              {professionalMode ? "专业调解模式" : "极简模式 · 点我开专业"}
            </button>
          )}
          <SharePosterButton
            issueId={issueId}
            title={issue?.title ?? "议见厅"}
            stage={issue?.current_stage ?? null}
          />
          {ttsSupported && (
            <button
              type="button"
              data-testid="auto-speak-toggle"
              aria-pressed={autoPlay}
              onClick={toggleAutoPlay}
              className={
                autoPlay
                  ? "rounded-full border border-teal-500 bg-teal-700 px-3 py-1 text-[11px] text-white"
                  : "rounded-full border border-orange-200 bg-white px-3 py-1 text-[11px] text-stone-600"
              }
            >
              {autoPlay ? "🔊 自动播报：开" : "🔇 自动播报：关"}
            </button>
          )}
        </div>
      </div>

      {!memoryHidden && memories.length > 0 && (
        <div
          data-testid="room-memory-banner"
          className="mt-4 rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1.5">
              {memories.map((memory) => (
                <p key={memory.issue_id} className="text-xs leading-5 text-sky-900">
                  💡 注意：本小区曾在 {memory.month_label || "此前"} 讨论过类似问题
                  {memory.blocked_point ? `，当时的卡点是【${memory.blocked_point}】` : ""}
                  。建议在本次讨论中优先解决。
                  <Link href={memory.url} className="ml-1 whitespace-nowrap underline underline-offset-2">
                    看上次记录
                  </Link>
                </p>
              ))}
            </div>
            <button
              type="button"
              aria-label="收起历史记忆提示"
              onClick={() => setMemoryHidden(true)}
              className="shrink-0 text-xs text-sky-700/60"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 flex snap-x snap-mandatory gap-1.5 overflow-x-auto pb-1 text-[11px]">
        {ISSUE_STAGES.map((stage) => {
          const current = issue?.current_stage === stage;
          return (
            <span
              key={stage}
              className={
                current
                  ? "shrink-0 snap-start rounded-full bg-orange-600 px-3 py-1 text-white shadow-sm"
                  : "shrink-0 snap-start rounded-full border border-orange-100 bg-white px-3 py-1 text-stone-500"
              }
            >
              {stageGuide(stage)?.label ?? stage}
            </span>
          );
        })}
        {frozen && (
          <span data-testid="frozen-tip" className="shrink-0 rounded-full bg-amber-100 px-3 py-1 text-amber-800">
            冻结中：可以查看，不能发送普通消息或提交立场卡
          </span>
        )}
      </div>

      {guide && (
        <div data-testid="stage-guide" className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3">
          <p className="text-xs font-medium leading-5 text-teal-900">当前任务：{guide.task}</p>
        </div>
      )}

      {userId && membershipLoaded && !isMember && joinPending && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>已提交加入申请，等待主持人审批。审批通过后即可发言、提交立场卡。</p>
          <button
            type="button"
            onClick={copyInviteLink}
            className="mt-2 rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs"
          >
            {inviteCopied ? "链接已复制" : "复制邀请链接"}
          </button>
        </div>
      )}

      {userId && membershipLoaded && !isMember && !joinPending && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>你还不是本议题成员。选择身份后加入，即可参与议事。</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              value={joinRole}
              onChange={(event) =>
                setJoinRole(event.target.value as "resident" | "committee" | "property_management")
              }
              className="rounded-full border border-amber-300 bg-white px-2 py-1.5 text-xs"
              aria-label="选择加入身份"
            >
              <option value="resident">居民</option>
              <option value="committee">居委会</option>
              <option value="property_management">物业</option>
            </select>
            <button
              type="button"
              onClick={joinIssue}
              disabled={joining}
              className="rounded-full bg-amber-700 px-3 py-1.5 text-xs text-white disabled:opacity-50"
            >
              {joining ? "加入中…" : "加入议题"}
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs"
            >
              {inviteCopied ? "链接已复制" : "复制邀请链接"}
            </button>
          </div>
        </div>
      )}

      {userId && professionalMode && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs" data-testid="professional-stage-actions">
          {canManage && issue?.current_stage === "DRAFT" && (
            <button
              type="button"
              onClick={() => advanceStage("FRAMING")}
              disabled={busy}
              className="rounded-full bg-teal-700 px-3 py-1.5 text-white disabled:opacity-50"
            >
              开始议事
            </button>
          )}
          {canManage && issue?.current_stage === "FRAMING" && (
            <button
              type="button"
              onClick={() => advanceStage("POSITIONING")}
              disabled={busy}
              className="rounded-full bg-teal-700 px-3 py-1.5 text-white disabled:opacity-50"
            >
              进入提出主张
            </button>
          )}
          {canManage && issue?.current_stage === "POSITIONING" && (
            <button
              type="button"
              onClick={() => advanceStage("HYBRIDIZING")}
              disabled={busy}
              className="rounded-full bg-teal-700 px-3 py-1.5 text-white disabled:opacity-50"
            >
              进入方案讨论
            </button>
          )}
          {canManage && issue?.current_stage === "PAUSED" && (
            <button
              type="button"
              onClick={() => advanceStage(issue.paused_from ?? "POSITIONING")}
              disabled={busy}
              className="rounded-full bg-teal-700 px-3 py-1.5 text-white disabled:opacity-50"
            >
              复会（带着上次待办继续）
            </button>
          )}
          {canManage && issue?.current_stage === "PAUSED_REPORT" && (
            <button
              type="button"
              onClick={() => advanceStage("POSITIONING")}
              disabled={busy}
              className="rounded-full bg-teal-700 px-3 py-1.5 text-white disabled:opacity-50"
            >
              复会继续讨论
            </button>
          )}
          {canManage && issue?.current_stage === "FRAMING" && (
            <button
              type="button"
              onClick={generateFraming}
              disabled={busy}
              className="rounded-full border border-black/20 bg-white px-3 py-1.5 disabled:opacity-50"
            >
              生成分歧地图
            </button>
          )}
          {canManage && (issue?.current_stage === "POSITIONING" || issue?.current_stage === "HYBRIDIZING") && (
            <button
              type="button"
              onClick={nextRound}
              disabled={busy}
              className="rounded-full border border-black/20 bg-white px-3 py-1.5 disabled:opacity-50"
            >
              推进一轮
            </button>
          )}
          {canManage && issue?.current_stage === "HYBRIDIZING" && (
            <button
              type="button"
              onClick={generateBundles}
              disabled={busy || bundles.length > 0}
              className="rounded-full border border-black/20 bg-white px-3 py-1.5 disabled:opacity-50"
            >
              {bundles.length > 0 ? "方案包已生成" : "生成方案包"}
            </button>
          )}
          {isOfficial && !frozen && (
            <button
              type="button"
              onClick={() => setAnnouncementOpen((open) => !open)}
              disabled={busy}
              className="rounded-full border border-red-300 bg-red-50 px-3 py-1.5 text-red-800 disabled:opacity-50"
            >
              发布公告
            </button>
          )}
          {!frozen &&
            (canManage || isOfficial) &&
            ["FRAMING", "POSITIONING", "HYBRIDIZING"].includes(issue?.current_stage ?? "") && (
              <button
                type="button"
                onClick={() => requestPause("manual_pause")}
                disabled={busy}
                className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-amber-900 disabled:opacity-50"
              >
                休会（保存进度）
              </button>
            )}
          {canManage && pauseDecision?.triggered && pauseDecision.trigger_type && (
            <button
              type="button"
              onClick={() =>
                requestPause(pauseDecision.trigger_type as "loop_detected" | "missing_info_timeout")
              }
              disabled={busy}
              className="rounded-full border border-amber-300 bg-white px-3 py-1.5 text-amber-900 disabled:opacity-50"
              title={pauseDecision.reason}
            >
              按规则休会（{pauseDecision.trigger_type === "loop_detected" ? "循环停滞" : "信息缺失超时"}）
            </button>
          )}
          {showMinutesLink && (
            <Link
              href={`/issue/${issueId}/minutes`}
              className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1.5 text-teal-900"
            >
              导出纪要
            </Link>
          )}
          {issue?.current_stage === "CLOSED" && issue?.template_type === "behavior_norms" && (
            <Link
              href={`/console/issue/${issueId}/covenant`}
              className="rounded-full border border-red-300 bg-red-50 px-3 py-1.5 text-red-800"
            >
              《社区公约（草案）》
            </Link>
          )}
        </div>
      )}

      <HostMenu issueId={issueId} canManage={professionalMode} />

      {issue && dissent?.granted && (
        <section
          data-testid="pinned-dissent"
          className="mt-4 rounded-2xl border-2 border-rose-300 bg-rose-50 p-3"
        >
          <p className="text-xs font-medium text-rose-900">📌 异议保护备忘录（已置顶）</p>
          <p className="mt-1 text-xs leading-5 text-rose-900/80">{dissent.memo.summary}</p>
          <p className="mt-1 text-[11px] leading-4 text-rose-800/70">
            议题已回到“提出主张”阶段，请先回应未采纳的少数意见，再继续协商。
          </p>
        </section>
      )}

      {issue?.current_stage === "CLOSED" && dissent && (
        <section
          data-testid="dissent-panel"
          className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/50 p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-rose-900">🛡 异议保护备忘录</span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-rose-800">
              {dissent.memo.dissenters.length} 位明确反对
            </span>
            {dissent.reconsideration.passed && (
              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] text-white">复议已通过</span>
            )}
          </div>
          <p className="mt-1 text-xs leading-5 text-rose-900/80">{dissent.memo.summary}</p>

          {dissent.memo.dissenters.length > 0 && (
            <ul className="mt-1.5 space-y-1 rounded-xl bg-white/80 p-2 text-[11px] leading-5 text-rose-900">
              {dissent.memo.dissenters.map((item, index) => (
                <li key={`${item.user_id}-${index}`}>· {item.reason}</li>
              ))}
            </ul>
          )}

          <div className="mt-2 rounded-xl bg-white/80 p-2 text-[11px] leading-5 text-stone-600">
            <p>
              复议联署：{dissent.reconsideration.votes} / {dissent.reconsideration.required} 人
              （参与人 {dissent.reconsideration.participant_count}，
              门槛 {Math.round(dissent.reconsideration.threshold_ratio * 100)}%）
            </p>
            {dissent.reconsideration.deadline && (
              <p>
                截止时间：
                {new Date(dissent.reconsideration.deadline).toLocaleString("zh-CN", { hour12: false })}
              </p>
            )}
          </div>

          {dissent.reconsideration.open ? (
            <button
              type="button"
              data-testid="reconsider-button"
              onClick={requestReconsideration}
              disabled={busy || dissent.reconsideration.my_vote}
              className="mt-2 w-full rounded-xl bg-rose-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {dissent.reconsideration.my_vote
                ? "你已联署，等待其他参与人"
                : `发起复议（还差 ${Math.max(
                    0,
                    dissent.reconsideration.required - dissent.reconsideration.votes
                  )} 人）`}
            </button>
          ) : (
            <p className="mt-2 rounded-xl bg-stone-100 px-3 py-2 text-[11px] text-stone-500">
              7 天复议窗口已关闭。如仍有分歧，建议发起一个新议题继续协商。
            </p>
          )}

          <ul className="mt-2 space-y-0.5 text-[10px] leading-4 text-rose-800/70">
            {dissent.memo.protection_points.slice(0, 3).map((point, index) => (
              <li key={index}>· {point}</li>
            ))}
          </ul>
        </section>
      )}

      {userId && (isMember || isHost) && (
        <section
          data-testid="delegation-panel"
          className="mt-4 rounded-2xl border border-stone-200 bg-white/95 p-3 shadow-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">委托投票</span>
            <span className="text-[11px] text-black/45">
              人不在小区、出差或不便当面表态时，可把本议题的表态权托付给信任的邻居。
            </span>
            {myDelegation && (
              <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">
                已委托给 {myDelegation.delegate_name}
              </span>
            )}
          </div>

          {myDelegation ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-xs leading-5 text-amber-900">
              <span>
                你已把投票权委托给 <strong>{myDelegation.delegate_name}</strong>。对方代你表态时，消息会标“代”字。
              </span>
              <button
                type="button"
                data-testid="delegation-revoke"
                onClick={revokeMyDelegation}
                disabled={busy || frozen}
                className="rounded-full border border-amber-300 bg-white px-3 py-1 text-[11px] disabled:opacity-50"
              >
                撤销委托
              </button>
            </div>
          ) : (
            !frozen && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setDelegationOpen((open) => !open)}
                  className="rounded-full border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs text-stone-700"
                >
                  {delegationOpen ? "收起委托" : "委托给本议题成员"}
                </button>
                {delegationOpen && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select
                      data-testid="delegate-select"
                      value={delegateChoice}
                      onChange={(event) => setDelegateChoice(event.target.value)}
                      className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="">选择代理人…</option>
                      {delegationMembers
                        .filter((member) => member.user_id !== userId)
                        .map((member) => (
                          <option key={member.user_id} value={member.user_id}>
                            {member.display_name}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      data-testid="delegate-submit"
                      onClick={delegateVote}
                      disabled={busy || !delegateChoice}
                      className="rounded-full bg-stone-800 px-3 py-1.5 text-xs text-white disabled:opacity-50"
                    >
                      确认委托
                    </button>
                    <span className="text-[10px] leading-4 text-black/40">
                      委托可随时撤销；代理人只能代你表态，不能替你做别的决定。
                    </span>
                  </div>
                )}
              </div>
            )
          )}

          {delegators.length > 0 && (
            <div
              data-testid="delegators-to-me"
              className="mt-2 rounded-xl border border-teal-200 bg-teal-50/60 p-2.5 text-xs leading-5 text-teal-900"
            >
              <p className="font-medium">
                你正在代表 {delegators.map((item) => item.delegator_name).join("、")} 表态
              </p>
              <p className="mt-0.5 text-[11px] text-teal-800/80">
                在下方快速表态或立场卡里选择“代表 XXX”，发出的内容会带“代”字徽章，方便街坊识别。
              </p>
            </div>
          )}

          {delegations.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {delegations.map((item) => (
                <span
                  key={`${item.delegator_id}-${item.delegate_id}`}
                  className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10px] text-stone-600"
                >
                  {item.delegator_name} → {item.delegate_name}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {professionalMode && (isMember || isHost) && !frozen && !isMuted && (
        <section
          data-testid="quick-stance"
          className="mt-4 rounded-2xl border border-orange-100 bg-white/95 p-3 shadow-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">快速表态</span>
            <span className="text-[11px] text-black/45">不想写长文，也能让街坊知道你的态度。</span>
            {stanceStats && (
              <span className="ml-auto rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-500">
                快速表态 {stanceStats.quick} · 深度发言 {stanceStats.deep}
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => submitQuickStance("support")}
              disabled={busy}
              className="rounded-full border border-emerald-300 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-800 disabled:opacity-50"
            >
              支持
            </button>
            <button
              type="button"
              onClick={() => submitQuickStance("oppose")}
              disabled={busy}
              className="rounded-full border border-rose-300 bg-rose-50 px-4 py-1.5 text-xs text-rose-800 disabled:opacity-50"
            >
              反对
            </button>
            <button
              type="button"
              onClick={() => submitQuickStance("abstain")}
              disabled={busy}
              className="rounded-full border border-stone-300 bg-stone-50 px-4 py-1.5 text-xs text-stone-600 disabled:opacity-50"
            >
              没意见（弃权）
            </button>
          </div>
          {delegators.length > 0 && (
            <label className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-stone-600">
              表态身份
              <select
                data-testid="on-behalf-select"
                value={onBehalfOf}
                onChange={(event) => setOnBehalfOf(event.target.value)}
                className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs"
              >
                <option value="">代表我自己</option>
                {delegators.map((item) => (
                  <option key={item.delegator_id} value={item.delegator_id}>
                    代表 {item.delegator_name}（受托）
                  </option>
                ))}
              </select>
              {onBehalfOf && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">
                  将带“代”字徽章
                </span>
              )}
            </label>
          )}
        </section>
      )}

      {lastPause && issue && !["PAUSED", "PAUSED_REPORT", "CLOSED"].includes(issue.current_stage) && (
        <div data-testid="resume-brief" className="mt-4 rounded-2xl border border-amber-300 bg-amber-50/80 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-amber-900">上次休会遗留的待办</h2>
            <span className="text-[11px] text-amber-900/60">
              {new Date(lastPause.created_at).toLocaleDateString("zh-CN")}
            </span>
          </div>
          <p className="mt-1 text-xs text-amber-900/70">吵归吵，事情一直在往前走。复会先看这里：</p>
          <ul className="mt-2 space-y-1 text-sm">
            {lastPause.reached_consensus.slice(0, 3).map((item, index) => (
              <li key={`c-${index}`}>达成：{item.condition}</li>
            ))}
            {lastPause.unresolved.slice(0, 3).map((item, index) => (
              <li key={`u-${index}`}>卡点：{item.description}</li>
            ))}
          </ul>
          {lastPause.missing_info && (
            <p className="mt-2 rounded-lg bg-white/70 p-2 text-xs leading-5 text-amber-900">
              会前准备：{lastPause.missing_info}
            </p>
          )}
        </div>
      )}

      <div className="mt-4 space-y-4">
        {interestMetrics.length > 0 && ["POSITIONING", "HYBRIDIZING"].includes(issue?.current_stage ?? "") && (
          <InterestMetricsCard
            metrics={interestMetrics}
            values={interestValues}
            gaps={interestGaps}
            cardCount={interestCardCount}
            disabled={!isMember || frozen || isMuted || metricsBusy}
            onChange={(metricId, value) =>
              setInterestValues((previous) =>
                previous.map((item) => (item.id === metricId ? { ...item, value } : item))
              )
            }
          />
        )}
        {divergence && (
          <DivergenceMapCard
            nodes={divergence.nodes}
            summary={buildFramingSummary(divergence.nodes)}
            stageVersion={divergence.stage_version}
          />
        )}
        {pauseReport && <PauseReportCard report={pauseReport} />}
        {bundles.length > 0 && (
          <BundleBoard
            bundles={bundles}
            busy={busy}
            canManage={professionalMode}
            stage={issue?.current_stage ?? ""}
            threshold={bundleThreshold}
            absenteeNote={absenteeNote}
            onEvaluate={evaluateBundle}
            onCheck={checkBundle}
          />
        )}
        {bundleNotice && (
          <p className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">
            {bundleNotice}
          </p>
        )}
      </div>

      {authReady && !userId && (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          你正在以访客身份查看公开议题，消息流只读。登录后可加入议题、发言并提交立场卡。{" "}
          <Link
            href={`/login?redirectTo=${encodeURIComponent(`/issue/${issueId}/room`)}`}
            className="font-medium underline underline-offset-2"
          >
            去登录 / 快速注册 →
          </Link>
        </p>
      )}

      <section data-testid="message-stream" className="mt-5 space-y-3">
        {hasMoreHistory && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={historyBusy}
              data-testid="load-history"
              className="rounded-full border border-orange-200 bg-white px-4 py-1.5 text-xs text-stone-600 disabled:opacity-50"
            >
              {historyBusy ? "正在加载历史消息…" : "查看历史消息"}
            </button>
          </div>
        )}
        {messages.length >= 100 && (
          <p className="text-center text-[11px] text-stone-400">
            为保证手机流畅，首屏只展示最近 100 条；更多内容请点上方“查看历史消息”。
          </p>
        )}
        {messages.length === 0 && (
          <div
            data-testid="empty-messages"
            className="rounded-2xl border border-dashed border-orange-200 bg-white/70 p-6 text-center"
          >
            <div className="mx-auto w-fit">
              <XiaoyiFace size={56} />
            </div>
            <p className="mt-3 text-sm text-stone-600">各位邻居，关于此事，您最关心的是什么？</p>
            <p className="mt-1 text-xs text-black/40">
              点击下方输入框说说吧；不想写长文，也可以先用“快速表态”。
            </p>
          </div>
        )}
        {messages.map((message) => {
          const payload = (message.payload ?? {}) as Record<string, unknown>;
          const compromise = normalizeCompromiseSuggestion(payload);
          const senderOfficial = message.sender_id ? officialMap[message.sender_id] : undefined;
          const officialRole =
            senderOfficial ?? (payload.official === true ? String(payload.official_role ?? "committee") : null);
          const isHostMessage = payload.author_name === "小议" || payload.host_ai === true;
          const baseAvatar = avatars[message.sender_id ?? ""] ?? avatarFromSeed(message.sender_id ?? message.id);
          const delegatedTo = message.sender_id
            ? delegations.find((item) => item.delegator_id === message.sender_id)
            : undefined;
          return (
            <article
              key={message.id}
              className={`flex items-start gap-2.5 transition-opacity ${
                outbox[message.id] ? "opacity-60" : "opacity-100"
              }`}
              data-testid={outbox[message.id] ? "optimistic-message" : undefined}
            >
              <div className="mt-0.5 shrink-0" data-testid="message-avatar" aria-hidden="true">
                {isHostMessage ? (
                  <XiaoyiFace size={34} />
                ) : (
                  <AvatarFigure avatar={baseAvatar} size={34} officialRole={officialRole} />
                )}
                {delegatedTo && (
                  <span
                    data-testid="delegation-badge"
                    title={`已委托给 ${delegatedTo.delegate_name}`}
                    className="mt-0.5 block text-center text-[9px] leading-3 text-amber-700"
                  >
                    已委托
                  </span>
                )}
              </div>
              <div
                data-testid={`message-${message.message_type}`}
                className={
                  message.message_type === "system"
                    ? isHostMessage
                      ? "min-w-0 flex-1 rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-xs text-black/60"
                      : "min-w-0 flex-1 rounded-xl border border-dashed border-black/20 bg-white/60 p-3 text-xs text-black/60"
                    : "min-w-0 flex-1 rounded-xl border border-black/10 bg-white p-3 text-sm"
                }
              >
                <header className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-black/40">
                  <span>
                    {message.message_type === "system"
                      ? typeof payload.author_name === "string"
                        ? String(payload.author_name)
                        : "系统"
                      : senderLabel(message, userId)}
                  </span>
                  <span>{new Date(message.created_at).toLocaleTimeString("zh-CN")}</span>
                  {payload.author_name === "小议" && (
                    <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-teal-700">AI 主持</span>
                  )}
                  {payload.official === true && (
                    <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-red-700">官方</span>
                  )}
                  {message.message_type !== "system" && senderOfficial && (
                    <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-red-700">
                      {senderOfficial === "property_management" ? "物业" : "居委会"}
                    </span>
                  )}
                  {message.message_type !== "system" && delegatedTo && (
                    <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-stone-600">
                      已委托给 {delegatedTo.delegate_name}
                    </span>
                  )}
                  {typeof payload.on_behalf_of_name === "string" && (
                    <span
                      data-testid="on-behalf-badge"
                      className="rounded-full bg-amber-100 px-1.5 py-0.5 text-amber-800"
                    >
                      代 · {payload.on_behalf_of_name}
                    </span>
                  )}
                  {message.message_type === "position_card" && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700">已发布</span>
                  )}
                  <span className="ml-auto flex items-center gap-1">
                    <SpeakButton
                      text={message.body ?? ""}
                      supported={ttsSupported}
                      active={speakingId === message.id}
                      onSpeak={() => speak(message.body ?? "", message.id)}
                      onStop={stopSpeaking}
                    />
                    {message.message_type !== "system" && (
                    <span className="relative flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="message-menu"
                        onClick={() => setMessageMenuId(messageMenuId === message.id ? null : message.id)}
                        className="rounded-full px-1.5 py-0.5 text-[11px] text-black/30 hover:bg-black/5 hover:text-black/60"
                        aria-label="消息操作"
                      >
                        ···
                      </button>
                      {messageMenuId === message.id && (
                        <span className="flex flex-wrap items-center gap-1 rounded-full border border-orange-200 bg-white px-2 py-1 shadow-sm">
                          {message.sender_id === userId && (
                            <button
                              type="button"
                              onClick={() => withdrawMessage(message.id)}
                              className="rounded-full px-2 py-0.5 text-[11px] text-stone-600 hover:bg-stone-100"
                            >
                              撤回
                            </button>
                          )}
                          {canManage && message.sender_id && message.sender_id !== userId && (
                            <>
                              <button
                                type="button"
                                onClick={() => moderateMessage("warn", message.sender_id as string)}
                                className="rounded-full px-2 py-0.5 text-[11px] text-amber-700 hover:bg-amber-50"
                              >
                                警告
                              </button>
                              {mutedUsers.includes(message.sender_id) ? (
                                <button
                                  type="button"
                                  onClick={() => moderateMessage("unmute", message.sender_id as string)}
                                  className="rounded-full px-2 py-0.5 text-[11px] text-teal-700 hover:bg-teal-50"
                                >
                                  解除禁言
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => moderateMessage("mute", message.sender_id as string)}
                                  className="rounded-full px-2 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50"
                                >
                                  禁言
                                </button>
                              )}
                            </>
                          )}
                        </span>
                      )}
                    </span>
                  )}
                  </span>
                </header>

                {compromise ? (
                  <CompromiseCard suggestion={compromise} />
                ) : payload.kind === "community_memory" ? (
                  <div data-testid="community-memory" className="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
                    <p className="text-xs font-medium text-rose-900">{String(payload.title ?? "社区大事记")}</p>
                    <p className="mt-1 text-sm leading-6 text-rose-900/80">{String(payload.poem ?? message.body ?? "")}</p>
                    {payload.closing ? (
                      <p className="mt-2 text-[11px] text-rose-800/70">{String(payload.closing)}</p>
                    ) : null}
                  </div>
                ) : payload.kind === "npc_voice" ? (
                  <div data-testid="npc-voice" className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11px] text-amber-900">
                        缺席方视角
                      </span>
                      <span className="text-xs font-medium text-amber-900">{String(payload.role ?? "第三方")}</span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-amber-950">{String(payload.concern ?? "")}</p>
                    <p className="mt-2 rounded-lg bg-white/70 p-2 text-sm font-medium text-amber-900">
                      小议追问：{String(payload.question ?? "")}
                    </p>
                    {Array.isArray(payload.risks) && payload.risks.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {payload.risks.map((risk, index) => (
                          <li key={index} className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-900">
                            {String(risk)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : message.message_type === "position_card" && payload.quick_stance === true ? (
                  <div data-testid="quick-stance-message" className="flex flex-wrap items-center gap-2 text-sm">
                    <span
                      className={
                        payload.stance === "support"
                          ? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800"
                          : payload.stance === "oppose"
                            ? "rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-800"
                            : "rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600"
                      }
                    >
                      {String(payload.position ?? message.body ?? "")}
                    </span>
                    <span className="text-xs text-black/50">理由：{String(payload.reasons ?? "")}</span>
                    <span className="rounded-full border border-orange-200 px-1.5 py-0.5 text-[10px] text-orange-700">
                      快速表态
                    </span>
                  </div>
                ) : message.message_type === "position_card" ? (
                  <details open data-testid="position-card-message">
                    <summary className="cursor-pointer text-sm font-medium">立场卡</summary>
                    <dl className="mt-2 space-y-2 text-sm">
                      <div>
                        <dt className="text-xs text-black/40">我主张</dt>
                        <dd>{String(payload.position ?? message.body ?? "")}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-black/40">理由</dt>
                        <dd>{String(payload.reasons ?? "")}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-black/40">可接受的条件边界</dt>
                        <dd>
                          <ul className="list-disc pl-5">
                            {(Array.isArray(payload.acceptable_boundaries)
                              ? payload.acceptable_boundaries
                              : []
                            ).map((item, index) => (
                              <li key={index}>{String(item)}</li>
                            ))}
                          </ul>
                        </dd>
                      </div>
                    </dl>
                  </details>
                ) : (
                  <p className="whitespace-pre-wrap">{message.body}</p>
                )}
                {outbox[message.id] && (
                  <p className="mt-1 text-[10px] leading-4 text-black/40" data-testid="optimistic-status">
                    {outbox[message.id] === "sending" ? (
                      "发送中…"
                    ) : (
                      <button
                        type="button"
                        onClick={() => retryMessage(message.id)}
                        className="font-medium text-rose-600 underline decoration-dotted"
                      >
                        发送失败 · 点此重试
                      </button>
                    )}
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {isOfficial && announcementOpen && (
        <section className="mt-4 rounded-2xl border border-red-200 bg-red-50/70 p-4">
          <h2 className="text-sm font-medium text-red-900">以官方身份发布公告</h2>
          <p className="mt-1 text-xs text-red-900/70">
            例如：维修基金余额公告、政策文件、施工安排。公告会带“官方”标识，方便居民识别。
          </p>
          <textarea
            value={announcementText}
            onChange={(event) => setAnnouncementText(event.target.value)}
            rows={3}
            placeholder="填写公告内容…"
            className="mt-2 w-full rounded-lg border border-red-200 p-2 text-sm outline-none focus:border-red-400"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={sendAnnouncement}
              disabled={busy || !announcementText.trim()}
              className="rounded-full bg-red-700 px-3 py-1.5 text-xs text-white disabled:opacity-50"
            >
              发布公告
            </button>
            <button
              type="button"
              onClick={() => {
                setAnnouncementOpen(false);
                setAnnouncementText("");
              }}
              className="rounded-full border border-red-200 bg-white px-3 py-1.5 text-xs"
            >
              取消
            </button>
          </div>
        </section>
      )}

      {isMuted && (
        <p
          data-testid="muted-banner"
          className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800"
        >
          你已被主持人设为只读：仍可查看全部消息，但暂时不能发言、表态或发布立场卡。请联系主持人解除。
        </p>
      )}

      {!authReady ? (
        <div className="safe-bottom sticky bottom-0 z-30 mt-5 rounded-2xl border border-orange-100 bg-[#fffbf5]/95 p-3 text-xs text-stone-400 shadow-lg backdrop-blur">
          正在确认登录状态…
        </div>
      ) : !userId ? (
        <section
          data-testid="guest-composer"
          className="safe-bottom sticky bottom-0 z-30 mt-5 rounded-2xl border border-orange-100 bg-[#fffbf5]/95 p-3 shadow-lg backdrop-blur"
        >
          <div className="flex items-center gap-2">
            <input
              readOnly
              value=""
              placeholder="访客只读：登录后即可发言"
              aria-label="访客只读，请先登录"
              onClick={() => setNotice("请先登录后再参与讨论。")}
              className="w-full cursor-pointer rounded-xl border border-orange-100 bg-stone-50 px-3 py-2 text-sm text-stone-400 outline-none"
            />
            <button
              type="button"
              onClick={() => setNotice("请先登录后再参与讨论。")}
              className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-medium text-white"
            >
              发送
            </button>
          </div>
          <div className="room-toolbar mt-3 flex flex-wrap gap-2">
            {["我的议小伴", "整理立场卡", "查依据"].map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => setNotice("请先登录后再使用「" + label + "」。")}
                className="rounded-full border border-black/15 px-3 py-1.5 text-xs text-stone-500 hover:border-orange-300"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
            <span>访客只读：可以查看公开议题的讨论，不能发言、快速表态或查依据。</span>
            <Link
              href={`/login?redirectTo=${encodeURIComponent(`/issue/${issueId}/room`)}`}
              className="font-medium text-orange-700 underline underline-offset-2"
            >
              登录后参与 →
            </Link>
          </div>
        </section>
      ) : (
      <form
        onSubmit={sendMessage}
        style={keyboardOffset > 0 ? { transform: `translateY(-${keyboardOffset}px)` } : undefined}
        className="room-composer safe-bottom sticky bottom-0 z-30 mt-5 rounded-2xl border border-orange-100 bg-[#fffbf5]/95 p-3 shadow-lg backdrop-blur"
      >
        {!professionalMode && (isMember || isHost) && !frozen && !isMuted && (
          <div className="mb-2 flex items-center justify-between gap-2" data-testid="simple-quick-stance">
            <span className="text-[11px] text-stone-500">不想打字，也可以直接表态</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                aria-label="支持"
                onClick={() => submitQuickStance("support")}
                disabled={busy}
                className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm disabled:opacity-50"
              >
                👍
              </button>
              <button
                type="button"
                aria-label="反对"
                onClick={() => submitQuickStance("oppose")}
                disabled={busy}
                className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-sm disabled:opacity-50"
              >
                👎
              </button>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2">
          {!professionalMode && (
            <button
              type="button"
              data-testid="composer-more"
              aria-label="展开更多议事工具"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-white text-xl text-stone-600"
            >
              {moreOpen ? "−" : "＋"}
            </button>
          )}
          <HoldToTalkButton
            disabled={frozen || isMuted}
            onFinal={(value) => {
              setText((prev) => (prev.trim() ? `${prev} ${value}` : value));
              setNotice("语音识别完成，已填入输入框，可继续修改。");
            }}
          />
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onFocus={(event) => {
              const input = event.currentTarget;
              window.setTimeout(() => input.scrollIntoView({ block: "center", behavior: "smooth" }), 280);
            }}
            placeholder={isMuted ? "你已被设为只读" : frozen ? "议题已冻结，暂不能发言" : "说点什么…"}
            disabled={isMuted}
            className="w-full rounded-xl border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400 disabled:bg-stone-100 disabled:text-stone-400"
          />
          <button
            type="submit"
            disabled={busy || isMuted || (Boolean(userId) && (!membershipLoaded || !isMember))}
            className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            发送
          </button>
        </div>
        {isHost && professionalMode && (
          <label className="mt-2 flex items-center gap-2 text-xs text-black/50">
            <input type="checkbox" checked={asSystem} onChange={(event) => setAsSystem(event.target.checked)} />
            以系统消息发送
          </label>
        )}

        <div className="room-toolbar mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="companion-open"
            onClick={() => {
              setCompanionStartMode("advise");
              setCompanionOpen(true);
            }}
            disabled={Boolean(userId) && (!membershipLoaded || !isMember)}
            className="rounded-full px-2.5 py-1 text-xs text-orange-800 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            我的议小伴
          </button>
          <button
            type="button"
            onClick={() => {
              setKbOpen((open) => !open);
              setDraftOpen(false);
            }}
            disabled={Boolean(userId) && (!membershipLoaded || !isMember)}
            className="rounded-full px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            查依据
          </button>

          {(professionalMode || moreOpen) && !isOfficial && (
            <button
              type="button"
              onClick={() => {
                setDraftOpen((open) => !open);
                setKbOpen(false);
              }}
              disabled={Boolean(userId) && (!membershipLoaded || !isMember)}
              className="rounded-full border border-black/15 px-3 py-1.5 text-xs hover:border-black/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              整理立场卡
            </button>
          )}
          {(professionalMode || moreOpen) && (
            <button
              type="button"
              onClick={searchIcebreaker}
              disabled={busy || (Boolean(userId) && (!membershipLoaded || !isMember))}
              className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs text-teal-900 hover:border-teal-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              破冰案例
            </button>
          )}
          {(professionalMode || moreOpen) && !isOfficial && (
            <button
              type="button"
              onClick={() => {
                setStressOpen((open) => !open);
                setDraftOpen(false);
                setKbOpen(false);
              }}
              disabled={
                !["POSITIONING", "HYBRIDIZING"].includes(issue?.current_stage ?? "") ||
                (Boolean(userId) && (!membershipLoaded || !isMember))
              }
              className="rounded-full border border-black/15 px-3 py-1.5 text-xs hover:border-black/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              压力测试
            </button>
          )}
          {professionalMode && (
            <>
              <button
                type="button"
                data-testid="room-nudge"
                onClick={nudgeRoom}
                disabled={busy}
                className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 disabled:opacity-40"
              >
                催办大家
              </button>
              <button
                type="button"
                data-testid="sandbox-open"
                onClick={() => {
                  setCompanionStartMode("sandbox");
                  setCompanionOpen(true);
                }}
                className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs text-teal-900"
              >
                开启沙盘演练
              </button>
            </>
          )}
        </div>
      </form>
      )}

      {error && (
        <p data-testid="room-error" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <div
          data-testid="room-notice"
          className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          <p>{notice}</p>
          <Link
            href="/console/admin?ai=exhausted"
            className="mt-1 inline-block text-xs font-medium underline"
          >
            若你是主持人，前往【系统设置 · AI 模型】配置 →
          </Link>
        </div>
      )}

      {draftOpen && (
        <section data-testid="position-draft-panel" className="mt-4 rounded-xl border border-black/10 bg-white p-4">
          <h2 className="text-sm font-medium">整理立场卡</h2>
          <p className="mt-1 text-xs text-black/50">写下你的原话，AI 帮忙整理，发布前由你逐项确认。</p>
          <textarea
            value={rawInput}
            onChange={(event) => setRawInput(event.target.value)}
            rows={3}
            placeholder="例如：我同意地面车位轮换。理由是固定车位对新车不公平。可接受的条件：老住户优先抽签。"
            className="mt-3 w-full rounded-lg border border-black/15 p-2 text-sm outline-none focus:border-black/40"
          />
          <button
            type="button"
            onClick={createDraft}
            disabled={busy || !rawInput.trim()}
            className="mt-2 rounded-lg border border-black/20 px-3 py-1.5 text-xs disabled:opacity-50"
          >
            整理成立场卡草稿
          </button>

          {draftLoading && (
            <SteppedLoader
              title="AI 正在整理，请稍候"
              steps={[
                "正在理解你的原话…",
                "正在提取主张与理由…",
                "正在识别可接受的条件边界…",
                "正在生成草稿（不代你表态）…",
              ]}
            />
          )}

          {draft && (
            <div className="mt-4 space-y-3 rounded-lg border border-dashed border-black/20 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">草稿</span>
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    draftSource === "llm" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600"
                  }`}
                >
                  {draftSource === "llm" ? "AI 整理" : "规则归类"}
                </span>
                <span className="text-black/50">逐项确认后才会发布</span>
              </div>
              {draftFallback && <p className="text-[11px] text-amber-700">说明：{draftFallback}</p>}
              <label className="block text-xs text-black/50">
                我主张
                <input
                  value={draft.position}
                  onChange={(event) => setDraft({ ...draft, position: event.target.value })}
                  className="mt-1 w-full rounded-lg border border-black/15 px-2 py-1.5 text-sm"
                />
              </label>
              <label className="block text-xs text-black/50">
                理由
                <textarea
                  value={draft.reasons}
                  onChange={(event) => setDraft({ ...draft, reasons: event.target.value })}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-black/15 px-2 py-1.5 text-sm"
                />
              </label>
              <label className="block text-xs text-black/50">
                可接受的条件边界（每行一条）
                <textarea
                  value={draft.boundaries}
                  onChange={(event) => setDraft({ ...draft, boundaries: event.target.value })}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-black/15 px-2 py-1.5 text-sm"
                />
              </label>
              <p className="text-xs text-black/50">{draft.note}</p>
              {bufferHint && (
                <p data-testid="buffer-hint" className="rounded-lg border border-teal-200 bg-teal-50 p-2 text-xs leading-5 text-teal-900">
                  缓冲提示：{bufferHint}
                </p>
              )}
              {delegators.length > 0 && (
                <label className="flex flex-wrap items-center gap-2 text-xs text-black/60">
                  发布身份
                  <select
                    data-testid="on-behalf-select-draft"
                    value={onBehalfOf}
                    onChange={(event) => setOnBehalfOf(event.target.value)}
                    className="rounded-lg border border-black/15 bg-white px-2 py-1 text-xs"
                  >
                    <option value="">代表我自己</option>
                    {delegators.map((item) => (
                      <option key={item.delegator_id} value={item.delegator_id}>
                        代表 {item.delegator_name}（受托）
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <AiDisclaimer />
              <button
                type="button"
                onClick={publishDraft}
                disabled={busy}
                className="rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                我已逐项确认，发布立场卡
              </button>
            </div>
          )}
        </section>
      )}

      {kbOpen && (
        <section data-testid="kb-panel" className="mt-4 rounded-xl border border-black/10 bg-white p-4">
          <h2 className="text-sm font-medium">依据与案例</h2>
          {icebreakerLoading && <p className="mt-2 text-xs text-stone-500">正在把案例拆成可借鉴的谈判路线图…</p>}
          {icebreaker && (
            <div data-testid="icebreaker-roadmap" className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] text-white">利益妥协路线图</span>
                <strong className="text-sm text-teal-950">{icebreaker.roadmap.headline}</strong>
              </div>
              <p className="mt-1 text-xs leading-5 text-teal-900/75">当时的死结：{icebreaker.roadmap.deadlock}</p>
              <ol className="mt-2 space-y-1.5 text-sm text-teal-950">
                {icebreaker.roadmap.steps.map((step, index) => (
                  <li key={index} className="flex gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] text-white">
                      {index + 1}
                    </span>
                    <span>
                      <strong>{step.action}</strong>
                      <span className="text-teal-900/75">：{step.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-2 rounded-lg bg-white/70 p-2 text-xs leading-5 text-teal-900">
                可以借鉴：{icebreaker.roadmap.takeaway}
              </p>
              {icebreaker.fallback_reason && (
                <p className="mt-1 text-[10px] text-amber-700">说明：{icebreaker.fallback_reason}</p>
              )}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              value={kbQuery}
              onChange={(event) => setKbQuery(event.target.value)}
              placeholder="例如：加装电梯费用分摊规定"
              className="min-w-[200px] flex-1 rounded-lg border border-black/15 px-3 py-2 text-sm"
            />
            <select
              value={kbLayer}
              onChange={(event) => setKbLayer(event.target.value)}
              className="rounded-lg border border-black/15 px-2 py-2 text-sm"
            >
              <option value="">全部三层</option>
              <option value="normative">规范层</option>
              <option value="case">案例层</option>
              <option value="procedural">程序层</option>
            </select>
            <button
              type="button"
              onClick={searchKb}
              disabled={busy || kbQuery.trim().length < 2}
              className="rounded-lg border border-black/20 px-3 py-2 text-sm disabled:opacity-50"
            >
              检索
            </button>
          </div>

          {kbLoading && (
            <SteppedLoader
              title="正在检索真实知识库"
              steps={["正在把问题转成向量…", "正在规范/案例/程序三层比对…", "正在整理原文出处…"]}
            />
          )}

          {kbResult?.insufficient_evidence && <InsufficientEvidence />}

          {kbResult && !kbResult.insufficient_evidence && (
            <div className="mt-3 space-y-4">
              {kbResult.policy_lead && (
                <div
                  data-testid="kb-local-policy-lead"
                  className="rounded-2xl border border-orange-200 bg-orange-50/80 p-3"
                >
                  <p className="text-[11px] font-medium text-orange-800">土规矩优先 · 本小区规约排在最前</p>
                  <p className="mt-1 text-xs leading-5 text-orange-900/90">{kbResult.policy_lead}</p>
                </div>
              )}
              <p className="text-[11px] text-black/40">
                检索方式：{kbResult.retrieval === "vector" ? "向量相似度" : "关键词回退"} · 命中{" "}
                {kbResult.results.length} 条
              </p>
              {groupedKb.map(({ layer, rows }) =>
                rows.length === 0 ? null : (
                  <div key={layer}>
                    <h3 className="text-xs font-medium text-black/50">{LAYER_LABELS[layer]}</h3>
                    <ul className="mt-1 space-y-2">
                      {rows.map((row) => (
                        <CitationAnchor
                          key={row.id}
                          entryId={row.id}
                          title={row.title}
                          sourceRef={row.source_ref}
                          content={row.content}
                          similarity={row.similarity}
                          layer={row.layer}
                          aiGenerated={row.ai_generated}
                          verified={row.verified}
                        />
                      ))}
                    </ul>
                  </div>
                )
              )}
              <KbSourceNote />
            </div>
          )}
        </section>
      )}

      {stressOpen && (
        <section data-testid="stress-test-form" className="mt-4 rounded-xl border border-black/10 bg-white p-4">
          <h2 className="text-sm font-medium">压力测试</h2>
          <p className="mt-1 text-xs text-black/50">
            只针对你自己的立场，检查是否经得起追问；系统不会判定对错，也不会建议你让步。
          </p>
          {ownCardId ? (
            <p className="mt-2 text-xs text-black/60">将使用你最近发布的立场卡进行压力测试。</p>
          ) : (
            <textarea
              value={stressRaw}
              onChange={(event) => setStressRaw(event.target.value)}
              rows={3}
              placeholder="还没有已发布的立场卡时，可以先写下你的主张与可接受条件。"
              className="mt-2 w-full rounded-lg border border-black/15 p-2 text-sm outline-none focus:border-black/40"
            />
          )}
          <button
            type="button"
            onClick={runStressTest}
            disabled={busy || (!ownCardId && !stressRaw.trim())}
            className="mt-2 rounded-lg border border-black/20 px-3 py-1.5 text-xs disabled:opacity-50"
          >
            开始压力测试
          </button>
          {stressResult && (
            <div className="mt-3">
              {stressSource && (
                <p className="mb-2 text-[11px] text-black/40">
                  追问来源：{stressSource === "llm" ? "AI 结合你的议见分身偏好生成" : "规则版追问"}
                </p>
              )}
              <StressTestPanel result={stressResult} />
            </div>
          )}
        </section>
      )}
      <XiaoyiMascot
        state={mascotState}
        speech={mascotSpeech}
        speechKey={mascotSpeechKey}
        keyboardOffset={keyboardOffset}
        onOpenCompanion={() => setCompanionOpen(true)}
        mood={mascotMood}
      />
      <CompanionDrawer
        issueId={issueId}
        open={companionOpen}
        onClose={() => setCompanionOpen(false)}
        onFill={fillFromCompanion}
        allowSandbox={professionalMode}
        startMode={companionStartMode}
      />
      <Confetti trigger={celebrating ? issueId : null} />
    </main>
  );
}