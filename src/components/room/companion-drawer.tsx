"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useKeyboardOffset } from "@/lib/use-keyboard-offset";
import { useHoldToTalk } from "@/lib/use-hold-to-talk";
import {
  SANDBOX_DIFFICULTIES,
  SANDBOX_PERSONAS,
  sandboxDifficulty,
  type SandboxDifficulty,
  type SandboxPersona,
} from "@/lib/sandbox";
import { XiaoyiFace, XiaoyiLoadingFigure } from "@/components/room/xiaoyi-mascot";
import { summarizePublicMessage } from "@/lib/companion-advisor";
import { useCompanionName } from "@/lib/companion-name";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";
import { useSpeech } from "@/lib/use-speech";
import { SpeakButton } from "@/components/room/speak-button";
import type { TranslationResult } from "@/lib/generation-translator";
import { BYOK_REQUIRED_MESSAGE, providerLabel, sourceDescriptor } from "@/lib/agent-source";
import { detectMasterIntent } from "@/lib/intent-router";
import type { ActionCard } from "@/lib/agent-router";

interface Turn {
  role: "user" | "assistant";
  content: string;
  critique?: string[];
  coachTip?: string;
  cards?: ActionCard[];
  routingLabel?: string;
}

interface Citation {
  type: "issue" | "kb";
  id: string;
  title: string;
  href: string;
  snippet?: string;
  pending?: boolean;
}

interface CompanionResponse {
  subtext?: string;
  counterpart_summary?: string;
  reply?: string;
  suggestion?: string;
  source?: "llm" | "rule_fallback" | "community_memory";
  provider?: string | null;
  fallback_reason?: string | null;
  persona_hints?: string[];
  memory_hit?: boolean;
  citations?: Citation[];
  comparison?: {
    title: string;
    columns: string[];
    rows: Array<{ label: string; values: string[] }>;
    note: string;
  } | null;
  ai_unavailable?: boolean;
  ai_message?: string | null;
  care?: {
    message: string;
    href: string;
    cta: string;
  } | null;
  // 沙盘推演
  mode?: "sandbox";
  action?: "turn" | "conclude";
  persona?: SandboxPersona;
  persona_label?: string;
  difficulty?: SandboxDifficulty;
  difficulty_label?: string;
  opponent_reply?: string;
  critique?: string[];
  coach_tip?: string;
  strengths?: string[];
  risks?: string[];
  error?: string;
  message?: string;
}

const QUICK_PROMPTS_FALLBACK = ["我该说啥？", "帮我把话说清楚"];

/** 按当前议事阶段给出不同的“不会说”入口，避免答非所问 */
function quickPromptsForStage(stage?: string | null): string[] {
  switch (stage) {
    case "DRAFT":
    case "FRAMING":
      return ["我该说啥？", "帮我把担心说成事实", "去年类似的事怎么处理的？"];
    case "POSITIONING":
      return ["我该怎么提要求？", "帮我写一条底线", "我怕被说自私"];
    case "HYBRIDIZING":
      return ["我看不出方案好坏", "帮我挑挑方案的刺", "维保责任该谁承担？"];
    case "CONSOLIDATING":
      return ["签字前我该检查什么？", "帮我写一条确认条件", "少数意见会不会被忽略？"];
    default:
      return QUICK_PROMPTS_FALLBACK;
  }
}

const STAGE_NAMES: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案盲评",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const SANDBOX_PROMPTS = [
  "我马上要在群里说我不接受目前的补偿方案，你扮演低层住户跟我对练一下。",
  "我想让物业承担施工期噪音的补偿，帮我练一下怎么说。",
];

/** 私域军师的三个快捷“假想敌” */
const QUICK_PERSONAS: Array<{ id: SandboxPersona; label: string; difficulty: SandboxDifficulty }> = [
  { id: "committee", label: "模拟居委会主任", difficulty: "legal" },
  { id: "high_floor", label: "模拟强硬的高层邻居", difficulty: "angry" },
  { id: "property", label: "模拟挑刺的物业", difficulty: "legal" },
];

/**
 * “议小伴”私聊抽屉：绝对私密。
 * 铁律：这里只生成话术，绝不调用发消息接口；用户点“填入输入框”后，
 * 仍需自己回到议见厅亲自点“发送”，博弈的最终决定权永远在人手里。
 */
