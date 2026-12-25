"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { Issue, RoomMessage } from "@/lib/types/db";
import type { IssueStage } from "@/lib/stage-machine";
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
import { EmergencyPanel } from "@/components/room/emergency-panel";
import { PrecedentHint } from "@/components/room/precedent-hint";
import { ProcurementCard } from "@/components/room/procurement-card";
import { RoomRightRail, type RoomAttachmentItem } from "@/components/room/room-right-rail";
import { XiaoyiFace, XiaoyiMascot, type MascotMood, type MascotState } from "@/components/room/xiaoyi-mascot";
import { Confetti } from "@/components/confetti";
import { heatFromBodies } from "@/lib/sentiment";
import { dedupeOnBehalfMessages } from "@/lib/room-dedupe";
import { useCompanionName } from "@/lib/companion-name";
import { PositionCompanionWizard } from "@/components/room/position-companion-wizard";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";
import { firstSentenceTemplates } from "@/lib/cold-start";

/** 未读消息超过该阈值时，议见厅顶部出现「小议帮你划重点」胶囊 */
const SUMMARY_THRESHOLD = 20;

/** 第四十四阶段：三栏宽度偏好（localStorage）与拖拽边界 */
const PANEL_PREF_KEY = "yijian.room-panels";

function clampPanel(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** 左栏成员列表的身份标签 */
const STAKEHOLDER_LABEL: Record<string, string> = {
  resident: "居民",
  committee: "居委会",
  property_management: "物业",
  expert: "专家",
  observer: "旁听",
};

/** 输入框占位随阶段变化，让居民知道此刻该说什么 */
function composerPlaceholder(stage?: IssueStage | null): string {
  switch (stage) {
    case "FRAMING":
      return "说说您最关心的事…";
    case "POSITIONING":
      return "您的主张是什么？底线在哪里？";
    case "HYBRIDIZING":
      return "您对该方案有什么意见？";
    case "CONSOLIDATING":
      return "对谈拢卡还有什么补充？";
    case "PAUSED":
    case "PAUSED_REPORT":
      return "休会中，可以补充事实或留下想法…";
    default:
      return "说点什么…";
  }
}

/** 雷区预警：本社区历史相似议题（含上次卡点） */
interface RoomMemory {
  issue_id: string;
  title: string;
  month_label: string;
  blocked_point: string;
  url: string;
}

/** 按议题 ID + 卡点内容双重去重，避免同一条雷区提示重复出现 */
function dedupeMemories(list: RoomMemory[]): RoomMemory[] {
  const seenIssue = new Set<string>();
  const seenPoint = new Set<string>();
  const result: RoomMemory[] = [];
  for (const memory of list) {
    if (seenIssue.has(memory.issue_id)) continue;
    const point = (memory.blocked_point ?? "").trim();
    if (point && seenPoint.has(point)) continue;
    seenIssue.add(memory.issue_id);
    if (point) seenPoint.add(point);
    result.push(memory);
  }
  return result;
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
import { BottomSheet } from "@/components/room/bottom-sheet";
import type { XiaoyiCardAction } from "@/components/room/xiaoyi-card";
import {
  buildBreakthroughLine,
  buildSoftOpposition,
  detectOppositionHelp,
  isNegativeUtterance,
  shouldOfferBreakthrough,
} from "@/lib/xiaoyi-intent";
import { HostMenu } from "@/components/room/host-menu";
import { SharePosterButton } from "@/components/room/share-poster";
import { AiDisclaimer, KbSourceNote, RealtimeBanner } from "@/components/room/trust-notes";
import { useDraftAutosave, clearDraft } from "@/lib/use-draft-autosave";
import { useKeyboardOffset } from "@/lib/use-keyboard-offset";
import { SERVICE_LAYER_ENABLED } from "@/lib/agent-persona";
import { useSpeech } from "@/lib/use-speech";
import { isAssistantDirected } from "@/lib/intent-router";
import type { ActionCard } from "@/lib/agent-router";
import { SpeakButton } from "@/components/room/speak-button";
import {
  buildOptimisticMessage,
  settleOptimistic,
  type OutboxState,
} from "@/lib/optimistic";
import {
  attachmentFromPayload,
  attachmentUrl,
  formatFileSize,
  resolveAttachmentKind,
  validateAttachment,
} from "@/lib/attachments";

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

export function RoomClient({
  issueId,
  embedded = false,
  onAskCompanion,
}: {
  issueId: string;
  embedded?: boolean;
  /** 嵌入议题群时点「问小议」：切换到议小伴并把上下文设为当前议题 */
  onAskCompanion?: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const { name: companionName } = useCompanionName(userId);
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
  // 第四十三阶段：富媒体（+ 菜单、图片/文件）、大屏投影模式与图片全屏预览
  const [projector, setProjector] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [asSystem, setAsSystem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [masterReply, setMasterReply] = useState<{
    intentLabel: string;
    text: string;
    sourceLabel: string;
    communityName?: string | null;
    contextLabel?: string;
    cards: ActionCard[];
    error?: boolean;
  } | null>(null);
  const [masterBusy, setMasterBusy] = useState(false);
  // 第五十八阶段：拍照即报事——一键把识别结果转成正式议题
  const [photoCreateBusy, setPhotoCreateBusy] = useState<string | null>(null);
  const [photoCreated, setPhotoCreated] = useState<Record<string, string>>({});
  // 第五十八阶段：极简语音代办——按住说话直接问议小伴，回复自动语音播报
  const [voiceAskMode, setVoiceAskMode] = useState(false);
  const [voiceAsk, setVoiceAsk] = useState<{ question: string; reply: string; loading: boolean } | null>(null);
  // 第五十九阶段：沉默的旁观者——匿名表态
  const [anonymousOpen, setAnonymousOpen] = useState(false);
  const [anonymousStance, setAnonymousStance] = useState<"support" | "oppose" | "neutral">("neutral");
  const [anonymousNote, setAnonymousNote] = useState("");
  const [anonymousBusy, setAnonymousBusy] = useState(false);
  const [anonymousNotice, setAnonymousNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 第二十阶段：乐观更新发件箱（temp id → 发送中 / 失败）
  const [outbox, setOutbox] = useState<Record<string, OutboxState>>({});
  const retryRef = useRef<
    Map<
      string,
      {
        kind: "text" | "stance" | "attachment";
        body?: string;
        messageType?: string;
        stance?: "support" | "oppose" | "abstain";
        onBehalfOf?: string;
        file?: File;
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
        if (active) setMemories(dedupeMemories(payload?.memories ?? []));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [issueId]);

  // 第四十九阶段：进厅不再刷欢迎卡；地图 / 方案包生成只点亮右侧工具红点，不占用聊天流

  const [isHost, setIsHost] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const frozen = issue ? issue.current_stage === "PAUSED" || issue.current_stage === "CLOSED" : false;
  // 去重后的雷区提示：同一议题 / 同一卡点只保留一条，多条时合并成一句
  const uniqueMemories = dedupeMemories(memories);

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
  // 第五十一阶段：谈拢卡逐条确认 + 阶段任务的本地视角
  const [consensus, setConsensus] = useState<{
    cardId: string | null;
    items: Array<{ key: string; group: string; text: string }>;
    myKeys: string[];
    fully: boolean;
    status: string | null;
  } | null>(null);
  const [bundlesOpened, setBundlesOpened] = useState(false);
  // 第三十九阶段：沉浸式对话流的抽屉与卡片状态
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  // 第四十四阶段：桌面三栏 Workbench——左右栏可拖拽调宽，宽度记在本地
  const [leftCollapsed, setLeftCollapsed] = useState(embedded);
  const [leftWidth, setLeftWidth] = useState(240);
  const [rightWidth, setRightWidth] = useState(320);
  const [isDesktop, setIsDesktop] = useState(false);
  const widthPrefsLoadedRef = useRef(false);
  // 第四十五阶段：专注模式——桌面端收起左右两栏，聊天流放宽居中
  const [focus, setFocus] = useState(false);
  const preFocusRef = useRef<{ leftCollapsed: boolean; rightOpen: boolean } | null>(null);
  // 小议生成新的工具 / 建议时，悬浮球亮起红点；用户打开右栏或点开气泡后熄灭
  const [xiaoyiDot, setXiaoyiDot] = useState(false);
  const [sheet, setSheet] = useState<null | "metrics" | "map" | "bundles" | "pause">(null);
  const negativeStreakRef = useRef(0);
  const lastOfferAtRef = useRef(0);
  const cardSeqRef = useRef(0);
  const seenCardRef = useRef<Set<string>>(new Set());

  // 打开过一次方案包，即视为完成“打开方案包”任务
  useEffect(() => {
    if (sheet === "bundles") setBundlesOpened(true);
  }, [sheet]);

  // 分歧地图更新：不再往聊天流塞播报卡，只在右侧工具入口亮红点
  useEffect(() => {
    if (!divergence || !userId || seenCardRef.current.has("map")) return;
    seenCardRef.current.add("map");
    setXiaoyiDot(true);
  }, [divergence, userId]);

  // 方案包生成：同样只亮红点，等居民自己点开右栏查看
  useEffect(() => {
    if (bundles.length === 0 || !userId || seenCardRef.current.has("bundles")) return;
    seenCardRef.current.add("bundles");
    setXiaoyiDot(true);
  }, [bundles, userId]);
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
  const [stressOpen, setStressOpen] = useState(false);  const [stressRaw, setStressRaw] = useState("");
  const [stressResult, setStressResult] = useState<StressTestPayload | null>(null);
  const [bundleNotice, setBundleNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [realtimeStatus, setRealtimeStatus] = useState("CONNECTING");
  const [isMember, setIsMember] = useState(false);
  const [membershipLoaded, setMembershipLoaded] = useState(false);
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [roomMembers, setRoomMembers] = useState<
    Array<{
      user_id: string;
      display_name: string;
      stakeholder_type: string | null;
      joined_at: string | null;
      stage_done?: boolean;
    }>
  >([]);
  const roomMembersRef = useRef(roomMembers);
  useEffect(() => {
    roomMembersRef.current = roomMembers;
  }, [roomMembers]);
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
  const [companionQuote, setCompanionQuote] = useState<{ author: string; body: string } | null>(null);
  const companionHoldRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const [roomMode, setRoomMode] = useState<"simple" | "professional">("simple");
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
  // 全局服务窗在议题页只做统一入口：点击后打开既有议小伴抽屉（带当前 issueId 上下文），不另造对话
  useEffect(() => {
    const openCompanion = () => {
      setRightOpen(false);
      setCompanionQuote(null);
      setCompanionStartMode("advise");
      setCompanionOpen(true);
    };
    window.addEventListener("yijian:open-room-drawer", openCompanion);
    return () => window.removeEventListener("yijian:open-room-drawer", openCompanion);
  }, []);
  // 手机端：右抽屉打开或键盘弹起时隐藏悬浮球，避免遮挡面板与输入框
  const mascotHidden = projector || (!isDesktop && (rightOpen || keyboardOffset > 0));
  const messageDraftKey = `yijian.draft.${issueId}.message`;
  const rawDraftKey = `yijian.draft.${issueId}.raw`;
  useDraftAutosave(messageDraftKey, text, setText);
  useDraftAutosave(rawDraftKey, rawInput, setRawInput);
  // 第二十一阶段：公告与结构化立场卡草稿同样本地留存，刷新后恢复
  useDraftAutosave(`yijian.draft.${issueId}.announcement`, announcementText, setAnnouncementText);

  // 第三十二阶段：从已加载消息实时推导火药味 → 驱动小议表情与议见厅氛围色
  const heat = useMemo(() => heatFromBodies(messages.map((item) => item.body)), [messages]);
  const visibleMessages = useMemo(() => dedupeOnBehalfMessages(messages), [messages]);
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
        setNotice(payload.ai_message ?? "平台默认模型不可用，建议社区管理员在系统设置配置 BYOK。");
        if (payload.summary) setSummaryText(payload.summary);
        setMascotState("idle");
      } else if (payload.summary) {
        setSummaryText(payload.summary);
        setXiaoyiDot(true);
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

  // 第四十四阶段：桌面三栏 Workbench——宽度偏好、断点判断与拖拽调宽
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PANEL_PREF_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { left?: number; right?: number; collapsed?: boolean };
        if (typeof parsed.left === "number") setLeftWidth(clampPanel(parsed.left, 200, 420));
        if (typeof parsed.right === "number") setRightWidth(clampPanel(parsed.right, 260, 480));
        if (typeof parsed.collapsed === "boolean") setLeftCollapsed(parsed.collapsed);
      }
    } catch {
      // 隐私模式下读不到偏好，用默认宽度
    }
    widthPrefsLoadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!widthPrefsLoadedRef.current) return;
    try {
      window.localStorage.setItem(
        PANEL_PREF_KEY,
        JSON.stringify({ left: leftWidth, right: rightWidth, collapsed: leftCollapsed })
      );
    } catch {
      // 忽略存储失败
    }
  }, [leftWidth, rightWidth, leftCollapsed]);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const apply = () => setIsDesktop(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  // 顶栏高度随角色变化（管理端多一个入口），实测后写入变量，三栏才能正好占满剩余视口
  useEffect(() => {
    if (!isDesktop) {
      document.documentElement.style.removeProperty("--yj-nav-h");
      return;
    }
    const nav = document.querySelector<HTMLElement>("header.sticky");
    const apply = () => {
      const height = nav?.offsetHeight ?? 56;
      document.documentElement.style.setProperty("--yj-nav-h", `${height}px`);
    };
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [isDesktop]);

  function startPanelResize(side: "left" | "right", event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startLeft = leftWidth;
    const startRight = rightWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      if (side === "left") setLeftWidth(clampPanel(startLeft + delta, 200, 420));
      else setRightWidth(clampPanel(startRight - delta, 260, 480));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function toggleLeftRail() {
    if (isDesktop) setLeftCollapsed((value) => !value);
    else setLeftOpen(true);
  }

  // 第四十五阶段：专注模式——桌面端一键收起 / 恢复左右两栏，聊天流放宽居中
  function toggleFocus() {
    if (!isDesktop) return;
    if (focus) {
      const previous = preFocusRef.current;
      if (previous) {
        setLeftCollapsed(previous.leftCollapsed);
        setRightOpen(previous.rightOpen);
      }
      preFocusRef.current = null;
      setFocus(false);
    } else {
      preFocusRef.current = { leftCollapsed, rightOpen };
      setLeftCollapsed(true);
      setRightOpen(false);
      setFocus(true);
    }
  }

  // 在专注模式下手动打开某一侧栏，视为退出专注（不再强制收起）
  useEffect(() => {
    if (focus && (!leftCollapsed || rightOpen)) {
      preFocusRef.current = null;
      setFocus(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, leftCollapsed, rightOpen]);

  // 打开右栏即视为已查看小议的新工具 / 建议，熄灭悬浮球红点
  useEffect(() => {
    if (rightOpen) setXiaoyiDot(false);
  }, [rightOpen]);

  // 附件库：把消息流里的图片 / 文件汇总到右栏，点开即可预览或下载
  const roomAttachments = useMemo<RoomAttachmentItem[]>(() => {
    const items: RoomAttachmentItem[] = [];
    for (const message of messages) {
      const meta = attachmentFromPayload(message.payload);
      if (!meta) continue;
      const payload = (message.payload ?? {}) as Record<string, unknown>;
      items.push({
        id: message.id,
        name: meta.name,
        kind: meta.kind,
        size: meta.size,
        url: meta.local_url ?? attachmentUrl(issueId, message.id),
        downloadUrl: attachmentUrl(issueId, message.id, true),
        sender: typeof payload.author_name === "string" ? payload.author_name : "议题成员",
        createdAt: message.created_at,
      });
    }
    return items.reverse();
  }, [messages, issueId]);

  // 第四十五阶段：左栏「小议速览」——从实时消息流推导快速表态分布（support/oppose/abstain），
  // 深度立场卡数量再用服务端统计兜底（消息流只加载最近 100 条，避免长议题漏算）
  const stanceTally = useMemo(() => {
    let support = 0;
    let oppose = 0;
    let abstain = 0;
    let deep = 0;
    for (const message of messages) {
      if (message.message_type !== "position_card") continue;
      const payload = (message.payload ?? {}) as Record<string, unknown>;
      if (payload.quick_stance === true) {
        if (payload.stance === "support") support += 1;
        else if (payload.stance === "oppose") oppose += 1;
        else if (payload.stance === "abstain") abstain += 1;
      } else {
        deep += 1;
      }
    }
    return {
      support,
      oppose,
      abstain,
      deep: Math.max(deep, stanceStats?.deep ?? 0),
    };
  }, [messages, stanceStats?.deep]);

  const leftSummary = useMemo(() => {
    const { support, oppose, abstain, deep } = stanceTally;
    const total = support + oppose + abstain + deep;
    if (total === 0) return "当前还没有人表态。建议：先说说你的想法。";
    return `当前有 ${total} 条表态。建议：先看看大家的底线。`;
  }, [stanceTally]);

  // 第五十一阶段：当前用户自己的进度，用于标题栏「我的状态」与阶段任务卡
  const myStance = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.sender_id !== userId) continue;
      const payload = (message.payload ?? {}) as Record<string, unknown>;
      if (payload.quick_stance === true && typeof payload.stance === "string") return payload.stance;
    }
    return null;
  }, [messages, userId]);

  const stage = issue?.current_stage ?? null;
  const myStatus = useMemo(() => {
    switch (stage) {
      case "POSITIONING":
        return ownCardId ? "你已表态" : "待你表态";
      case "HYBRIDIZING":
        return bundles.some((bundle) => bundle.my_evaluation) ? "你已盲评" : "待你盲评";
      case "CONSOLIDATING":
        return consensus?.fully ? "已确认生效" : "待你确认";
      case "FRAMING":
        return "说出第一件事";
      case "DRAFT":
        return "准备发起";
      default:
        return null;
    }
  }, [stage, ownCardId, bundles, consensus?.fully]);

  const stageTasks = useMemo(() => {
    const myMessages = messages.filter(
      (message) => message.sender_id === userId && message.message_type !== "system"
    ).length;
    const othersSpoken = messages.some(
      (message) => message.sender_id !== userId && message.message_type !== "system"
    );
    switch (stage) {
      case "FRAMING":
      case "DRAFT":
        return [
          { label: "阅读分歧地图", done: Boolean(divergence) },
          { label: "说出你的顾虑", done: myMessages > 0 },
          { label: "看一条邻居的发言", done: othersSpoken },
        ];
      case "POSITIONING":
        return [
          { label: "阅读分歧地图", done: Boolean(divergence) },
          { label: "提交你的立场卡", done: Boolean(ownCardId) },
          { label: "快速表个态", done: Boolean(myStance) },
        ];
      case "HYBRIDIZING":
        return [
          { label: "打开方案包", done: bundlesOpened || bundles.some((bundle) => bundle.my_evaluation) },
          { label: "完成一次盲评", done: bundles.some((bundle) => bundle.my_evaluation) },
        ];
      case "CONSOLIDATING": {
        const total = consensus?.items.length ?? 0;
        const confirmed = consensus?.myKeys.length ?? 0;
        return [
          { label: "阅读谈拢卡", done: total > 0 },
          { label: `逐条勾选确认（${confirmed}/${total}）`, done: total > 0 && confirmed >= total },
        ];
      }
      default:
        return [];
    }
  }, [stage, messages, userId, divergence, ownCardId, myStance, bundles, bundlesOpened, consensus]);

  const positionDraftKey = `yijian.draft.${issueId}.position`;  useEffect(() => {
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
    setXiaoyiDot(true);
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
          const row = withAuthorName(payload.new as RoomMessage);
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
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "issue_members", filter: `issue_id=eq.${issueId}` },
        () => setReloadTick((tick) => tick + 1)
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

  // AI 生成的中立总结卡由服务端写入，Realtime 偶发延迟时用它兜底补拉一次
  useEffect(() => {
    async function refreshLatest() {
      const { data } = await supabase
        .from("room_messages")
        .select("*")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (!data) return;
      const rows = (data as RoomMessage[]).slice().reverse().map((row) => withAuthorName(row));
      setMessages((previous) => {
        const merged = [...rows, ...previous];
        return Array.from(new Map(merged.map((row) => [row.id, row])).values()).sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        );
      });
      setReloadTick((tick) => tick + 1);
    }
    const handler = () => void refreshLatest();
    window.addEventListener("yijian:room-refresh", handler);
    return () => window.removeEventListener("yijian:room-refresh", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueId, supabase]);

  /** 实时消息补昵称：Realtime 行里没有 author_name 时，用成员表回填真实昵称 */
  function withAuthorName(row: RoomMessage): RoomMessage {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (payload.author_name === "小议" || payload.host_ai === true) return row;
    const existing = typeof payload.author_name === "string" ? payload.author_name.trim() : "";
    // “议题成员”是历史兜底值，视为缺失，按成员表回填真实昵称
    if (existing && existing !== "议题成员") return row;
    if (!row.sender_id) return row;
    const member = roomMembersRef.current.find((item) => item.user_id === row.sender_id);
    if (!member) return row;
    return { ...row, payload: { ...payload, author_name: member.display_name } };
  }

  useEffect(() => {
    if (!userId) return;
    void refreshStage3(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, issue?.current_stage, reloadTick]);

  // 成员列表与人数的唯一数据源；join、issue_members 变更或 20s 轮询时刷新
  useEffect(() => {
    let active = true;
    const load = () => {
      void fetch(`/api/issues/${issueId}/members`, { cache: "no-store" })
        .then(async (response) =>
          response.ok
            ? ((await response.json()) as {
                members?: Array<{
                  user_id: string;
                  display_name: string;
                  stakeholder_type: string | null;
                  joined_at: string | null;
                  stage_done?: boolean;
                }>;
                count?: number;
              })
            : null
        )
        .then((payload) => {
          if (!active || !payload) return;
          setRoomMembers(payload.members ?? []);
          if (typeof payload.count === "number") setMemberCount(payload.count);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 20000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [issueId, reloadTick]);

  // 成员昵称到位后，把之前显示为“一位邻居”的实时消息补全
  useEffect(() => {
    if (roomMembers.length === 0) return;
    setMessages((previous) => {
      let changed = false;
      const next = previous.map((message) => {
        const enriched = withAuthorName(message);
        if (enriched !== message) changed = true;
        return enriched;
      });
      return changed ? next : previous;
    });
  }, [roomMembers]);

  // 谈拢卡逐条确认：只在确认阶段拉取，勾选后由服务端判定是否全员完成
  useEffect(() => {
    if (issue?.current_stage !== "CONSOLIDATING") {
      setConsensus(null);
      return;
    }
    let active = true;
    void fetch(`/api/issues/${issueId}/consensus`, { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        setConsensus({
          cardId: (payload.card?.id as string | undefined) ?? null,
          items: Array.isArray(payload.items) ? payload.items : [],
          myKeys: Array.isArray(payload.my_confirmed_keys) ? payload.my_confirmed_keys : [],
          fully: Boolean(payload.fully_confirmed),
          status: (payload.card?.status as string | undefined) ?? null,
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [issueId, issue?.current_stage, reloadTick]);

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

  /** 双击 / 点“私聊”：带着这句话进入私域，不写入公域 */
  function openCompanionFor(message: RoomMessage) {
    if (!userId) {
      setNotice("登录后即可召唤议小伴，私聊内容不会让任何人看到。");
      return;
    }
    if (message.sender_id === userId) {
      setNotice("速读用来帮你理解别人的发言；自己的话可以从输入框旁直接找议小伴整理。");
      return;
    }
    const body = (message.body ?? "").trim();
    if (!body) return;
    setCompanionQuote({ author: senderLabel(message, userId), body: body.slice(0, 300) });
    setCompanionStartMode("advise");
    setCompanionOpen(true);
  }

  function startCompanionHold(message: RoomMessage, event: ReactPointerEvent<HTMLElement>) {
    if (!userId || message.sender_id === userId || !(message.body ?? "").trim()) return;
    if (event.button !== 0 || (event.pointerType !== "mouse" && !event.isPrimary)) return;
    if ((event.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    cancelCompanionHold();
    companionHoldRef.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        companionHoldRef.current = null;
        openCompanionFor(message);
      }, 560),
    };
  }

  function moveCompanionHold(event: ReactPointerEvent<HTMLElement>) {
    const hold = companionHoldRef.current;
    if (!hold) return;
    if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) cancelCompanionHold();
  }

  function cancelCompanionHold() {
    const hold = companionHoldRef.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    companionHoldRef.current = null;
  }

  /** 小议在聊天流里主动递卡片：仅本地展示，不写入数据库 */
  function appendXiaoyiCard(
    cardKind: string,
    options: {
      title: string;
      description: string;
      actions: XiaoyiCardAction[];
      data?: Record<string, unknown>;
    }
  ) {
    // 进厅欢迎卡不算“新建议”；其余小议卡片都点亮悬浮球红点
    if (cardKind !== "welcome") setXiaoyiDot(true);
    cardSeqRef.current += 1;
    const message: RoomMessage = {
      id: `xiaoyi-card-${cardKind}-${Date.now()}-${cardSeqRef.current}`,
      issue_id: issueId,
      sender_id: null,
      message_type: "system",
      body: null,
      payload: {
        kind: "xiaoyi_card",
        card_kind: cardKind,
        title: options.title,
        description: options.description,
        actions: options.actions,
        ...(options.data ?? {}),
      },
      round_number: 0,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, message]);
  }

  async function confirmConsensusItem(itemKey: string) {
    if (!consensus?.cardId) return;
    const response = await fetch(`/api/issues/${issueId}/consensus`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm", card_id: consensus.cardId, item_key: itemKey }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      message?: string;
      items?: Array<{ key: string; group: string; text: string }>;
      my_confirmed_keys?: string[];
      fully_confirmed?: boolean;
      card?: { id?: string; status?: string };
    };
    if (!response.ok) {
      setNotice(payload.message ?? "确认失败，请稍后再试。");
      return;
    }
    setConsensus({
      cardId: payload.card?.id ?? consensus.cardId,
      items: payload.items ?? consensus.items,
      myKeys: payload.my_confirmed_keys ?? consensus.myKeys,
      fully: Boolean(payload.fully_confirmed),
      status: payload.card?.status ?? consensus.status,
    });
    setNotice(
      payload.fully_confirmed
        ? "全体相关方已完成逐项确认，谈拢卡正式生效。"
        : "已记录你对这一条的确认，接着看下一条。"
    );
    setReloadTick((tick) => tick + 1);
  }

  async function submitDraft(body: string, messageType: RoomMessage["message_type"] = "text") {
    // 乐观更新：先上屏（半透明“发送中”），后台请求成功后再结算为实体消息。
    const optimistic = buildOptimisticMessage({ issueId, userId, body, messageType });
    setMessages((prev) => [...prev, optimistic]);
    setOutbox((prev) => ({ ...prev, [optimistic.id]: "sending" }));
    retryRef.current.set(optimistic.id, { kind: "text", body, messageType });
    setBusy(true);
    try {
      await postTextMessage(optimistic.id, body, messageType);
    } finally {
      setBusy(false);
    }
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

  async function postAttachmentMessage(tempId: string, file: File, localUrl: string) {
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/issues/${issueId}/attachments`, {
        method: "POST",
        body: form,
      });
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as {
        message: RoomMessage;
        host_message?: RoomMessage | null;
        photo_message?: RoomMessage | null;
      };
      if (payload.message) {
        setMessages((prev) => settleOptimistic(prev, tempId, payload.message));
      }
      if (payload.host_message) mergeMessage(payload.host_message);
      // 拍照即报事：小议识别结果作为一张独立卡片并入聊天流
      if (payload.photo_message) mergeMessage(payload.photo_message as RoomMessage);
      if (localUrl) URL.revokeObjectURL(localUrl);
      retryRef.current.delete(tempId);
      setOutbox((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
    } catch (reason) {
      setOutbox((prev) => ({ ...prev, [tempId]: "failed" }));
      setError(
        `${reason instanceof Error ? reason.message : "附件发送失败"}。点消息下方的“重试”可继续发送。`
      );
    }
  }

  // 第四十三阶段：图片 / 文件先本地乐观展示，再上传到私有 bucket，失败可原地重试
  function sendAttachment(file: File) {
    setError(null);
    setNotice(null);
    const problem = validateAttachment(file);
    if (problem) {
      setNotice(problem);
      return;
    }
    const kind = resolveAttachmentKind(file.type);
    if (!kind) return;
    const localUrl = URL.createObjectURL(file);
    const temp = buildOptimisticMessage({
      issueId,
      userId,
      body: file.name,
      messageType: "attachment",
      payload: {
        kind: "attachment",
        attachment: {
          path: "",
          name: file.name,
          size: file.size,
          mime: file.type,
          kind,
          local_url: localUrl,
        },
      },
    });
    setMessages((prev) => [...prev, temp]);
    setOutbox((prev) => ({ ...prev, [temp.id]: "sending" }));
    retryRef.current.set(temp.id, { kind: "attachment", file });
    void postAttachmentMessage(temp.id, file, localUrl);
    setPlusOpen(false);
  }

  async function routeMasterInRoom(message: string) {
    if (masterBusy) return;
    setMasterBusy(true);
    setMasterReply(null);
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          side: "resident",
          scene: "companion",
          context: { kind: "issue", id: issueId, label: issue?.title ?? "当前议题" },
        }),
      });
      const payload = (await response.json()) as {
        reply?: { text?: string; cards?: ActionCard[] };
        routing?: {
          intent_label?: string;
          source_label?: string;
          community_name?: string | null;
          context?: string;
        };
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.reply?.text) {
        setMasterReply({
          intentLabel: "小议未能处理",
          text: payload.message ?? payload.error ?? "小议暂时没接住，请稍后再试。",
          sourceLabel: payload.routing?.source_label ?? "规则拦截",
          communityName: payload.routing?.community_name ?? null,
          contextLabel: payload.routing?.context,
          cards: [],
          error: true,
        });
        return;
      }
      setMasterReply({
        intentLabel: payload.routing?.intent_label ?? "小议路由",
        text: payload.reply.text,
        sourceLabel: payload.routing?.source_label ?? "模板",
        communityName: payload.routing?.community_name ?? null,
        contextLabel: payload.routing?.context,
        cards: payload.reply.cards ?? [],
      });
    } catch {
      setMasterReply({
        intentLabel: "小议未能处理",
        text: "小议暂时连不上，请稍后再试。",
        sourceLabel: "网络异常",
        cards: [],
        error: true,
      });
    } finally {
      setMasterBusy(false);
    }
  }

  async function confirmMasterCard(card: ActionCard) {
    if (card.primary?.href && !card.primary?.action) {
      window.location.href = card.primary.href;
      return;
    }
    try {
      const response = await fetch("/api/agent/action", {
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
      if (response.ok) {
        setMasterReply((prev) =>
          prev
            ? { ...prev, cards: [], text: `${prev.text}\n已确认。小议不会自动替你对外发送。` }
            : prev
        );
      }
    } catch {
      // 忽略网络错误，卡片保留等用户重试
    }
  }

  async function sendMessage(event: FormEvent) {    event.preventDefault();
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

    // 意图直通车：表达反对但不知道怎么开口时，小议先递话术，不替用户发送
    if (detectOppositionHelp(draft)) {
      appendXiaoyiCard("opposition_help", {
        title: "别急，我帮你把话说到点上",
        description: "我整理了一段不伤和气的反对话术，还能顺手查依据。要用哪版，你说了算。",
        actions: [
          { id: "fill", label: "填入输入框", primary: true },
          { id: "kb", label: "查相关依据" },
          { id: "send", label: "就按原话发" },
        ],
        data: { original: draft, phrase: buildSoftOpposition(draft) },
      });
      setNotice("小议给了一个更温和的说法；你可以选用，也可以直接发送原话。");
      return;
    }

    // 第七十二阶段：议题群任意输入先由总管家小议做意图路由；跨社区直接拒绝，不当作普通群消息发送
    if (!asSystem && isAssistantDirected(draft)) {
      setText("");
      clearDraft(issueId);
      void routeMasterInRoom(draft);
      return;
    }

    const messageType = asSystem ? "system" : "text";
    void submitDraft(draft, messageType);
    setText("");

    // 破局者：连续反驳且一段时间没有进展时，主动递滑块卡片
    negativeStreakRef.current = isNegativeUtterance(draft) ? negativeStreakRef.current + 1 : 0;
    if (shouldOfferBreakthrough(negativeStreakRef.current, lastOfferAtRef.current, now)) {
      negativeStreakRef.current = 0;
      lastOfferAtRef.current = now;
      window.setTimeout(() => {
        appendXiaoyiCard("breakthrough", {
          title: "先别急着争，我拉个尺子",
          description: buildBreakthroughLine(issue?.template_type),
          actions: [
            { id: "metrics", label: "打开利益滑块", primary: true },
            { id: "map", label: "看分歧地图" },
            { id: "icebreaker", label: "先看破冰案例" },
          ],
        });
      }, 1200);
    }
  }

  function retryMessage(tempId: string) {
    const info = retryRef.current.get(tempId);
    if (!info) return;
    setOutbox((prev) => ({ ...prev, [tempId]: "sending" }));
    if (info.kind === "text" && info.body) void postTextMessage(tempId, info.body, info.messageType ?? "text");
    if (info.kind === "stance" && info.stance) void postQuickStance(tempId, info.stance, info.onBehalfOf ?? "");
    if (info.kind === "attachment" && info.file) {
      const failed = messages.find((item) => item.id === tempId);
      const localUrl = attachmentFromPayload(failed?.payload)?.local_url ?? "";
      void postAttachmentMessage(tempId, info.file, localUrl);
    }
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

  // 大屏投影模式：进入即收起所有侧栏与浮层，只留大字号聊天流
  useEffect(() => {
    if (!projector) return;
    setFocus(false);
    preFocusRef.current = null;
    setLeftOpen(false);
    setRightOpen(false);
    setSheet(null);
    setPlusOpen(false);
  }, [projector]);

  // 图片全屏预览：Esc 关闭
  useEffect(() => {
    if (!previewImage) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewImage(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewImage]);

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
      appendXiaoyiCard("position_followup", {
        title: "立场已记录，我继续帮你盯着",
        description: "要不要看看别的小区怎么破冰？只做参考，不替你表态。",
        actions: [
          { id: "icebreaker", label: "看看破冰案例", primary: true },
          { id: "map", label: "看分歧地图" },
        ],
      });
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

  /**
   * 一键生成议题：只用小议识别卡里的草稿创建 DRAFT 议题，用户仍可在后续阶段修改。
   * 创建成功后直接跳到新议题的议见厅，原照片仍留在原议题作为证据。
   */
  async function createIssueFromPhoto(message: RoomMessage) {
    const payload = (message.payload ?? {}) as Record<string, unknown>;
    const draft = (payload.draft ?? {}) as Record<string, unknown>;
    const title = typeof draft.title === "string" ? draft.title.trim() : "";
    const template = typeof draft.template_type === "string" ? draft.template_type : "public_repair";
    if (!title) {
      setNotice("这张识别卡缺少议题标题，请先补充照片说明后再试。");
      return;
    }
    setPhotoCreateBusy(message.id);
    setError(null);
    try {
      const response = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.slice(0, 120),
          description: typeof draft.description === "string" ? draft.description : undefined,
          template_type: template,
        }),
      });
      const result = (await response.json()) as { issue?: { id: string }; error?: string; message?: string };
      if (!response.ok || !result.issue?.id) {
        throw new Error(result.message ?? result.error ?? "议题创建失败");
      }
      setPhotoCreated((prev) => ({ ...prev, [message.id]: result.issue!.id }));
      setNotice("议题已创建，正在打开新的议见厅……");
      window.setTimeout(() => {
        window.location.href = `/issue/${result.issue!.id}/room`;
      }, 600);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "议题创建失败，请稍后再试。");
    } finally {
      setPhotoCreateBusy(null);
    }
  }

  /** 语音代办：一句话直达议小伴，回来的是私聊回复，自动朗读，绝不替你发到公屏 */
  async function askCompanionByVoice(question: string) {
    const clean = question.trim();
    if (!clean) return;
    setVoiceAsk({ question: clean, reply: "", loading: true });
    try {
      const response = await fetch(`/api/issues/${issueId}/companion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean }),
      });
      const payload = (await response.json()) as { reply?: string; message?: string; error?: string };
      const reply = payload.reply ?? payload.message ?? payload.error ?? "议小伴暂时没听清，请再说一次。";
      setVoiceAsk({ question: clean, reply, loading: false });
      speak(reply, "voice-ask");
    } catch {
      const reply = "网络不稳，议小伴没有收到这句话。你已经说的话没有发到公屏，可以重试。";
      setVoiceAsk({ question: clean, reply, loading: false });
      speak(reply, "voice-ask");
    }
  }

  /** 匿名表态：只在本地选倾向，提交后消息不带 sender_id，前端只显示楼栋 */
  async function submitAnonymousStance() {
    setAnonymousBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/anonymous-stance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stance: anonymousStance, note: anonymousNote }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "匿名表态失败");
      setAnonymousNotice(payload.message ?? "已匿名发布。");
      setAnonymousOpen(false);
      setAnonymousNote("");
      setAnonymousStance("neutral");
      window.dispatchEvent(new CustomEvent("yijian:room-refresh"));
    } catch (reason) {
      setAnonymousNotice(reason instanceof Error ? reason.message : "匿名表态失败，请稍后再试。");
    } finally {
      setAnonymousBusy(false);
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
    setLeftOpen(false);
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
    <main
      className={
        embedded
          ? "yj-chat-canvas flex h-full min-h-0 flex-col overflow-hidden"
          : `yj-chat-canvas min-h-[100dvh] px-3 pb-10 pt-2 lg:flex lg:h-[calc(100dvh-var(--yj-nav-h,56px))] lg:flex-col lg:overflow-hidden lg:px-0 lg:pb-0 lg:pt-0 ${
              projector ? "yj-projector mx-auto max-w-5xl lg:px-6" : ""
            }`
      }
      style={
        {
          "--yj-left-w": `${leftWidth}px`,
          "--yj-right-w": `${rightWidth}px`,
        } as CSSProperties
      }
    >
      <RealtimeBanner status={realtimeStatus} />

      {summaryCount > 0 && !projector && (
        <button
          type="button"
          onClick={runSummary}
          data-testid="summary-capsule"
          className="yj-press sticky top-2 z-20 mx-auto mb-3 flex w-fit items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-gray-600 shadow-sm backdrop-blur"
        >
          <XiaoyiFace className="h-6 w-6" />
          <span>小议帮你划重点 · {summaryCount} 条待看</span>
        </button>
      )}
      <EmergencyPanel issueId={issueId} />
      {!embedded && <PrecedentHint issueId={issueId} />}
      {summaryText && (
        <div className="mb-4 rounded-2xl border border-teal-100 bg-teal-50/60 p-3 text-sm leading-relaxed text-stone-700">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-teal-700">
            <XiaoyiFace className="h-4 w-4" /> 小议划重点
            <span className="ml-auto">
              <SpeakButton
                text={summaryText}
                supported={ttsSupported}
                active={speakingId === "summary"}
                onSpeak={() => speak(summaryText, "summary")}
                onStop={stopSpeaking}
              />
            </span>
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

      {!embedded && (
      <header className="sticky top-0 z-20 -mx-3 flex items-center gap-2 border-b border-gray-100 bg-white/90 px-3 py-2 backdrop-blur lg:static lg:mx-0 lg:shrink-0 lg:border-b lg:border-gray-100 lg:bg-white/90 lg:px-6 lg:py-2.5">
        {!projector && (
          <button
            type="button"
            onClick={toggleLeftRail}
            aria-label={isDesktop && !leftCollapsed ? "收起议题面板" : "打开议题面板"}
            aria-expanded={isDesktop ? !leftCollapsed : leftOpen}
            data-testid="left-rail-open"
            className="yj-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-base text-gray-500 shadow-sm"
          >
            ☰
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1
            className={`truncate font-semibold ${projector ? "text-xl sm:text-2xl" : "text-base"}`}
            data-testid="room-title"
          >
            {issue?.title ?? "议见厅"}
          </h1>
          <div
            className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
              projector ? "text-sm text-gray-500" : "text-[11px] text-black/45"
            }`}
          >
            <button
              type="button"
              data-testid="current-stage"
              onClick={() => (isDesktop ? setLeftCollapsed(false) : setLeftOpen(true))}
              className={`rounded-full bg-gray-50 text-gray-600 ${
                projector ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-[11px]"
              }`}
            >
              {guide?.label ?? issue?.current_stage ?? "加载中"}
            </button>
            {typeof memberCount === "number" && <span>{memberCount} 位成员</span>}
            {myStatus && (
              <span
                data-testid="my-status"
                className={`rounded-full px-2 py-0.5 font-medium ${
                  myStatus.startsWith("待")
                    ? "bg-amber-50 text-amber-700"
                    : myStatus.includes("已")
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-teal-50 text-teal-700"
                }`}
              >
                {myStatus}
              </span>
            )}
            {!projector && (
              <>
                <span className="text-amber-700" data-testid="issue-scope">
                  {scopeLabel(issueScope.scope, issueScope.buildings)}
                </span>
                <span
                  data-testid="realtime-status"
                  className={realtimeStatus === "SUBSCRIBED" ? "text-teal-700" : "text-amber-700"}
                >
                  {realtimeStatus === "SUBSCRIBED" ? "已连接" : `Realtime：${realtimeStatus}`}
                </span>
              </>
            )}
          </div>
        </div>
        {!projector && (
          <SharePosterButton
            issueId={issueId}
            title={issue?.title ?? "议见厅"}
            stage={issue?.current_stage ?? null}
          />
        )}
        <button
          type="button"
          data-testid="focus-toggle"
          onClick={toggleFocus}
          aria-pressed={focus}
          title={focus ? "退出专注模式" : "沉浸专注：收起侧栏，只留聊天流"}
          className={`yj-press hidden shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium shadow-sm transition lg:inline-flex ${
            focus ? "bg-[#0D9488] text-white" : "bg-gray-50 text-gray-600"
          }`}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8 3H5a2 2 0 0 0-2 2v3" />
            <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
            <path d="M3 16v3a2 2 0 0 0 2 2h3" />
            <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
          </svg>
          <span>{focus ? "退出专注" : "专注"}</span>
        </button>
        <button
          type="button"
          data-testid="projector-toggle"
          onClick={() => setProjector((value) => !value)}
          aria-pressed={projector}
          title={projector ? "退出会议室大屏模式" : "会议室大屏投影模式"}
          className={`yj-press hidden shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium shadow-sm sm:px-3 md:flex ${
            projector ? "bg-[#0D9488] text-white" : "bg-gray-50 text-gray-600"
          }`}
        >
          <span aria-hidden="true">⛶</span>
          <span className="hidden sm:inline">{projector ? "退出大屏" : "大屏"}</span>
        </button>
        {!projector && (
          <button
            type="button"
            data-testid="xiaoyi-drawer-open"
            onClick={() => setRightOpen(true)}
            className="yj-press flex shrink-0 items-center gap-1 rounded-full bg-gray-50 px-2 py-1 text-xs text-gray-600"
            aria-label="打开小议抽屉"
          >
            <XiaoyiFace size={26} />
            <span className="hidden sm:inline">小议</span>
          </button>
        )}
      </header>
      )}

      <div
        className={
          embedded
            ? "flex min-h-0 flex-1 overflow-hidden"
            : "mt-2 lg:mt-0 lg:flex lg:min-h-0 lg:flex-1 lg:overflow-hidden"
        }
      >
        {!embedded && (
        <aside
          data-testid="room-left-rail"
          style={leftOpen && keyboardOffset > 0 ? { bottom: keyboardOffset } : undefined}
          className={`fixed inset-y-0 left-0 z-50 w-[84%] max-w-xs overflow-y-auto bg-white px-4 pb-10 pt-4 shadow-2xl transition-transform duration-300 ${
            leftOpen ? "translate-x-0" : "-translate-x-full"
          } lg:static lg:inset-auto lg:z-0 lg:h-full lg:max-w-none lg:shrink-0 lg:translate-x-0 lg:overflow-y-auto lg:border-r lg:border-gray-100 lg:bg-white lg:px-4 lg:pb-10 lg:pt-4 lg:shadow-none ${
            projector ? "lg:hidden" : leftCollapsed ? "lg:hidden" : "lg:block lg:w-[var(--yj-left-w)]"
          }`}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-gray-800">议题面板</span>
            <button
              type="button"
              onClick={() => setLeftOpen(false)}
              aria-label="关闭议题面板"
              className="flex h-8 w-8 items-center justify-center rounded-full text-lg text-stone-400 lg:hidden"
            >
              ×
            </button>
          </div>

      {!memoryHidden && uniqueMemories.length > 0 && (
        <div
          data-testid="room-memory-banner"
          className="mt-4 rounded-2xl bg-gray-50 p-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1.5">
              {uniqueMemories.length === 1 ? (
                <p className="text-xs leading-5 text-sky-900">
                  💡 注意：本小区曾在 {uniqueMemories[0].month_label || "此前"} 讨论过类似问题
                  {uniqueMemories[0].blocked_point
                    ? `，当时的卡点是【${uniqueMemories[0].blocked_point}】`
                    : ""}
                  。建议在本次讨论中优先解决。
                  <Link
                    href={uniqueMemories[0].url}
                    className="ml-1 whitespace-nowrap underline underline-offset-2"
                  >
                    看上次记录
                  </Link>
                </p>
              ) : (
                <>
                  <p className="text-xs leading-5 text-sky-900">
                    💡 注意：本小区曾 {uniqueMemories.length} 次讨论类似问题，最近一次卡在【
                    {uniqueMemories[0].blocked_point || "条件没谈拢"}】。建议在本次讨论中优先解决。
                  </p>
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-5 text-sky-800/80">
                    {uniqueMemories.map((memory, index) => (
                      <Link
                        key={memory.issue_id}
                        href={memory.url}
                        className="underline underline-offset-2"
                      >
                        看第 {index + 1} 次记录
                      </Link>
                    ))}
                  </p>
                </>
              )}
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

      <div className="mt-1 flex items-center gap-2">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded-full bg-gray-50 px-3 py-1 text-xs font-medium text-gray-600">
            {guide?.label ?? issue?.current_stage ?? "加载中"}
            <span className="text-[10px] text-gray-400 transition group-open:rotate-180">▾</span>
          </summary>
          <ol className="mt-2 space-y-1.5 pl-1">
            {ISSUE_STAGES.map((stage) => {
              const current = issue?.current_stage === stage;
              return (
                <li key={stage} className="flex items-center gap-2 text-[11px]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${current ? "bg-orange-500" : "bg-gray-200"}`}
                  />
                  <span className={current ? "text-gray-700" : "text-gray-400"}>
                    {stageGuide(stage)?.label ?? stage}
                  </span>
                </li>
              );
            })}
          </ol>
        </details>
        {frozen && <span data-testid="frozen-tip" className="text-[11px] text-amber-600">已冻结</span>}
      </div>

      {guide && (
        <p data-testid="stage-guide" className="mt-2 px-1 text-[11px] leading-5 text-gray-400">
          今天要做：{guide.task}
        </p>
      )}

      <button
        type="button"
        data-testid="left-xiaoyi-summary"
        onClick={() => setSheet("metrics")}
        className="yj-press mt-3 w-full rounded-2xl bg-gradient-to-br from-orange-50 to-white p-3 text-left ring-1 ring-orange-100/70 transition hover:ring-orange-200"
      >
        <span className="flex items-center gap-2">
          <XiaoyiFace size={24} />
          <span className="text-[11px] font-medium text-orange-700">小议速览</span>
          <span className="ml-auto text-[11px] text-orange-500">看底线 →</span>
        </span>
        <span className="mt-1.5 block text-xs leading-5 text-stone-600">{leftSummary}</span>
      </button>

      {roomMembers.length > 0 && (
        <section data-testid="room-members" className="mt-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-400">成员</span>
            <span className="text-[11px] text-gray-300">{memberCount ?? roomMembers.length} 人</span>
          </div>
          <ul className="mt-2 space-y-1.5">
            {roomMembers.slice(0, 6).map((member) => (
              <li key={member.user_id} className="flex items-center gap-2 text-xs text-gray-600">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-50 text-[10px] text-gray-400">
                  {member.display_name.slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1 truncate">{member.display_name}</span>
                {member.stage_done && (
                  <span className="shrink-0 text-[11px] text-emerald-600" title="已完成本步任务">
                    ✅
                  </span>
                )}
                <span className="shrink-0 rounded-full bg-gray-50 px-2 py-0.5 text-[10px] text-gray-400">
                  {STAKEHOLDER_LABEL[member.stakeholder_type ?? ""] ?? "居民"}
                </span>
              </li>
            ))}
          </ul>
          {roomMembers.length > 6 && (
            <p className="mt-1 text-[10px] text-gray-300">还有 {roomMembers.length - 6} 位成员</p>
          )}
        </section>
      )}

      {userId && membershipLoaded && !isMember && joinPending && (
        <div className="mt-3 rounded-2xl bg-gray-50 p-3 text-sm text-gray-600">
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
        <div className="mt-3 rounded-2xl bg-gray-50 p-3 text-sm text-gray-600">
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
          className="mt-4 rounded-2xl bg-gray-50 p-3"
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
          className="mt-4 rounded-2xl bg-gray-50 p-3"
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

      {(isMember || isHost) && !frozen && !isMuted && (
        <section
          data-testid="quick-stance"
          className="mt-4 rounded-2xl bg-gray-50 p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-gray-700">立场卡 · 快速表态</span>
            {stanceStats && (
              <span className="ml-auto text-[11px] text-gray-400">
                快 {stanceStats.quick} · 深 {stanceStats.deep}
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => submitQuickStance("support")}
              disabled={busy}
              className="rounded-full bg-white px-4 py-1.5 text-xs text-emerald-600 shadow-sm disabled:opacity-50"
            >
              支持
            </button>
            <button
              type="button"
              onClick={() => submitQuickStance("oppose")}
              disabled={busy}
              className="rounded-full bg-white px-4 py-1.5 text-xs text-rose-500 shadow-sm disabled:opacity-50"
            >
              反对
            </button>
            <button
              type="button"
              onClick={() => submitQuickStance("abstain")}
              disabled={busy}
              className="rounded-full bg-white px-4 py-1.5 text-xs text-gray-500 shadow-sm disabled:opacity-50"
            >
              弃权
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
        <div data-testid="resume-brief" className="mt-4 rounded-2xl bg-gray-50 p-4">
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

        </aside>
        )}

        {!embedded && leftOpen && (
          <button
            type="button"
            aria-label="关闭议题面板"
            onClick={() => setLeftOpen(false)}
            className="fixed inset-0 z-40 bg-black/20 lg:hidden"
          />
        )}

        {!embedded && !projector && !leftCollapsed && (
          <button
            type="button"
            aria-label="拖拽调整左栏宽度"
            data-testid="left-rail-resizer"
            onPointerDown={(event) => startPanelResize("left", event)}
            className="hidden w-1 shrink-0 cursor-col-resize touch-none bg-transparent transition hover:bg-orange-200/70 lg:block"
          />
        )}

        <div
          className={
            embedded
              ? "min-w-0 flex-1 overflow-y-auto"
              : `mx-auto w-full max-w-[800px] lg:min-w-0 lg:overflow-y-auto transition-[max-width,margin] duration-300 ${
                  focus ? "lg:mx-auto lg:max-w-[880px] lg:flex-none" : "lg:mx-0 lg:max-w-none lg:flex-1"
                }`
          }
        >
          <div
            className={
              embedded
                ? "mx-auto w-full px-3 pb-4 lg:max-w-[800px] lg:px-6"
                : `lg:mx-auto lg:w-full lg:px-6 lg:pb-4 ${
                    focus ? "lg:max-w-[860px]" : projector ? "lg:max-w-4xl" : "lg:max-w-[800px]"
                  }`
            }
          >
          {bundleNotice && (
            <p className="rounded-2xl bg-gray-50 p-3 text-sm text-gray-500">
              {bundleNotice}
            </p>
          )}

      {authReady && !userId && (
        <p className="mt-4 rounded-2xl bg-gray-50 p-3 text-sm text-gray-500">
          你正在以访客身份查看公开议题，消息流只读。登录后可加入议题、发言并提交立场卡。{" "}
          <Link
            href={`/login?redirectTo=${encodeURIComponent(`/issue/${issueId}/room`)}`}
            className="font-medium underline underline-offset-2"
          >
            去登录 / 快速注册 →
          </Link>
        </p>
      )}

      {/* 第六十六阶段：方案支持度条移出聊天流，收进右栏“议题上下文”（embedded 模式下不渲染） */}
      {!embedded && stage === "HYBRIDIZING" && bundles.length > 0 && (
        <section
          data-testid="bundle-dashboard"
          className="mt-4 rounded-2xl bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-gray-100"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-gray-700">方案支持度</span>
            <button
              type="button"
              onClick={() => {
                setBundlesOpened(true);
                setSheet("bundles");
              }}
              className="text-[11px] font-medium text-teal-700 underline-offset-2 hover:underline"
            >
              去盲评 →
            </button>
          </div>
          <div className="mt-2 space-y-2.5">
            {bundles.map((bundle) => {
              const stats = bundle.stats;
              const total = stats?.total ?? 0;
              return (
                <div key={bundle.id}>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-gray-600">{bundle.bundle_label}</span>
                    <span className="shrink-0 text-gray-400">
                      {stats && total > 0 ? `${total} 人已评` : "完成盲评后可见"}
                    </span>
                  </div>
                  <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-gray-100">
                    {stats && total > 0 ? (
                      <>
                        <span className="bg-emerald-500" style={{ width: `${(stats.acceptable / total) * 100}%` }} />
                        <span className="bg-amber-400" style={{ width: `${(stats.discussable / total) * 100}%` }} />
                        <span className="bg-rose-400" style={{ width: `${(stats.unacceptable / total) * 100}%` }} />
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-gray-400">
            <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-emerald-500" />可接受</span>
            <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-amber-400" />需讨论</span>
            <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-rose-400" />不可接受</span>
          </div>
        </section>
      )}

      <section data-testid="message-stream" className="mt-5 space-y-3 pb-24">
        {userId && (stage === "DRAFT" || stage === "FRAMING") && embedded ? (
          <div data-testid="companion-welcome" className="flex items-start gap-2">
            <XiaoyiFace size={28} state="listening" />
            <p className="rounded-2xl rounded-tl-md bg-teal-50/80 px-3 py-2 text-xs leading-5 text-stone-600">
              别怕，有我在，咱们心平气和地聊。
            </p>
          </div>
        ) : userId && (stage === "DRAFT" || stage === "FRAMING") ? (
          <section
            data-testid="companion-welcome"
            className="rounded-3xl border border-orange-100 bg-gradient-to-br from-orange-50/90 via-white to-teal-50/80 p-4 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <XiaoyiFace size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-stone-800">{companionName}陪你开场</p>
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] text-stone-400">仅你可见</span>
                </div>
                <p className="mt-1 text-sm leading-6 text-stone-600">别怕，有我在，咱们心平气和地聊。</p>
                <p className="mt-0.5 text-xs leading-5 text-stone-500">不知道怎么说也没关系，我陪你把担心和期待慢慢理清楚。</p>
                <button
                  type="button"
                  onClick={() => {
                    setCompanionQuote(null);
                    setCompanionStartMode("advise");
                    setCompanionOpen(true);
                  }}
                  className="mt-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-orange-700 shadow-sm ring-1 ring-orange-100 transition hover:bg-orange-50"
                >
                  先陪我理一理 →
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {userId && celebrating && embedded ? (
          <div data-testid="companion-closure" className="flex items-start gap-2">
            <XiaoyiFace size={28} state="speaking" />
            <p className="rounded-2xl rounded-tl-md bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-900">
              事情办完啦！你们的互相让步让小区更好了。
            </p>
          </div>
        ) : userId && celebrating ? (
          <section
            data-testid="companion-closure"
            className="overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-orange-50 p-4 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <XiaoyiFace size={46} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-emerald-950">{companionName}陪你收尾</p>
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] text-stone-400">仅你可见</span>
                </div>
                <p className="mt-1 text-sm font-medium leading-6 text-emerald-900">
                  事情办完啦！太棒了！你们的互相让步让小区更好了！
                </p>
                <p className="mt-1 text-xs leading-5 text-stone-600">
                  需要我帮你整理这次的共识和后续任务吗？打开结案纪要，核对后可打印或保存 PDF，再分享到朋友圈或业主群。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    href={`/issue/${issueId}/minutes`}
                    className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-medium text-white transition hover:bg-emerald-800"
                  >
                    整理结案分享页 →
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setCompanionQuote(null);
                      setCompanionStartMode("advise");
                      setCompanionOpen(true);
                    }}
                    className="rounded-full bg-white px-4 py-2 text-xs font-medium text-orange-700 ring-1 ring-orange-100 transition hover:bg-orange-50"
                  >
                    再陪我看看
                  </button>
                </div>
              </div>
            </div>
          </section>
        ) : null}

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
        {visibleMessages.filter((message) => {
          const payload = (message.payload ?? {}) as Record<string, unknown>;
          if (payload.kind === "xiaoyi_card") return false;
          if (message.message_type === "proposal_bundle") return false;
          if (
            message.message_type === "system" &&
            (payload.host_ai === true ||
              payload.kind === "divergence_map" ||
              String(payload.author_name ?? "").startsWith("小议")) &&
            ![
              "photo_issue",
              "redline_warning",
              "procurement_compare",
              "emergency_declared",
              "emergency_archived",
              "issue_restarted",
              "issue_coordination",
              "street_filing",
              "stepdown",
              "fidelity_nudge",
            ].includes(String(payload.kind ?? ""))
          ) {
            return false;
          }
          return true;
        }).length === 0 && (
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
            {embedded && (
              <div data-testid="cold-start-issue" className="mt-2.5">
                <p className="text-[10px] text-stone-400">这个话题还没有历史数据，小议给你三句“第一句怎么开口”，点一下填进输入框，发不发由你决定：</p>
                <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
                  {firstSentenceTemplates({ title: issue?.title, templateType: issue?.template_type }).map((template, index) => (
                    <button
                      key={index}
                      type="button"
                      data-testid="cold-start-issue-template"
                      onClick={() => setText(template)}
                      className="max-w-full truncate rounded-full border border-teal-200 bg-teal-50/60 px-2.5 py-1 text-[10px] text-teal-800 hover:bg-teal-50"
                    >
                      {template}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {visibleMessages.map((message) => {
          const payload = (message.payload ?? {}) as Record<string, unknown>;
          // 第四十九阶段：对话流降噪
          // 1) 小议的按键卡片不再进聊天流（入口统一放在右栏工具）
          if (payload.kind === "xiaoyi_card") return null;
          // 2) 方案包生成播报直接隐藏，只保留右栏红点
          if (message.message_type === "proposal_bundle") return null;
          // 3) 阶段元数据播报 / 小议的自动播报不占聊天流
          if (
            message.message_type === "system" &&
            (payload.host_ai === true ||
              payload.kind === "divergence_map" ||
              String(payload.author_name ?? "").startsWith("小议")) &&
            // 这些是必须让居民看见的“事件卡”，不能按阶段播报隐藏
            ![
              "photo_issue",
              "redline_warning",
              "procurement_compare",
              "emergency_declared",
              "emergency_archived",
              "issue_restarted",
              "issue_coordination",
              "street_filing",
              "stepdown",
              "fidelity_nudge",
            ].includes(String(payload.kind ?? ""))
          ) {
            return null;
          }
          const compromise = normalizeCompromiseSuggestion(payload);
          const senderOfficial = message.sender_id ? officialMap[message.sender_id] : undefined;
          const officialRole =
            senderOfficial ?? (payload.official === true ? String(payload.official_role ?? "committee") : null);
          const isHostMessage = payload.author_name === "小议" || payload.host_ai === true;
          const attachment = attachmentFromPayload(payload);
          const attachmentHref = attachment ? attachment.local_url ?? attachmentUrl(issueId, message.id) : "";
          // 第六十六阶段：embedded 模式下阶段总结卡降为极简系统灰字，仪表盘收进右栏上下文
          if (payload.kind === "stage_summary") {
            if (embedded) {
              return (
                <p key={message.id} data-testid="stage-summary" className="my-2 text-center text-[11px] leading-5 text-stone-400">
                  {message.body}
                </p>
              );
            }
            const support = Number(payload.support ?? 0);
            const oppose = Number(payload.oppose ?? 0);
            const abstain = Number(payload.abstain ?? 0);
            return (
              <article
                key={message.id}
                data-testid="stage-summary"
                className="mx-auto w-full max-w-md rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white p-4 text-center shadow-sm"
              >
                <p className="text-sm font-semibold text-amber-800">{message.body}</p>
                <div className="mt-2 flex items-center justify-center gap-3 text-xs text-gray-600">
                  <span>👍 {support}</span>
                  <span>👎 {oppose}</span>
                  <span>🤔 {abstain}</span>
                  {Number(payload.card_count ?? 0) > 0 && <span>📇 {Number(payload.card_count)} 份立场卡</span>}
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  最大分歧：{String(payload.top_divergence ?? "暂无记录")}
                </p>
                <p className="mt-1 text-xs font-medium text-emerald-700">
                  下一步：{String(payload.next_action ?? "继续推进议题")}
                </p>
              </article>
            );
          }
          // 拍照即报事：小议识别照片后给出“要不要建议题”的入口
          if (payload.kind === "photo_issue") {
            const photo = (payload.photo ?? {}) as Record<string, unknown>;
            const createdIssueId = photoCreated[message.id];
            const issueType = String(photo.issue_type ?? "现场问题");
            const severity = String(photo.severity ?? "medium");
            const severityLabel = severity === "high" ? "较紧急" : severity === "low" ? "一般" : "需关注";
            return (
              <article
                key={message.id}
                data-testid="photo-issue-card"
                className="mx-auto w-full max-w-md rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/80 via-white to-white p-4 shadow-sm"
              >
                <div className="flex items-center gap-2 text-[10px] text-sky-800">
                  <XiaoyiFace className="h-5 w-5" />
                  小议 · 照片识别
                  <span className="ml-auto rounded-full bg-sky-100 px-2 py-0.5 text-[9px] text-sky-700">
                    {String(photo.source) === "ai" ? "AI 识别" : "图注识别"}
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold leading-6 text-stone-900">
                  我识别到这是一张【{issueType}】的照片。需要我帮你整理成正式议题吗？
                </p>
                <div className="mt-2 rounded-xl bg-white/90 p-2.5 ring-1 ring-sky-100">
                  <p className="text-[10px] text-stone-400">
                    识别描述 · 紧急度 {severityLabel}
                  </p>
                  <p className="mt-0.5 text-[12px] leading-5 text-stone-700">
                    {String(photo.summary ?? "照片记录了一处现场情况，具体位置还需要补充。")}
                  </p>
                  <p className="mt-1 text-[9px] leading-4 text-stone-400">
                    只描述照片里看得见的内容，不判断责任，也不代表任何一方已经同意。
                  </p>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  {createdIssueId ? (
                    <Link
                      href={`/issue/${createdIssueId}/room`}
                      className="rounded-full bg-sky-700 px-3 py-1.5 text-[11px] font-medium text-white"
                    >
                      已生成议题，去议见厅 →
                    </Link>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-testid="photo-create-issue"
                        disabled={photoCreateBusy === message.id}
                        onClick={() => void createIssueFromPhoto(message)}
                        className="rounded-full bg-sky-700 px-3 py-1.5 text-[11px] font-medium text-white disabled:opacity-50"
                      >
                        {photoCreateBusy === message.id ? "正在生成…" : "一键生成议题"}
                      </button>
                      <span className="text-[10px] text-stone-400">生成后你仍可修改标题与描述</span>
                    </>
                  )}
                  <span className="ml-auto">
                    <SpeakButton
                      text={`我识别到这是一张${issueType}的照片。${String(photo.summary ?? "")}`}
                      supported={ttsSupported}
                      active={speakingId === message.id}
                      onSpeak={() =>
                        speak(`我识别到这是一张${issueType}的照片。${String(photo.summary ?? "")}`, message.id)
                      }
                      onStop={stopSpeaking}
                    />
                  </span>
                </div>
              </article>
            );
          }
          // 第六十阶段：阳光采买——需求说明书 / 报价对比卡（embedded 模式下收进右栏上下文，不占公屏）
          if (payload.kind === "procurement_request" || payload.kind === "procurement_compare") {
            if (embedded) return null;
            return (
              <div key={message.id} className="mx-auto w-full max-w-md">
                <ProcurementCard
                  issueId={issueId}
                  payload={payload as unknown as Parameters<typeof ProcurementCard>[0]["payload"]}
                />
              </div>
            );
          }

          // 第六十阶段：红线扫描红色警告（embedded 模式下收进右栏合规自查入口，不占公屏）
          if (payload.kind === "redline_warning") {
            if (embedded) return null;
            const findings = Array.isArray(payload.findings)
              ? (payload.findings as Array<{ code?: string; title?: string; detail?: string }>)
              : [];
            return (
              <article
                key={message.id}
                data-testid="redline-warning"
                className="mx-auto w-full max-w-md rounded-2xl border-2 border-rose-600 bg-rose-50 p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm">⚠️</span>
                  <p className="text-xs font-semibold text-rose-900">程序违规风险 · 红头纪要已暂停导出</p>
                </div>
                <p className="mt-1 text-[12px] leading-5 text-rose-950">{message.body}</p>
                <ul className="mt-1.5 space-y-1">
                  {findings.map((finding) => (
                    <li key={finding.code ?? finding.title} className="rounded-lg bg-white/80 px-2.5 py-1.5 text-[10px] leading-4 text-rose-900">
                      <b>{finding.title}</b>
                      {finding.detail ? `：${finding.detail}` : ""}
                    </li>
                  ))}
                </ul>
              </article>
            );
          }

          // 第五十九阶段：租户心声——黄色气泡，完整保留，不冒充表决
          if (payload.kind === "tenant_demand") {
            return (
              <article
                key={message.id}
                data-testid="tenant-demand-bubble"
                className="mx-auto w-full max-w-md rounded-2xl border border-amber-300 bg-amber-50 p-3 pl-4 shadow-sm"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-medium text-white">
                    租户心声
                  </span>
                  <span className="text-[10px] text-amber-800/60">
                    {payload.scene === "consensus" ? "谈拢卡确认环节" : "极简表决环节"}
                  </span>
                  <span className="ml-auto font-mono text-[9px] text-amber-700/40">
                    {new Date(message.created_at).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] leading-6 text-amber-950">{message.body}</p>
                <p className="mt-1 text-[9px] leading-4 text-amber-800/60">
                  租户诉求会原样附在纪要后，按现行规则不计入业主表决票数，任何一方都不能删除。
                </p>
              </article>
            );
          }

          // 第五十九阶段：匿名表态——不显示头像与真实姓名，只显示“楼栋 · 匿名邻居”
          if (payload.kind === "anonymous_stance") {
            const stanceLabel =
              payload.stance === "support" ? "支持" : payload.stance === "oppose" ? "反对" : "无所谓";
            return (
              <article
                key={message.id}
                data-testid="anonymous-stance-bubble"
                className="mx-auto w-full max-w-md rounded-2xl border border-stone-200 bg-stone-50/90 p-3 shadow-sm"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-stone-200 text-[11px] text-stone-600">
                    ?
                  </span>
                  <span className="text-[11px] font-medium text-stone-600">
                    {String(payload.author_name ?? "匿名邻居")}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      payload.stance === "oppose"
                        ? "bg-rose-100 text-rose-700"
                        : payload.stance === "support"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-stone-200 text-stone-600"
                    }`}
                  >
                    {stanceLabel}
                  </span>
                  <span className="ml-auto font-mono text-[9px] text-stone-400">
                    {new Date(message.created_at).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] leading-6 text-stone-700">{message.body}</p>
                <p className="mt-1 text-[9px] text-stone-400">匿名表态：不展示头像、真实姓名与账号</p>
              </article>
            );
          }

          // 跨代际翻译官：中立总结卡（公域），并列呈现双方担心，不裁对错
          if (payload.kind === "bridge_summary") {
            // 第六十七阶段：嵌入议题群时中立总结收进右栏“议题上下文”，不占聊天流
            if (embedded) return null;
            const summary = (payload.summary ?? {}) as Record<string, unknown>;
            const sideA = (summary.side_a ?? {}) as Record<string, unknown>;
            const sideB = (summary.side_b ?? {}) as Record<string, unknown>;
            const facts = Array.isArray(summary.facts)
              ? (summary.facts as unknown[]).filter((item): item is string => typeof item === "string")
              : [];
            return (
              <article
                key={message.id}
                data-testid="bridge-summary"
                className="mx-auto w-full max-w-xl rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/70 via-white to-white p-4 shadow-sm"
              >
                <div className="flex items-center gap-2 text-[10px] text-teal-800">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-800 text-white">译</span>
                  议见翻译官 · 中立总结
                </div>
                <h3 className="mt-2 text-sm font-semibold text-stone-900">
                  {String(summary.title ?? "把话说开：这件事其实卡在哪")}
                </h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {[sideA, sideB].map((side, index) => (
                    <div key={index} className="rounded-xl border border-stone-100 bg-white/90 p-2.5">
                      <p className="text-[10px] font-medium text-teal-800">
                        {String(side.label ?? (index === 0 ? "更谨慎的一方" : "更想推进的一方"))}
                      </p>
                      <p className="mt-1 text-[11px] leading-5 text-stone-600">
                        <span className="text-stone-400">需要：</span>
                        {String(side.need ?? "被认真听见")}
                      </p>
                      <p className="text-[11px] leading-5 text-stone-600">
                        <span className="text-stone-400">担心：</span>
                        {String(side.concern ?? "自己的意见被忽略")}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="mt-2 rounded-xl bg-white/90 p-2.5">
                  <p className="text-[11px] leading-5 text-stone-600">
                    <span className="text-teal-800">共同点：</span>
                    {String(summary.common_ground ?? "双方都希望这件事有个结果。")}
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-stone-700">
                    <span className="font-medium text-orange-700">折中建议：</span>
                    {String(summary.compromise ?? "先把事实和条件边界写清楚，再谈方案。")}
                  </p>
                </div>
                {facts.length > 0 && (
                  <div className="mt-2">
                    <p className="text-[10px] text-stone-400">还需要补充的事实</p>
                    <ul className="mt-1 flex flex-wrap gap-1.5">
                      {facts.map((fact, index) => (
                        <li key={index} className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-600">
                          {fact}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="mt-2 text-[9px] leading-4 text-stone-400">
                  {String(summary.caution ?? "本卡只整理公开表达，不代表任何一方已经同意。")}
                </p>
              </article>
            );
          }
          // 其余系统消息（进入第 X 轮、已暂停等）统一弱化为居中浅灰小字，不带头像与气泡
          if (message.message_type === "system") {
            const body = (message.body ?? "").trim();
            if (!body) return null;
            return (
              <p key={message.id} className="py-1 text-center text-[11px] leading-5 text-gray-400">
                {body}
              </p>
            );
          }
          const baseAvatar = avatars[message.sender_id ?? ""] ?? avatarFromSeed(message.sender_id ?? message.id);
          const delegatedTo = message.sender_id
            ? delegations.find((item) => item.delegator_id === message.sender_id)
            : undefined;
          return (
            <article
              key={message.id}
              onDoubleClick={() => openCompanionFor(message)}
              onPointerDown={(event) => startCompanionHold(message, event)}
              onPointerMove={moveCompanionHold}
              onPointerUp={cancelCompanionHold}
              onPointerCancel={cancelCompanionHold}
              onPointerLeave={cancelCompanionHold}
              onContextMenu={(event) => {
                if (companionHoldRef.current) event.preventDefault();
              }}
              title={message.sender_id !== userId ? "双击或长按，让议小伴一句话速读" : undefined}
              className={`flex items-start gap-2.5 transition-opacity ${
                message.sender_id === userId ? "flex-row-reverse" : ""
              } ${outbox[message.id] ? "opacity-60" : "opacity-100"}`}
              data-testid={outbox[message.id] ? "optimistic-message" : undefined}
            >
              <div className="mt-0.5 shrink-0" data-testid="message-avatar" aria-hidden="true">
                {isHostMessage ? (
                  <XiaoyiFace size={projector ? 64 : 34} />
                ) : (
                  <AvatarFigure avatar={baseAvatar} size={projector ? 64 : 34} officialRole={officialRole} />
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
                  message.sender_id === userId
                    ? "yj-msg-bubble min-w-0 max-w-[82%] rounded-3xl bg-orange-50 px-3.5 py-2.5 text-sm"
                    : "yj-msg-bubble min-w-0 max-w-[82%] rounded-3xl bg-white px-3.5 py-2.5 text-sm shadow-[0_1px_3px_rgba(15,23,42,0.06)]"
                }
              >
                <header className="yj-msg-meta mb-1 flex flex-wrap items-center gap-2 text-[11px] text-black/40">
                  <span className="yj-msg-name">{senderLabel(message, userId)}</span>
                  <span>{new Date(message.created_at).toLocaleTimeString("zh-CN")}</span>
                  {payload.author_name === "小议" && (
                    <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-teal-700">AI 主持</span>
                  )}
                  {payload.official === true && (
                    <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-red-700">官方</span>
                  )}
                  {senderOfficial && (
                    <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-red-700">
                      {senderOfficial === "property_management" ? "物业" : "居委会"}
                    </span>
                  )}
                  {delegatedTo && (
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
                    {message.sender_id !== userId &&
                      (message.body ?? "").trim() && (
                        <button
                          type="button"
                          data-testid="message-private-chat"
                          onClick={() => openCompanionFor(message)}
                          className="rounded-full px-1.5 py-0.5 text-[11px] text-teal-700 hover:bg-teal-50"
                          title="私聊议小伴（只有你能看到）"
                        >
                          私聊
                        </button>
                      )}
                    <SpeakButton
                      text={message.body ?? ""}
                      supported={ttsSupported}
                      active={speakingId === message.id}
                      onSpeak={() => speak(message.body ?? "", message.id)}
                      onStop={stopSpeaking}
                    />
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
                  </span>
                </header>

                {compromise ? (
                  <CompromiseCard suggestion={compromise} />
                ) : payload.kind === "attachment" && attachment ? (
                  attachment.kind === "image" ? (
                    <button
                      type="button"
                      data-testid="attachment-image"
                      onClick={() => setPreviewImage({ url: attachmentHref, name: attachment.name })}
                      className="block overflow-hidden rounded-2xl bg-gray-100"
                      title="点击全屏查看"
                    >
                      {/* 本地 blob / 服务端转发均走同一 img 渲染，缩略图不撑破气泡 */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={attachmentHref}
                        alt={attachment.name}
                        className={`h-auto w-auto max-w-full object-cover ${
                          projector ? "max-h-96" : "max-h-56"
                        }`}
                      />
                      <span className="sr-only">{attachment.name}</span>
                    </button>
                  ) : (
                    <a
                      href={`${attachmentHref}${attachmentHref.includes("?") ? "&" : "?"}download=1`}
                      download={attachment.name}
                      data-testid="attachment-file"
                      className="flex min-w-[200px] items-center gap-3 rounded-2xl bg-white/85 p-2.5 shadow-sm transition hover:bg-white"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-base text-orange-600">
                        📄
                      </span>
                      <span className="min-w-0">
                        <span className="block max-w-[220px] truncate text-sm font-medium text-stone-700">
                          {attachment.name}
                        </span>
                        <span className="text-[11px] text-gray-400">
                          {formatFileSize(attachment.size)} · 点击下载
                        </span>
                      </span>
                    </a>
                  )
                ) : payload.kind === "community_memory" ? (
                  <div data-testid="community-memory" className="rounded-2xl bg-white p-3 shadow-sm">
                    <p className="text-xs font-medium text-rose-900">{String(payload.title ?? "社区大事记")}</p>
                    <p className="mt-1 text-sm leading-6 text-rose-900/80">{String(payload.poem ?? message.body ?? "")}</p>
                    {payload.closing ? (
                      <p className="mt-2 text-[11px] text-rose-800/70">{String(payload.closing)}</p>
                    ) : null}
                  </div>
                ) : payload.kind === "npc_voice" ? (
                  <div data-testid="npc-voice" className="rounded-2xl bg-white p-3 shadow-sm">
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
                      立场卡 · 快速
                    </span>
                  </div>
                ) : message.message_type === "position_card" ? (
                  <details open data-testid="position-card-message" className="yj-projector-card yj-msg-text">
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
                  <p className="yj-msg-text whitespace-pre-wrap">{message.body}</p>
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
        {/* 第四十九阶段：阶段强引导——每个阶段小议只说一句话、只带一个主按钮 */}
        {(() => {
          if (!issue || frozen) return null;
          const stage = issue.current_stage;
          const prompt =
            stage === "FRAMING"
              ? {
                  text: "大家可以畅所欲言。需要我帮你查查相关法律或历史案例吗？",
                  action: "去查依据",
                  run: () => {
                    if (!isDesktop) setRightOpen(false);
                    setKbOpen(true);
                  },
                }
              : stage === "POSITIONING"
                ? {
                    text: "大家把底线说出来吧，不知道怎么写？",
                    action: "帮我整理立场卡",
                    run: () => {
                      if (!isDesktop) setRightOpen(false);
                      setDraftOpen(true);
                    },
                  }
                : stage === "HYBRIDIZING"
                  ? {
                      text: "方案包已生成，请大家看看哪个更合理。",
                      action: "查看方案包",
                      run: () => setSheet("bundles"),
                    }
                  : null;
          if (!prompt) return null;
          if (embedded) {
            return (
              <div key="stage-host-prompt" data-testid="stage-host-prompt" className="my-2 flex items-start gap-2">
                <div className="mt-0.5 shrink-0" aria-hidden="true">
                  <XiaoyiFace size={28} state="speaking" />
                </div>
                <div className="min-w-0 max-w-[82%] rounded-2xl rounded-tl-md bg-teal-50/80 px-3 py-2 text-xs leading-5 text-stone-700">
                  <p>{prompt.text}</p>
                  <button
                    type="button"
                    onClick={prompt.run}
                    className="yj-press mt-1.5 rounded-full bg-teal-700 px-3 py-1 text-[11px] font-medium text-white transition hover:bg-teal-800"
                  >
                    {prompt.action}
                  </button>
                </div>
              </div>
            );
          }
          return (
            <article data-testid="stage-host-prompt" className="flex items-start gap-2.5">
              <div className="mt-0.5 shrink-0" aria-hidden="true">
                <XiaoyiFace size={projector ? 64 : 34} />
              </div>
              <div className="min-w-0 max-w-[82%] rounded-3xl rounded-tl-lg bg-teal-50/80 px-3.5 py-2.5 text-sm text-stone-700">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-black/40">
                  <span>小议</span>
                  <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-teal-700">AI 主持</span>
                </div>
                <p className="leading-6">{prompt.text}</p>
                <button
                  type="button"
                  onClick={prompt.run}
                  className="yj-press mt-2 rounded-full bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-teal-800"
                >
                  {prompt.action}
                </button>
              </div>
            </article>
          );
        })()}
      </section>

      {isOfficial && announcementOpen && (
        <section className="mt-4 rounded-2xl border border-red-200 bg-red-50/70 p-4">
          <h2 className="text-sm font-medium text-red-900">以官方身份发布公告</h2>
          <p className="mt-1 text-xs text-red-900/70">
            例如：维修基金余额公告、政策文件、施工安排。公告会带“官方”标识，方便居民识别。
          </p>
          <CompanionTextareaGuide scene="announcement" ownerId={userId} className="mt-2">
            <textarea
              value={announcementText}
              onChange={(event) => setAnnouncementText(event.target.value)}
              rows={3}
              placeholder="填写公告内容…"
              className="w-full rounded-lg border border-red-200 p-2 text-sm outline-none focus:border-red-400"
            />
          </CompanionTextareaGuide>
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
        <div className="safe-bottom sticky z-30 mt-5 mb-16 rounded-2xl bg-white/95 p-3 text-xs text-gray-400 shadow-[0_-6px_28px_-20px_rgba(0,0,0,0.25)] backdrop-blur max-md:bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom))] md:mb-0">
          正在确认登录状态…
        </div>
      ) : !userId ? (
        <section
          data-testid="guest-composer"
          className="safe-bottom sticky z-30 mt-5 mb-16 rounded-2xl bg-white/95 p-3 shadow-[0_-6px_28px_-20px_rgba(0,0,0,0.25)] backdrop-blur max-md:bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom))] md:mb-0"
        >
          <div className="flex items-center gap-2">
            <input
              readOnly
              value=""
              placeholder="访客只读：登录后即可发言"
              aria-label="访客只读，请先登录"
              onClick={() => setNotice("请先登录后再参与讨论。")}
              className="w-full cursor-pointer rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-400 outline-none"
            />
            <button
              type="button"
              onClick={() => setNotice("请先登录后再参与讨论。")}
              className="rounded-xl bg-orange-400 px-4 py-2 text-sm font-medium text-white"
            >
              发送
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-gray-400">
            <span>访客只读：可以查看公开议题的讨论，不能发言、快速表态或查依据。</span>
            <Link
              href={`/login?redirectTo=${encodeURIComponent(`/issue/${issueId}/room`)}`}
              className="font-medium text-orange-600 underline underline-offset-2"
            >
              登录后参与 →
            </Link>
          </div>
        </section>
      ) : (
      <>
      {stage === "CONSOLIDATING" && consensus && consensus.items.length > 0 && (
        <section
          data-testid="consensus-checklist"
          className="mt-5 rounded-2xl border border-emerald-100 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.06)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-emerald-900">谈拢卡 · 逐条勾选</span>
            <span className="text-[11px] text-stone-400">
              {consensus.myKeys.length}/{consensus.items.length}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-5 text-stone-500">
            每一行都要你亲自确认同意，全部勾完才生效；少数意见也要逐条看过。
          </p>
          <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {consensus.items.map((item) => {
              const checked = consensus.myKeys.includes(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={checked || consensus.fully}
                  onClick={() => void confirmConsensusItem(item.key)}
                  className={`flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                    checked ? "bg-emerald-50/60" : "bg-stone-50 hover:bg-stone-100"
                  } ${consensus.fully ? "opacity-70" : ""}`}
                >
                  <span className="mt-0.5 shrink-0 text-xs" aria-hidden="true">
                    {checked ? "✅" : "⬜"}
                  </span>
                  <span className="min-w-0">
                    <span className="mr-1 text-[10px] font-medium text-emerald-600">{item.group}</span>
                    <span className="text-xs leading-5 text-stone-600">{item.text}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {consensus.fully && (
            <p className="mt-2 text-xs font-medium text-emerald-700">✓ 全员逐项确认完成，谈拢卡已生效。</p>
          )}
        </section>
      )}

      {!embedded && stageTasks.length > 0 && (
        <section
          data-testid="stage-task-card"
          className="mt-5 rounded-2xl border border-stone-100 bg-white/95 p-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-stone-500">本步任务</span>
            <span className="text-[11px] text-stone-400">
              {stageTasks.filter((task) => task.done).length}/{stageTasks.length} 完成
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
            {stageTasks.map((task) => (
              <span
                key={task.label}
                className={`flex items-center gap-1 text-xs ${task.done ? "text-emerald-700" : "text-stone-500"}`}
              >
                <span aria-hidden="true">{task.done ? "✅" : "⏳"}</span>
                {task.label}
              </span>
            ))}
          </div>
        </section>
      )}
      {voiceAsk && (
        <div
          data-testid="voice-ask-panel"
          className="mt-4 rounded-2xl border border-teal-200 bg-teal-50/70 p-3 text-sm text-stone-700"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-teal-800">
            <XiaoyiFace className="h-4 w-4" /> 你对小议说
            <span className="ml-auto flex items-center gap-2">
              {!voiceAsk.loading && voiceAsk.reply && (
                <SpeakButton
                  text={voiceAsk.reply}
                  supported={ttsSupported}
                  active={speakingId === "voice-ask"}
                  onSpeak={() => speak(voiceAsk.reply, "voice-ask")}
                  onStop={stopSpeaking}
                />
              )}
              <button
                type="button"
                onClick={() => setVoiceAsk(null)}
                className="text-[11px] text-stone-400"
              >
                收起
              </button>
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-stone-500">你说：{voiceAsk.question}</p>
          <p className="mt-1 text-[13px] leading-6 text-stone-800">
            {voiceAsk.loading ? "议小伴正在想怎么接住你这句话…" : voiceAsk.reply}
          </p>
          <p className="mt-1 text-[10px] text-stone-400">
            这是私聊回复，不会自动发到公屏；要发言仍由你自己点“发送”。
          </p>
        </div>
      )}
      <form
        onSubmit={sendMessage}
        style={keyboardOffset > 0 ? { transform: `translateY(-${keyboardOffset}px)` } : undefined}
        className={`room-composer safe-bottom sticky z-30 mt-5 rounded-2xl bg-white/95 p-3 shadow-[0_-6px_28px_-20px_rgba(0,0,0,0.35)] backdrop-blur ${
          embedded
            ? "bottom-0 mb-0 max-md:bottom-0"
            : "mb-16 max-md:bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom))] md:mb-0"
        }`}
      >
        <div className="relative flex items-center gap-2">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            data-testid="image-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) sendAttachment(file);
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            data-testid="file-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) sendAttachment(file);
            }}
          />
          <button
            type="button"
            data-testid="composer-plus"
            onClick={() => setPlusOpen((value) => !value)}
            disabled={frozen || isMuted || (Boolean(userId) && (!membershipLoaded || !isMember))}
            aria-label="更多：发送图片、文件或匿名表态"
            aria-expanded={plusOpen}
            className={`yj-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg leading-none transition disabled:opacity-40 ${
              plusOpen ? "bg-orange-100 text-orange-700" : "bg-gray-50 text-gray-500 hover:bg-gray-100"
            }`}
          >
            +
          </button>
          {plusOpen && (
            <div
              data-testid="composer-plus-menu"
              className="yj-card-in absolute bottom-full left-0 z-40 mb-2 w-44 overflow-hidden rounded-2xl bg-white p-1 shadow-xl ring-1 ring-black/5"
            >
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-stone-700 hover:bg-gray-50"
              >
                <span aria-hidden="true">🖼️</span> 发送图片
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-stone-700 hover:bg-gray-50"
              >
                <span aria-hidden="true">📎</span> 发送文件
              </button>
              <button
                type="button"
                data-testid="anonymous-stance-trigger"
                disabled={frozen || isMuted}
                onClick={() => {
                  setPlusOpen(false);
                  setAnonymousNotice(null);
                  setAnonymousOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-stone-700 hover:bg-gray-50 disabled:opacity-50"
                title="不露脸、不打字，滑动选一个态度"
              >
                <span aria-hidden="true">🫥</span> 匿名表态
              </button>
              <p className="px-3 pb-1 pt-0.5 text-[10px] leading-4 text-gray-400">
                图片≤10MB，文件≤20MB；匿名表态不显示头像与姓名
              </p>
            </div>
          )}
          <button
            type="button"
            data-testid="voice-ask-toggle"
            data-xiaoyi-capsule="1"
            aria-pressed={voiceAskMode}
            title={voiceAskMode ? "当前按住说话会直接问议小伴" : "切换为按住说话直接问议小伴"}
            onClick={() => {
              if (embedded && onAskCompanion) {
                onAskCompanion();
                return;
              }
              setVoiceAskMode((value) => !value);
              setNotice(
                voiceAskMode
                  ? "已切回普通语音输入：识别结果会填进输入框。"
                  : "已切换为【对小议说】：按住麦克风说完，议小伴会私聊回复并语音播报。"
              );
            }}
            className={`block shrink-0 rounded-full border px-1.5 py-1 text-[10px] font-medium ${
              voiceAskMode
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-stone-200 bg-white text-stone-500"
            }`}
          >
            问小议
          </button>
          <HoldToTalkButton
            disabled={frozen || isMuted}
            onFinal={(value) => {
              if (voiceAskMode) {
                setVoiceAskMode(false);
                void askCompanionByVoice(value);
                return;
              }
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
            placeholder={
              isMuted
                ? "你已被设为只读"
                : frozen
                  ? "议题已冻结，暂不能发言"
                  : composerPlaceholder(issue?.current_stage)
            }
            disabled={isMuted}
            className={`w-full rounded-xl bg-gray-50 px-3 outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-orange-200 disabled:text-gray-400 ${
              projector ? "py-3 text-base" : "py-2 text-sm"
            }`}
          />
          <button
            type="submit"
            disabled={busy || isMuted || (Boolean(userId) && (!membershipLoaded || !isMember))}
            className={`shrink-0 whitespace-nowrap rounded-xl bg-orange-400 font-medium text-white shadow-sm transition hover:bg-orange-500 disabled:opacity-40 ${
              projector ? "px-5 py-3 text-base" : "px-4 py-2 text-sm"
            }`}
          >
            {isAssistantDirected(text) && !asSystem ? "让小议接住" : "发送"}
          </button>
        </div>
        {isHost && professionalMode && (
          <label className="mt-2 flex items-center gap-2 text-xs text-black/50">
            <input type="checkbox" checked={asSystem} onChange={(event) => setAsSystem(event.target.checked)} />
            以系统消息发送
          </label>
        )}
      </form>
      </>
      )}

      {error && (
        <p data-testid="room-error" className="mt-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-600">
          {error}
        </p>
      )}
      {(masterBusy || masterReply) && (
        <section
          data-testid="room-master-reply"
          className={`mt-3 rounded-2xl border p-3 shadow-sm ${
            masterReply?.error ? "border-amber-200 bg-amber-50/70" : "border-teal-100 bg-white"
          }`}
        >
          <div className="flex items-center gap-2 text-[11px] text-stone-500">
            <XiaoyiFace size={24} state={masterBusy ? "thinking" : "speaking"} />
            <span className="rounded-full bg-teal-50 px-2 py-0.5 font-medium text-teal-800">
              小议 · {masterReply?.intentLabel ?? "正在路由"}
            </span>
            {masterReply?.communityName && <span>· {masterReply.communityName}</span>}
            {masterReply?.contextLabel && <span>· 上下文：{masterReply.contextLabel}</span>}
            <span className="min-w-0 break-words text-stone-400">· {masterReply?.sourceLabel ?? "模板"}</span>
          </div>
          <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-stone-700">
            {masterBusy ? "小议正在看你这句话该怎么接…" : masterReply?.text}
          </p>
          {masterReply && masterReply.cards.length > 0 && (
            <div className="mt-2 space-y-2">
              {masterReply.cards.map((card) => (
                <div key={card.id} className="rounded-xl border border-orange-100 bg-orange-50/40 p-2.5">
                  {card.title && <p className="text-xs font-semibold text-stone-800">{card.title}</p>}
                  {card.detail && <p className="mt-0.5 text-[11px] leading-5 text-stone-600">{card.detail}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(card.requires_confirmation || card.primary?.action || card.primary?.href) && (
                      <button
                        type="button"
                        data-testid="room-master-card-confirm"
                        onClick={() => void confirmMasterCard(card)}
                        className="rounded-full bg-teal-700 px-3 py-1 text-[11px] font-medium text-white transition hover:bg-teal-800"
                      >
                        {card.confirm_label ?? card.primary?.label ?? "确认发送"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMasterReply((prev) => (prev ? { ...prev, cards: [] } : prev))}
                      className="rounded-full border border-stone-200 bg-white px-3 py-1 text-[11px] text-stone-500"
                    >
                      关闭
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {notice && (
        <div
          data-testid="room-notice"
          className="mt-3 rounded-2xl bg-gray-50 p-3 text-sm text-gray-500"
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

        </div>
        </div>

        {!embedded && !projector && rightOpen && (
          <button
            type="button"
            aria-label="拖拽调整右栏宽度"
            data-testid="right-rail-resizer"
            onPointerDown={(event) => startPanelResize("right", event)}
            className="hidden w-1 shrink-0 cursor-col-resize touch-none bg-transparent transition hover:bg-orange-200/70 lg:block"
          />
        )}

        {!embedded && !projector && (
          <RoomRightRail
            open={rightOpen}
            keyboardOffset={keyboardOffset}
            hasUpdate={xiaoyiDot}
            onOpen={() => setRightOpen(true)}
            onClose={() => setRightOpen(false)}
            issueId={issueId}
            canManage={canManage}
            toolsDisabled={Boolean(userId) && (!membershipLoaded || !isMember)}
            stage={issue?.current_stage ?? null}
            professionalMode={professionalMode}
            ttsSupported={ttsSupported}
            autoPlay={autoPlay}
            onToggleAutoPlay={toggleAutoPlay}
            onChangeRoomMode={() => changeRoomMode(professionalMode ? "simple" : "professional")}
            onOpenCompanion={(mode) => {
              setRightOpen(false);
              if (mode === "advise") {
                setCompanionQuote(null);
                setCompanionStartMode("advise");
              } else {
                setCompanionStartMode("sandbox");
              }
              setCompanionOpen(true);
            }}
            onOpenKb={() => {
              if (isDesktop) setKbOpen(true);
              else {
                setRightOpen(false);
                setKbOpen(true);
              }
            }}
            onOpenDraft={() => {
              if (isDesktop) setDraftOpen(true);
              else {
                setRightOpen(false);
                setDraftOpen(true);
              }
            }}
            onOpenIcebreaker={() => {
              if (!isDesktop) setRightOpen(false);
              void searchIcebreaker();
            }}
            onSummarize={() => {
              if (!isDesktop) setRightOpen(false);
              void runSummary();
            }}
            onOpenStress={() => {
              if (!isDesktop) setRightOpen(false);
              setStressOpen(true);
            }}
            onNudge={() => void nudgeRoom()}
            attachments={roomAttachments}
            onPreviewImage={(item) => setPreviewImage(item)}
          />
        )}
      </div>

      <BottomSheet open={sheet === "metrics"} onClose={() => setSheet(null)} title="利益量化滑块">
        {interestMetrics.length > 0 && ["POSITIONING", "HYBRIDIZING"].includes(issue?.current_stage ?? "") ? (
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
        ) : (
          <p className="rounded-xl bg-white p-3 text-xs leading-5 text-stone-500">
            当前阶段还没有可量化的利益项。先把各自的主张发出来，我会在“提出主张 / 方案讨论”阶段把滑块递给你。
          </p>
        )}
      </BottomSheet>

      <BottomSheet open={sheet === "map"} onClose={() => setSheet(null)} title="分歧地图">
        {divergence ? (
          <DivergenceMapCard
            nodes={divergence.nodes}
            summary={buildFramingSummary(divergence.nodes)}
            stageVersion={divergence.stage_version}
          />
        ) : (
          <p className="rounded-xl bg-white p-3 text-xs leading-5 text-stone-500">
            分歧地图还没生成。主持人进入“议题塑形”后，我会把“要不要做 / 怎么做 / 谁承担”拆开。
          </p>
        )}
      </BottomSheet>

      <BottomSheet open={sheet === "bundles"} onClose={() => setSheet(null)} title="方案包盲评">
        {bundles.length > 0 ? (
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
        ) : (
          <p className="rounded-xl bg-white p-3 text-xs leading-5 text-stone-500">
            还没有方案包。进入“方案讨论”后，我会从各方的可接受边界里拼出 2—4 个方案供大家盲评。
          </p>
        )}
      </BottomSheet>

      <BottomSheet open={sheet === "pause"} onClose={() => setSheet(null)} title="阶段性分歧报告">
        {pauseReport ? (
          <PauseReportCard report={pauseReport} />
        ) : (
          <p className="rounded-xl bg-white p-3 text-xs leading-5 text-stone-500">
            还没有阶段性分歧报告。休会不是失败，是正式产出，需要时会自动生成。
          </p>
        )}
      </BottomSheet>

      {draftOpen && (
        <BottomSheet open wide onClose={() => setDraftOpen(false)} title="整理立场卡 · 议小伴陪你写">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section data-testid="position-draft-panel" className="rounded-2xl border border-orange-100 bg-[#fffdfa] p-4">
          <h2 className="text-sm font-medium">整理立场卡</h2>
          <p className="mt-1 text-xs text-black/50">写下你的原话，AI 帮忙整理，发布前由你逐项确认。</p>
          <textarea
            id="position-raw-input"
            data-testid="position-raw-input"
            value={rawInput}
            onChange={(event) => setRawInput(event.target.value)}
            rows={4}
            placeholder="例如：我同意地面车位轮换。理由是固定车位对新车不公平。可接受的条件：老住户优先抽签。"
            className="mt-3 w-full resize-none rounded-xl border border-orange-200 bg-white p-3 text-sm leading-6 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
          />
          <button
            type="button"
            data-testid="position-create-draft"
            onClick={createDraft}
            disabled={busy || !rawInput.trim()}
            className="mt-2 min-h-10 rounded-xl bg-orange-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-orange-700 disabled:opacity-50"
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
                <CompanionTextareaGuide scene="position_reason" ownerId={userId} placement="top" className="mt-1">
                  <textarea
                    value={draft.reasons}
                    onChange={(event) => setDraft({ ...draft, reasons: event.target.value })}
                    rows={2}
                    className="w-full resize-none rounded-lg border border-black/15 px-2 py-1.5 text-sm"
                  />
                </CompanionTextareaGuide>
              </label>
              <label className="block text-xs text-black/50">
                可接受的条件边界（每行一条）
                <CompanionTextareaGuide scene="position_boundary" ownerId={userId} placement="top" className="mt-1">
                  <textarea
                    value={draft.boundaries}
                    onChange={(event) => setDraft({ ...draft, boundaries: event.target.value })}
                    rows={3}
                    className="w-full resize-none rounded-lg border border-black/15 px-2 py-1.5 text-sm"
                  />
                </CompanionTextareaGuide>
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
            <PositionCompanionWizard
              ownerId={userId}
              rawInput={rawInput}
              busy={busy}
              onFillRaw={setRawInput}
              onFocusRaw={() => document.getElementById("position-raw-input")?.focus()}
              onPolish={() => void createDraft()}
            />
          </div>
        </BottomSheet>
      )}

      {kbOpen && (
        <BottomSheet open onClose={() => setKbOpen(false)} title="依据与案例">
        <section data-testid="kb-panel" className="rounded-xl border border-black/10 bg-white p-4">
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
        </BottomSheet>
      )}

      {stressOpen && (
        <BottomSheet open onClose={() => setStressOpen(false)} title="压力测试">
        <section data-testid="stress-test-form" className="rounded-xl border border-black/10 bg-white p-4">
          <h2 className="text-sm font-medium">压力测试</h2>
          <p className="mt-1 text-xs text-black/50">
            只针对你自己的立场，检查是否经得起追问；系统不会判定对错，也不会建议你让步。
          </p>
          {ownCardId ? (
            <p className="mt-2 text-xs text-black/60">将使用你最近发布的立场卡进行压力测试。</p>
          ) : (
            <CompanionTextareaGuide scene="stress_test" ownerId={userId} className="mt-2">
              <textarea
                value={stressRaw}
                onChange={(event) => setStressRaw(event.target.value)}
                rows={3}
                placeholder="还没有已发布的立场卡时，可以先写下你的主张与可接受条件。"
                className="w-full rounded-lg border border-black/15 p-2 text-sm outline-none focus:border-black/40"
              />
            </CompanionTextareaGuide>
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
        </BottomSheet>
      )}

      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`查看图片：${previewImage.name}`}
          data-testid="image-preview"
          className="yj-fade-in fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setPreviewImage(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            aria-label="关闭图片预览"
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-2xl text-white backdrop-blur"
          >
            ×
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewImage.url}
            alt={previewImage.name}
            className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
          <p className="absolute bottom-5 left-1/2 max-w-[80%] -translate-x-1/2 truncate text-sm text-white/70">
            {previewImage.name} · 点击空白处关闭
          </p>
        </div>
      )}

      {!mascotHidden && !SERVICE_LAYER_ENABLED && (
        <XiaoyiMascot
          state={mascotState}
          dot={xiaoyiDot}
          onActivate={() => setXiaoyiDot(false)}
          speech={mascotSpeech}
          speechKey={mascotSpeechKey}
          keyboardOffset={keyboardOffset}
          onOpenCompanion={() => {
            setCompanionQuote(null);
            setCompanionOpen(true);
          }}
          onOpenPanel={() => setRightOpen(true)}
          edgeOffset={embedded ? 0 : isDesktop ? (rightOpen ? rightWidth + 24 : 88) : 0}
          mood={mascotMood}
        />
      )}
      {/* 第六十五阶段：匿名表态已收进输入框“更多”菜单，不再与悬浮小议并排堆叠 */}

      {anonymousOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 px-4 pb-6 sm:items-center sm:pb-0">
          <div
            data-testid="anonymous-stance-sheet"
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-stone-800">匿名表态</h2>
                <p className="mt-1 text-[11px] leading-5 text-stone-500">
                  不用打字，也不用露脸。别人只会看到“楼栋 · 匿名邻居”，不会看到你的头像和名字。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAnonymousOpen(false)}
                className="ml-auto shrink-0 text-xs text-stone-400"
              >
                关闭
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {(
                [
                  { value: "support", label: "支持", tone: "border-emerald-300 bg-emerald-50 text-emerald-800" },
                  { value: "oppose", label: "反对", tone: "border-rose-300 bg-rose-50 text-rose-800" },
                  { value: "neutral", label: "无所谓", tone: "border-stone-300 bg-stone-100 text-stone-700" },
                ] as const
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setAnonymousStance(item.value)}
                  className={`rounded-xl border px-2 py-3 text-sm font-medium transition ${
                    anonymousStance === item.value ? `${item.tone} ring-2 ring-offset-1 ring-stone-300` : "border-stone-200 text-stone-500"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <label className="mt-3 block">
              <span className="text-[11px] text-stone-500">要不要补一句？（选填，最多 120 字）</span>
              <textarea
                value={anonymousNote}
                onChange={(event) => setAnonymousNote(event.target.value.slice(0, 120))}
                rows={3}
                placeholder="例如：不想得罪邻居，但我真的受不了狗屎"
                className="mt-1 w-full resize-none rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs leading-5 text-stone-700 outline-none focus:border-stone-400"
              />
            </label>

            <p className="mt-2 text-[10px] leading-4 text-stone-400">
              匿名表态不写入你的名字，也不显示头像；后台只记录“有人表过态”，不保存这句话与你的对应关系。
            </p>
            {anonymousNotice && <p className="mt-2 text-[11px] text-stone-600">{anonymousNotice}</p>}
            <button
              type="button"
              data-testid="anonymous-stance-submit"
              disabled={anonymousBusy}
              onClick={() => void submitAnonymousStance()}
              className="mt-3 w-full rounded-full bg-stone-800 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              {anonymousBusy ? "正在匿名发布…" : "匿名发布"}
            </button>
          </div>
        </div>
      )}

      {!embedded && (
        <CompanionDrawer
          issueId={issueId}
          userId={userId}
          open={companionOpen}
          onClose={() => {
            setCompanionOpen(false);
            setCompanionQuote(null);
          }}
          onFill={fillFromCompanion}
          quoted={companionQuote}
          onAskKb={(query) => {
            setCompanionOpen(false);
            setKbQuery(query);
            setKbOpen(true);
          }}
          allowSandbox
          startMode={companionStartMode}
          stage={issue?.current_stage ?? null}
        />
      )}
      <Confetti trigger={celebrating ? issueId : null} />
    </main>
  );
}