export function CompanionDrawer({
  issueId,
  userId = null,
  open,
  onClose,
  onFill,
  quoted = null,
  allowSandbox = true,
  startMode = "advise",
  stage = null,
}: {
  issueId: string;
  /** 用账号隔离专属昵称，避免同设备换账号后串名 */
  userId?: string | null;
  open: boolean;
  onClose: () => void;
  onFill: (text: string) => void;
  /** 用户双击 / 点“私聊”引用的公开发言 */
  quoted?: { author: string; body: string } | null;
  /** 让私聊里查到的依据直接打开公域“查依据”面板 */
  onAskKb?: (query: string) => void;
  allowSandbox?: boolean;
  startMode?: "advise" | "sandbox";
  /** 当前议题阶段：决定快捷问题与话术模板 */
  stage?: string | null;
}) {
  const [mode, setMode] = useState<"advise" | "sandbox">("advise");
  const { supported: ttsSupported, speakingId, speak, stop: stopSpeaking } = useSpeech();
  const [difficulty, setDifficulty] = useState<SandboxDifficulty>("gentle");
  const [personaOverride, setPersonaOverride] = useState<SandboxPersona | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [subtext, setSubtext] = useState("");
  const [copied, setCopied] = useState(false);
  const [counterpart, setCounterpart] = useState("");
  const [source, setSource] = useState<"llm" | "rule_fallback" | "community_memory" | "template" | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [personaHints, setPersonaHints] = useState<string[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [comparison, setComparison] = useState<{
    title: string;
    columns: string[];
    rows: Array<{ label: string; values: string[] }>;
    note: string;
  } | null>(null);
  const [strengths, setStrengths] = useState<string[]>([]);
  const [risks, setRisks] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [care, setCare] = useState<CompanionResponse["care"]>(null);
  const [translation, setTranslation] = useState<TranslationResult | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [translationProvider, setTranslationProvider] = useState<string | null>(null);
  const [translationNotice, setTranslationNotice] = useState<string | null>(null);
  const [translationCopied, setTranslationCopied] = useState(false);
  const [quickHelpOpen, setQuickHelpOpen] = useState(false);
  const [namingOpen, setNamingOpen] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const {
    name: companionName,
    stored: companionNameStored,
    loaded: companionNameLoaded,
    save: saveCompanionName,
  } = useCompanionName(userId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const keyboardOffset = useKeyboardOffset();
  const {
    supported: voiceSupported,
    listening,
    live,
    start: startVoice,
    stop: stopVoice,
  } = useHoldToTalk((text) => {
    void ask(undefined, text);
  });

  const difficultyMeta = sandboxDifficulty(difficulty);
  const personaMeta =
    SANDBOX_PERSONAS.find((item) => item.id === (personaOverride ?? difficultyMeta.default_persona)) ??
    SANDBOX_PERSONAS[0];
  const userTurnCount = turns.filter((turn) => turn.role === "user").length;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setQuickHelpOpen(false);
    setMode(allowSandbox ? startMode : "advise");
  }, [open, allowSandbox, startMode]);

  // 第一次召唤：先认识彼此，再进入私聊；以后可从标题旁随时改名
  useEffect(() => {
    if (!open || !companionNameLoaded || companionNameStored) return;
    setNameInput("");
    setNamingOpen(true);
  }, [open, companionNameLoaded, companionNameStored]);

  useEffect(() => {
    if (!open || namingOpen) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 260);
    return () => window.clearTimeout(timer);
  }, [open, namingOpen]);

  useEffect(() => {
    if (!open) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [open, turns, loading, suggestion, subtext]);

  // 不再主动拉取“跨议题简报”：用户没提问时，议小伴不主动说话

  function copySuggestion() {
    if (!suggestion) return;
    void navigator.clipboard
      ?.writeText(suggestion)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => setCopied(false));
  }

  function switchMode(next: "advise" | "sandbox") {
    if (next === mode) return;
    setMode(next);
    setTurns([]);
    setInput("");
    setSuggestion("");
    setCounterpart("");
    setCitations([]);
    setPersonaHints([]);
    setStrengths([]);
    setRisks([]);
    setFallbackReason(null);
    setSource(null);
    setError(null);
    inputRef.current?.focus();
  }

  async function ask(event?: FormEvent, override?: string) {
    event?.preventDefault();
    const message = (override ?? input).trim();
    if (!message || loading) return;
    setError(null);
    setSuggestion("");
    setSubtext("");
    setCounterpart("");
    setSource(null);
    setFallbackReason(null);
    setCitations([]);
    setStrengths([]);
    setRisks([]);
    setCare(null);
    const nextTurns: Turn[] = [...turns, { role: "user", content: message }];
    setTurns(nextTurns);
    if (!override) setInput("");
    setLoading(true);
    try {
      // 第七十二阶段：强意图（搬离/发起议题/查依据/问判例/催办/我的履约/调解话术/沉默者关怀）由总管家先路由
      if (mode === "advise" && detectMasterIntent(message) !== "personal_whisper") {
        const routedResponse = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            side: "resident",
            scene: "companion",
            context: { kind: "issue", id: issueId, label: "当前议题" },
          }),
        });
        const routedPayload = (await routedResponse.json()) as {
          reply?: { text?: string; cards?: ActionCard[]; source?: "llm" | "rule_fallback" | "community_memory" | "template"; provider?: string | null };
          routing?: { intent_label?: string; community_name?: string | null; context?: string; source_label?: string };
          message?: string;
          error?: string;
        };
        if (!routedResponse.ok || !routedPayload.reply?.text) {
          throw new Error(routedPayload.message ?? routedPayload.error ?? "小议暂时没有回应");
        }
        setTurns([
          ...nextTurns,
          {
            role: "assistant",
            content: routedPayload.reply.text,
            cards: routedPayload.reply.cards ?? [],
            routingLabel: [
              routedPayload.routing?.intent_label,
              routedPayload.routing?.community_name,
              routedPayload.routing?.context ? `上下文：${routedPayload.routing.context}` : null,
              routedPayload.routing?.source_label,
            ]
              .filter(Boolean)
              .join(" · "),
          },
        ]);
        setSource(routedPayload.reply.source ?? "template");
        setProvider(routedPayload.reply.provider ?? null);
        return;
      }
      const response = await fetch(`/api/issues/${issueId}/companion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "sandbox"
            ? {
                mode: "sandbox",
                action: "turn",
                difficulty,
                persona: personaOverride ?? undefined,
                message,
                history: turns.slice(-10).map(({ role, content }) => ({ role, content })),
              }
            : {
                message,
                history: turns.slice(-8),
                quoted: quoted ? { author: quoted.author, body: quoted.body } : undefined,
              }
        ),
      });
      const payload = (await response.json()) as CompanionResponse;
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "议小伴暂时没有回应");
      if (payload.ai_unavailable) {
        setError(payload.ai_message ?? BYOK_REQUIRED_MESSAGE);
      }
      if (mode === "sandbox") {
        setTurns([
          ...nextTurns,
          {
            role: "assistant",
            content: payload.opponent_reply ?? "",
            critique: payload.critique ?? [],
            coachTip: payload.coach_tip ?? "",
          },
        ]);
        setSource(payload.source ?? "llm");
        setProvider(payload.provider ?? null);
        setFallbackReason(payload.fallback_reason ?? null);
        return;
      }
      setTurns([...nextTurns, { role: "assistant", content: payload.reply ?? "" }]);
      setSuggestion(payload.suggestion ?? "");
      setSubtext(payload.subtext ?? "");
      setCounterpart(payload.counterpart_summary ?? "");
      setSource(payload.source ?? "llm");
      setProvider(payload.provider ?? null);
      setFallbackReason(payload.fallback_reason ?? null);
      setPersonaHints(payload.persona_hints ?? []);
      setCitations(payload.citations ?? []);
      setComparison(payload.comparison ?? null);
      setCare(payload.care ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "议小伴暂时没有回应");
    } finally {
      setLoading(false);
    }
  }

  async function concludeSandbox() {
    if (loading || userTurnCount === 0) return;
    setError(null);
    setSuggestion("");
    setStrengths([]);
    setRisks([]);
    setLoading(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/companion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "sandbox",
          action: "conclude",
          difficulty,
          persona: personaOverride ?? undefined,
          history: turns.slice(-12).map(({ role, content }) => ({ role, content })),
        }),
      });
      const payload = (await response.json()) as CompanionResponse;
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "议小伴暂时没有回应");
      if (payload.ai_unavailable) {
        setError(payload.ai_message ?? BYOK_REQUIRED_MESSAGE);
      }
      setSuggestion(payload.suggestion ?? "");
      setStrengths(payload.strengths ?? []);
      setRisks(payload.risks ?? []);
      setSource(payload.source ?? "llm");
      setProvider(payload.provider ?? null);
      setFallbackReason(payload.fallback_reason ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "议小伴暂时没有回应");
    } finally {
      setLoading(false);
    }
  }

  function submitCompanionName(event?: FormEvent) {
    event?.preventDefault();
    const saved = saveCompanionName(nameInput || "议小伴");
    if (!saved) {
      setError("名字支持 1—12 个字符，请不要包含特殊括号。");
      return;
    }
    setNamingOpen(false);
    setError(null);
    setTurns((previous) => [
      ...previous,
      { role: "assistant", content: `好，以后我就叫「${saved}」。有我在，咱们慢慢把事情谈拢。` },
    ]);
  }

  function runQuickHelp(kind: "rebut" | "stance" | "bundle") {
    setQuickHelpOpen(false);
    const target = quoted ? `${quoted.author} 刚才的发言「${quoted.body.slice(0, 120)}」` : "刚才那位邻居的观点";
    const prompt =
      kind === "rebut"
        ? `帮我反驳${target}。先接住对方合理关切，再指出我真正不同意的点，最后给一段不卑不亢、可直接填入公屏的回应。`
        : kind === "stance"
          ? "帮我表个态：把我的立场、理由和可接受边界整理成一段第一人称话术；我没说过的条件保留 XX 占位，不要替我编造。"
          : "帮我看看方案A的漏洞，重点检查预算差异、后期维保责任、施工期影响和少数人的条件是否被漏掉，并给我一句可填入公屏的质疑话术。";
    void ask(undefined, prompt);
  }

  async function translateQuoted() {
    if (!quoted || translating) return;
    setTranslating(true);
    setTranslationError(null);
    setTranslation(null);
    setTranslationNotice(null);
    setTranslationProvider(null);
    setTranslationCopied(false);
    try {
      const response = await fetch(`/api/issues/${issueId}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: quoted.body, author: quoted.author }),
      });
      const payload = (await response.json()) as {
        translation?: TranslationResult;
        error?: string;
        message?: string;
        provider?: string;
        notice?: string | null;
      };
      if (!response.ok || !payload.translation) {
        throw new Error(payload.message ?? payload.error ?? "翻译失败");
      }
      setTranslation(payload.translation);
      setTranslationProvider(payload.provider ?? (payload.translation.source === "ai" ? "platform" : "rule"));
      setTranslationNotice(payload.notice ?? null);
      if (payload.notice) setTranslationError(`${payload.notice}。当前是规则版翻译，可能不够贴合。`);
    } catch (reason) {
      setTranslationError(reason instanceof Error ? reason.message : "翻译失败");
    } finally {
      setTranslating(false);
    }
  }

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/35 backdrop-blur-[2px]" onClick={onClose} />
      <section
        data-testid="companion-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`我的${companionName}`}
        className="yj-drawer-up fixed inset-x-0 bottom-0 z-[71] flex h-[78dvh] max-h-[720px] flex-col rounded-t-3xl bg-white shadow-2xl"
        style={{
          bottom: keyboardOffset,
          height: keyboardOffset > 0 ? `calc(100dvh - ${keyboardOffset + 10}px)` : undefined,
        }}
      >
        <header className="flex items-start justify-between gap-3 border-b border-orange-100 px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <XiaoyiFace size={28} state="idle" />
              <h2 className="text-sm font-semibold">{companionName} · 我的社区伙伴</h2>
              <span className="rounded-full bg-gray-50 px-2 py-0.5 text-[10px] text-gray-400">私密</span>
              <button
                type="button"
                data-testid="companion-rename"
                onClick={() => {
                  setNameInput(companionName);
                  setNamingOpen(true);
                }}
                className="rounded-full px-1.5 py-0.5 text-[10px] text-stone-400 transition hover:bg-orange-50 hover:text-orange-700"
              >
                改名
              </button>
            </div>
            <p
              data-testid="companion-privacy"
              className="mt-1 inline-block text-[11px] leading-4 text-gray-400"
            >
              🔒 私密空间，你的发言/吐槽不会让任何人看到
            </p>
            <div className="mt-2 flex gap-1.5">
              <button
                type="button"
                data-testid="companion-mode-advise"
                onClick={() => switchMode("advise")}
                className={
                  mode === "advise"
                    ? "rounded-full bg-gray-100 px-3 py-1 text-[11px] font-medium text-gray-800"
                    : "rounded-full bg-gray-50 px-3 py-1 text-[11px] text-gray-500"
                }
              >
                聊聊天 / 查历史
              </button>
              {allowSandbox && (
                <button
                  type="button"
                  data-testid="companion-mode-sandbox"
                  onClick={() => switchMode("sandbox")}
                  className={
                    mode === "sandbox"
                      ? "rounded-full bg-gray-100 px-3 py-1 text-[11px] font-medium text-gray-800"
                      : "rounded-full bg-gray-50 px-3 py-1 text-[11px] text-gray-500"
                  }
                >
                  沙盘推演（对练）
                </button>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-black/40 hover:text-black" aria-label="关闭议小伴">
            关闭
          </button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {quoted && (
            <div
              data-testid="companion-quoted"
              className="rounded-2xl bg-gray-50 p-3"
            >
              <p className="text-[10px] text-amber-800/70">你点了 {quoted.author} 的发言（只在这里可见）</p>
              <p className="mt-1 text-xs leading-5 text-amber-950">「{quoted.body}」</p>
              <p data-testid="companion-summary" className="mt-2 rounded-xl bg-white px-2.5 py-2 text-xs font-medium leading-5 text-teal-900 ring-1 ring-teal-100">
                一句话速读：{summarizePublicMessage(quoted.author, quoted.body)}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="companion-analyze-quote"
                  onClick={() => {
                    if (mode !== "advise") switchMode("advise");
                    void ask(undefined, `帮我分析 ${quoted.author} 这句话的潜台词，并给一段不卑不亢的回复`);
                  }}
                  className="rounded-full bg-amber-700 px-3 py-1 text-[11px] font-medium text-white"
                >
                  分析潜台词
                </button>
                <button
                  type="button"
                  data-testid="companion-translate"
                  onClick={() => void translateQuoted()}
                  disabled={translating}
                  className="rounded-full bg-teal-700 px-3 py-1 text-[11px] font-medium text-white disabled:bg-stone-300"
                >
                  {translating ? "翻译中…" : "跨代际翻译"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (mode !== "sandbox") switchMode("sandbox");
                    setInput(`我准备在群里回应这句话：「${quoted.body}」`);
                    inputRef.current?.focus();
                  }}
                  className="rounded-full border border-amber-300 bg-white px-3 py-1 text-[11px] text-amber-900"
                >
                  拿这句话对练
                </button>
              </div>
            </div>
          )}

          {translating && (
            <p className="rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-800">
              小议正在读这句话的言外之意，通常需要 10–30 秒；模型不可用时会自动改用本地规则给你一版参考。
            </p>
          )}

          {translationError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{translationError}</p>
          )}

          {translation && (
            <div
              data-testid="companion-translation"
              className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/80 via-white to-orange-50/50 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-teal-900">跨代际翻译 · 只在这里可见</h3>
                <span
                  data-testid="companion-translation-source"
                  className="rounded-full bg-white px-2 py-0.5 text-[9px] text-stone-500 ring-1 ring-stone-200"
                >
                  {translation.source === "ai" ? `AI 生成 · ${providerLabel(translationProvider)}` : "规则版兜底 · 可能不够贴合"} ·{" "}
                  {translation.confidence === "high" ? "较有把握" : translation.confidence === "medium" ? "供参考" : "证据不足"}
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-stone-500">{translation.literal}</p>
              <div className="mt-2 space-y-2">
                <div className="rounded-xl bg-white/90 p-2.5">
                  <p className="text-[10px] font-medium text-teal-800">他可能真正在意的是</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-stone-700">{translation.core_need}</p>
                  <p className="mt-1 text-[11px] leading-5 text-stone-500">{translation.subtext}</p>
                </div>
                <div className="rounded-xl border border-orange-100 bg-white/90 p-2.5">
                  <div className="flex items-center gap-2">
                    <p className="text-[10px] font-medium text-orange-800">可以这样接话</p>
                    <span className="ml-auto">
                      <SpeakButton
                        text={translation.suggested_reply}
                        supported={ttsSupported}
                        active={speakingId === "translation-reply"}
                        onSpeak={() => speak(translation.suggested_reply, "translation-reply")}
                        onStop={stopSpeaking}
                      />
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-5 text-stone-700">{translation.suggested_reply}</p>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(translation.suggested_reply);
                        setTranslationCopied(true);
                      } catch {
                        onFill(translation.suggested_reply);
                      }
                    }}
                    className="mt-1.5 rounded-full bg-orange-600 px-3 py-1 text-[10px] font-medium text-white"
                  >
                    {translationCopied ? "已复制，回到公屏自己发" : "复制话术"}
                  </button>
                </div>
                <div className="rounded-xl bg-amber-50 p-2.5">
                  <p className="text-[10px] font-medium text-amber-900">别踩的雷</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-amber-900/80">{translation.avoid}</p>
                </div>
              </div>
              <p className="mt-2 text-[9px] leading-4 text-stone-400">{translation.disclaimer}</p>
            </div>
          )}

          {turns.length === 0 && mode === "advise" && (
            <div className="rounded-2xl bg-gray-50 p-3 text-[13px] leading-5 text-gray-500">
              <p className="font-semibold text-gray-700">
                {stage === "DRAFT" || stage === "FRAMING"
                  ? "别怕，有我在，咱们心平气和地聊。"
                  : "不知道怎么说？告诉我你在纠结什么。"}
              </p>
              <p className="mt-1">
                我会按当前阶段
                {stage && STAGE_NAMES[stage] ? `（${STAGE_NAMES[stage]}）` : ""}
                给你一段可以直接填入公屏的草稿，发不发由你决定。
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {quickPromptsForStage(stage).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setInput(prompt);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full bg-white px-2.5 py-1 text-[11px] text-gray-500 shadow-sm"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.length === 0 && mode === "sandbox" && (
            <div
              data-testid="sandbox-intro"
              className="rounded-2xl bg-gray-50 p-3 text-xs leading-5 text-gray-600"
            >
              <p className="font-medium">先选对手难度，再开始私下过招。</p>
              <p className="mt-1 text-teal-900/80">
                三种对手有不同的说话逻辑。练完再总结话术，由你自己决定改不改、发不发。
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5" data-testid="companion-personas">
                {QUICK_PERSONAS.map((persona) => (
                  <button
                    key={persona.id}
                    type="button"
                    data-testid={`companion-persona-${persona.id}`}
                    aria-pressed={personaOverride === persona.id}
                    onClick={() => {
                      setPersonaOverride(persona.id);
                      setDifficulty(persona.difficulty);
                      inputRef.current?.focus();
                    }}
                    className={
                      personaOverride === persona.id
                        ? "rounded-full bg-orange-50 px-3 py-1 text-[11px] font-medium text-orange-600"
                        : "rounded-full bg-gray-50 px-3 py-1 text-[11px] text-gray-500"
                    }
                  >
                    {persona.label}
                  </button>
                ))}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {SANDBOX_DIFFICULTIES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`sandbox-difficulty-${item.id}`}
                    aria-pressed={difficulty === item.id}
                    onClick={() => {
                      setDifficulty(item.id);
                      setPersonaOverride(null);
                    }}
                    className={
                      difficulty === item.id
                        ? "rounded-xl bg-orange-50 p-2.5 text-left text-orange-700 shadow-sm"
                        : "rounded-xl bg-gray-50 p-2.5 text-left text-gray-500"
                    }
                  >
                    <span className="block text-xs font-semibold leading-5">{item.label}</span>
                    <span className={difficulty === item.id ? "mt-1 block text-[10px] leading-4 text-orange-600/80" : "mt-1 block text-[10px] leading-4 text-gray-400"}>
                      {item.description}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[10px] leading-4 text-teal-800/70">
                本轮对手：{difficultyMeta.label} · 关注{personaMeta.concern}。强硬模拟不包含辱骂或人身攻击。
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SANDBOX_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setInput(prompt);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full bg-gray-50 px-2.5 py-1 text-[11px] text-gray-500"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn, index) => (
            <div
              key={`${turn.role}-${index}`}
              className={turn.role === "user" ? "flex justify-end" : "flex justify-start"}
            >
              <div
                className={
                  turn.role === "user"
                    ? "max-w-[86%] rounded-2xl rounded-br-md bg-orange-400 px-3 py-2 text-sm leading-6 text-white"
                    : "max-w-[90%] rounded-2xl rounded-bl-md bg-white px-3 py-2 text-sm leading-6 text-gray-600 shadow-sm"
                }
              >
                {turn.role === "assistant" && (
                  <p className="mb-0.5 text-[10px] font-medium text-teal-700">
                    {mode === "sandbox" ? `影子对手 · ${personaMeta.label} · ${difficultyMeta.label}（模拟）` : `${companionName}（只对你可见）`}
                  </p>
                )}
                <p className="whitespace-pre-wrap">{turn.content}</p>
                {turn.role === "assistant" && turn.routingLabel && (
                  <p data-testid="companion-drawer-routing" className="mt-1 break-words text-[9px] leading-4 text-stone-400">
                    {turn.routingLabel}
                  </p>
                )}
                {turn.role === "assistant" && turn.cards && turn.cards.length > 0 && (
                  <div className="mt-1.5 space-y-1.5">
                    {turn.cards.map((card) => (
                      <div key={card.id} className="rounded-lg border border-orange-100 bg-orange-50/50 p-2">
                        {card.detail && <p className="text-[11px] leading-5 text-stone-600">{card.detail}</p>}
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            data-testid="companion-drawer-card-confirm"
                            onClick={() => {
                              if (card.primary?.href && !card.primary?.action) {
                                window.location.href = card.primary.href;
                                return;
                              }
                              void fetch("/api/agent/action", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: card.primary?.action ?? "acknowledge",
                                  payload: { ...(card.primary?.payload ?? {}), card_id: card.id, agent: card.agent, kind: card.kind },
                                }),
                              }).then((res) => {
                                if (!res.ok) return;
                                setTurns((prev) =>
                                  prev.map((entry, entryIndex) =>
                                    entryIndex === index
                                      ? {
                                          ...entry,
                                          cards: (entry.cards ?? []).filter((item) => item.id !== card.id),
                                          content: `${entry.content}\n已确认。小议不会自动替你对外发送。`,
                                        }
                                      : entry
                                  )
                                );
                              });
                            }}
                            className="rounded-full bg-orange-600 px-2.5 py-1 text-[10px] font-medium text-white"
                          >
                            {card.confirm_label ?? card.primary?.label ?? "确认发送"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {turn.coachTip && (
                  <p className="mt-1 rounded-lg bg-teal-50 px-2 py-1 text-[11px] leading-5 text-teal-900">
                    教练提示：{turn.coachTip}
                  </p>
                )}
                {turn.critique && turn.critique.length > 0 && (
                  <ul
                    data-testid="sandbox-critique"
                    className="mt-1.5 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] leading-5 text-amber-900"
                  >
                    {turn.critique.map((item, critiqueIndex) => (
                      <li key={critiqueIndex}>· {item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-md bg-white px-3 py-2 text-xs text-gray-500 shadow-sm">
                {mode === "sandbox" ? "影子对手正在组织反驳…" : `${companionName}正在琢磨怎么帮你把话说清楚…`}
              </div>
            </div>
          )}

          {mode === "sandbox" && userTurnCount > 0 && !suggestion && (
            <button
              type="button"
              data-testid="sandbox-conclude"
              onClick={concludeSandbox}
              disabled={loading}
              className="w-full rounded-xl bg-gray-100 px-3 py-2 text-xs font-medium text-gray-700 disabled:opacity-50"
            >
              结束演练，总结最终话术
            </button>
          )}

          {comparison && comparison.columns.length >= 2 && mode === "advise" && (
            <div
              data-testid="companion-comparison"
              className="rounded-2xl border border-teal-100 bg-white p-3 shadow-sm"
            >
              <h3 className="text-xs font-semibold text-teal-800">{comparison.title}</h3>
              <div className="mt-2 overflow-hidden rounded-xl border border-stone-100">
                <div className="grid grid-cols-[64px_1fr_1fr] bg-stone-50 text-[10px] font-medium text-stone-500">
                  <span className="px-2 py-1.5">维度</span>
                  {comparison.columns.slice(0, 2).map((column) => (
                    <span key={column} className="border-l border-stone-100 px-2 py-1.5">
                      {column}
                    </span>
                  ))}
                </div>
                {comparison.rows.map((row) => (
                  <div
                    key={row.label}
                    className="grid grid-cols-[64px_1fr_1fr] border-t border-stone-100 text-[11px] leading-5 text-stone-600"
                  >
                    <span className="bg-stone-50/60 px-2 py-1.5 text-stone-500">{row.label}</span>
                    {row.values.slice(0, 2).map((value, index) => (
                      <span key={index} className="border-l border-stone-100 px-2 py-1.5">
                        {value}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
              <p className="mt-1.5 text-[10px] leading-4 text-stone-400">{comparison.note}</p>
            </div>
          )}

          {citations.length > 0 && mode === "advise" && (
            <div
              data-testid="companion-citations"
              className="rounded-2xl bg-gray-50 p-3"
            >
              <h3 className="text-xs font-medium text-stone-700">来源 · 本社区真实归档</h3>
              <ul className="mt-1.5 space-y-1.5">
                {citations.map((citation) => (
                  <li key={`${citation.type}-${citation.id}`} className="text-xs leading-5">
                    <a href={citation.href} className="text-teal-700 underline">
                      {citation.type === "issue" ? "议事纪要" : "智库"} · {citation.title}
                    </a>
                    {citation.pending && (
                      <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                        AI 复盘 · 待审核
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[10px] leading-4 text-black/40">
                以上内容来自本社区历史议题与专属知识库，AI 只做检索转述，不判断对错。
              </p>
            </div>
          )}

          {care && mode === "advise" && (
            <div
              data-testid="companion-care"
              className="rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50 via-white to-orange-50/60 p-3"
            >
              <div className="flex items-start gap-2.5">
                <XiaoyiFace size={34} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-teal-900">{companionName}陪你缓一缓</p>
                  <p className="mt-1 text-xs leading-5 text-stone-600">{care.message}</p>
                  <Link
                    href={care.href}
                    onClick={onClose}
                    className="mt-2 inline-flex rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white"
                  >
                    {care.cta} →
                  </Link>
                </div>
              </div>
            </div>
          )}

          {subtext && mode === "advise" && (
            <div
              data-testid="companion-subtext"
              className="rounded-2xl bg-gray-50 p-3"
            >
              <h3 className="text-xs font-medium text-gray-600">潜台词雷达</h3>
              <p className="mt-1 text-xs leading-5 text-gray-500">{subtext}</p>
              <p className="mt-1 text-[10px] leading-4 text-gray-400">
                这是基于公开文字的推测，不是对方确认的原意；重要的事建议当面再核对一句。
              </p>
            </div>
          )}

          {counterpart && mode === "advise" && (
            <div
              data-testid="companion-counterpart"
              className="rounded-2xl bg-gray-50 p-3"
            >
              <h3 className="text-xs font-medium text-amber-900">对方刚才的核心意思</h3>
              <p className="mt-1 text-xs leading-5 text-amber-900/80">{counterpart}</p>
              <p className="mt-1 text-[10px] leading-4 text-amber-800/70">
                这是议小伴对公开发言的概括，不代表对方本人确认，也不替你判断对错。
              </p>
            </div>
          )}

          {suggestion && (
            <div
              data-testid="companion-suggestion"
              className="rounded-2xl bg-gray-50 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-medium text-teal-900">
                  {mode === "sandbox" ? "沙盘演练总结话术" : `${companionName}拟的话术草稿`}
                </h3>
                <span
                  data-testid="companion-source"
                  className="rounded-full bg-white px-1.5 py-0.5 text-[10px] text-stone-500"
                >
                  {sourceDescriptor({ source, provider })}
                </span>
                <span className="ml-auto">
                  <SpeakButton
                    text={suggestion}
                    supported={ttsSupported}
                    active={speakingId === "companion-suggestion"}
                    onSpeak={() => speak(suggestion, "companion-suggestion")}
                    onStop={stopSpeaking}
                  />
                </span>
              </div>
              {mode === "advise" && personaHints.length > 0 && (
                <p className="mt-1 text-[10px] text-teal-800/70">
                  已参考你的偏好：{personaHints.join(" / ")}
                </p>
              )}
              {fallbackReason && (
                <p className="mt-1 text-[10px] leading-4 text-amber-700">说明：{fallbackReason}</p>
              )}
              <p className="mt-2 whitespace-pre-wrap rounded-xl border border-teal-200 bg-white p-2.5 text-sm leading-6 text-stone-700">
                {suggestion}
              </p>
              {strengths.length > 0 && (
                <div className="mt-2 rounded-xl bg-white/80 p-2 text-[11px] leading-5 text-teal-900">
                  <p className="font-medium">你做得好的地方</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {strengths.map((item, index) => (
                      <li key={index}>· {item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {risks.length > 0 && (
                <div className="mt-1.5 rounded-xl bg-white/80 p-2 text-[11px] leading-5 text-amber-900">
                  <p className="font-medium">仍可能被追问</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {risks.map((item, index) => (
                      <li key={index}>· {item}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  data-testid="companion-fill"
                  onClick={() => onFill(suggestion)}
                  className="flex-1 rounded-xl bg-orange-400 px-3 py-2 text-sm font-medium text-white"
                >
                  一键填入议见厅
                </button>
                <button
                  type="button"
                  data-testid="companion-copy"
                  onClick={copySuggestion}
                  className="rounded-xl border border-teal-300 bg-white px-3 py-2 text-sm text-teal-800"
                >
                  {copied ? "已复制" : "复制"}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] leading-4 text-stone-500">
                填入后不会自动发布。请你自己再看一遍、改一改，然后亲自点“发送”。
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              <p>{error}</p>
              <Link
                href="/console/admin?ai=exhausted"
                className="mt-1 inline-block font-medium underline"
              >
                若你是主持人，前往【系统设置 · AI 模型】配置 →
              </Link>
            </div>
          )}
        </div>

        <form onSubmit={ask} className="border-t border-orange-100 px-3 pb-3 pt-2">
          {mode === "advise" && (
            <div className="mb-2">
              <button
                type="button"
                data-testid="companion-quick-help"
                aria-expanded={quickHelpOpen}
                onClick={() => setQuickHelpOpen((value) => !value)}
                className="rounded-full bg-gradient-to-r from-orange-50 to-teal-50 px-3 py-1.5 text-[11px] font-medium text-orange-800 ring-1 ring-orange-100 transition hover:-translate-y-0.5"
              >
                ⚡ 快捷求助
              </button>
              {quickHelpOpen && (
                <div data-testid="companion-quick-help-menu" className="yj-bubble-in mt-2 grid gap-1.5 sm:grid-cols-3">
                  <button
                    type="button"
                    data-testid="companion-quick-rebut"
                    onClick={() => runQuickHelp("rebut")}
                    className="rounded-xl bg-orange-50 px-2.5 py-2 text-left text-[11px] font-medium text-orange-900 transition hover:bg-orange-100"
                  >
                    帮我反驳他
                    <span className="mt-0.5 block text-[10px] font-normal text-orange-700/70">不伤人，也不委屈自己</span>
                  </button>
                  <button
                    type="button"
                    data-testid="companion-quick-stance"
                    onClick={() => runQuickHelp("stance")}
                    className="rounded-xl bg-teal-50 px-2.5 py-2 text-left text-[11px] font-medium text-teal-900 transition hover:bg-teal-100"
                  >
                    帮我表个态
                    <span className="mt-0.5 block text-[10px] font-normal text-teal-700/70">立场、理由和边界一次说清</span>
                  </button>
                  <button
                    type="button"
                    data-testid="companion-quick-bundle"
                    onClick={() => runQuickHelp("bundle")}
                    className="rounded-xl bg-stone-100 px-2.5 py-2 text-left text-[11px] font-medium text-stone-800 transition hover:bg-stone-200"
                  >
                    看看方案A的漏洞
                    <span className="mt-0.5 block text-[10px] font-normal text-stone-500">预算、维保和施工影响</span>
                  </button>
                </div>
              )}
            </div>
          )}
          {voiceSupported && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="companion-voice"
                onPointerDown={(event) => {
                  event.preventDefault();
                  startVoice();
                }}
                onPointerUp={stopVoice}
                onPointerLeave={stopVoice}
                onPointerCancel={stopVoice}
                className={
                  listening
                    ? "animate-pulse rounded-full bg-rose-600 px-3 py-1.5 text-[11px] font-medium text-white"
                    : "rounded-full border border-teal-300 bg-white px-3 py-1.5 text-[11px] text-teal-800"
                }
              >
                {listening ? "正在听…松手提问" : "🎙 按住说话提问"}
              </button>
              <span className="text-[10px] leading-4 text-black/40">
                语音先转文字，再识别意图；问“维修基金还剩多少”会直接给 RAG 结果。
              </span>
            </div>
          )}
          {live && (
            <p className="mb-2 rounded-lg bg-gray-50 px-2 py-1 text-[11px] text-gray-400">
              识别中：{live}
            </p>
          )}
          {loading && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-orange-100 bg-orange-50/70 px-2.5 py-1.5">
              <XiaoyiLoadingFigure size={42} />
              <div>
                <p className="text-[11px] font-medium text-orange-900">{companionName}正在查阅卷宗……</p>
                <p className="text-[10px] text-orange-900/60">只整理表达与依据，不替你表态。</p>
              </div>
            </div>
          )}
          <div className="flex items-end gap-2">
            <CompanionTextareaGuide scene="companion_chat" ownerId={userId} placement="top" className="min-w-0 flex-1">
              <textarea
                ref={inputRef}
                data-testid="companion-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void ask();
                  }
                }}
                rows={2}
                maxLength={800}
                placeholder={
                  mode === "sandbox"
                    ? `对「${difficultyMeta.label}」说出你准备发到厅里的话，我来反驳…`
                    : "直接说事：搬离 / 查依据 / 问判例 / 调解话术…"
                }
                className="max-h-28 min-h-[44px] w-full resize-none rounded-xl border border-orange-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
              />
            </CompanionTextareaGuide>
            <button
              type="submit"
              data-testid="companion-send"
              disabled={loading || !input.trim()}
              className={
                mode === "sandbox"
                  ? "rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                  : "rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
              }
            >
              {loading ? "思考中…" : mode === "sandbox" ? "开始对练" : "让小议接住"}
            </button>
          </div>
          <p className="mt-1.5 text-[10px] leading-4 text-black/40">
            AI 不裁判、不投票。最终发到议见厅的内容，必须由你本人确认并发送。
          </p>
        </form>

        {namingOpen && (
          <div
            data-testid="companion-naming"
            className="absolute inset-0 z-30 flex items-center justify-center rounded-t-3xl bg-stone-950/25 px-5 backdrop-blur-sm"
          >
            <form
              onSubmit={submitCompanionName}
              className="yj-bubble-in w-full max-w-sm rounded-3xl border border-orange-100 bg-gradient-to-br from-white via-orange-50/70 to-teal-50/70 p-5 shadow-2xl"
            >
              <div className="flex items-center gap-3">
                <XiaoyiFace size={54} />
                <div>
                  <p className="text-[11px] font-medium tracking-wide text-orange-700">第一次见面，请多关照</p>
                  <h3 className="mt-0.5 text-lg font-semibold text-stone-900">先给我起个名字吧</h3>
                </div>
              </div>
              <p className="mt-4 text-sm leading-6 text-stone-600">
                我是你的专属社区助手，你可以给我起个名字（如：小智、管家、阿福）。以后不管聊分歧、想办法，还是事情办完后的收尾，我都会陪着你。
              </p>
              <label className="mt-4 block text-xs font-medium text-stone-700">
                我的名字
                <input
                  data-testid="companion-name-input"
                  value={nameInput}
                  onChange={(event) => {
                    setNameInput(event.target.value);
                    setError(null);
                  }}
                  maxLength={12}
                  autoFocus
                  placeholder="输入 1—12 个字符"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5" aria-label="名字示例">
                {["小智", "管家", "阿福"].map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => setNameInput(example)}
                    className="rounded-full bg-white/80 px-3 py-1 text-[11px] text-teal-800 ring-1 ring-teal-100 transition hover:bg-teal-50"
                  >
                    {example}
                  </button>
                ))}
              </div>
              {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
              <button
                type="submit"
                data-testid="companion-name-save"
                disabled={!nameInput.trim()}
                className="mt-4 min-h-11 w-full rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-orange-700 disabled:opacity-40"
              >
                就叫这个名字
              </button>
              <button
                type="button"
                data-testid="companion-name-skip"
                onClick={() => {
                  if (!companionNameStored) saveCompanionName("议小伴");
                  setNamingOpen(false);
                  setError(null);
                }}
                className="mt-2 min-h-9 w-full rounded-xl px-4 py-2 text-xs text-stone-500 transition hover:bg-white/70 hover:text-stone-800"
              >
                {companionNameStored ? "取消改名" : "先叫“议小伴”就好"}
              </button>
              <p className="mt-2 text-center text-[10px] leading-4 text-stone-400">
                这个名字只用于你的私密伙伴称呼，之后可随时修改。
              </p>
            </form>
          </div>
        )}
      </section>
    </>
  );
}
