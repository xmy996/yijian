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
import { XiaoyiLoadingFigure } from "@/components/room/xiaoyi-mascot";
import type { CompanionBrief } from "@/lib/companion-advisor";

interface Turn {
  role: "user" | "assistant";
  content: string;
  critique?: string[];
  coachTip?: string;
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
  fallback_reason?: string | null;
  persona_hints?: string[];
  memory_hit?: boolean;
  citations?: Citation[];
  ai_unavailable?: boolean;
  ai_message?: string | null;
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

const QUICK_PROMPTS = [
  "去年修外墙花了多少钱？",
  "前年停车位是怎么分的？",
  "咱们小区以前有没有类似议题？",
  "这方案太扯了，但我不知道怎么反驳",
];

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
  open,
  onClose,
  onFill,
  quoted = null,
  onAskKb,
  allowSandbox = true,
  startMode = "advise",
}: {
  issueId: string;
  open: boolean;
  onClose: () => void;
  onFill: (text: string) => void;
  /** 用户双击 / 点“私聊”引用的公开发言 */
  quoted?: { author: string; body: string } | null;
  /** 让私聊里查到的依据直接打开公域“查依据”面板 */
  onAskKb?: (query: string) => void;
  allowSandbox?: boolean;
  startMode?: "advise" | "sandbox";
}) {
  const [mode, setMode] = useState<"advise" | "sandbox">("advise");
  const [difficulty, setDifficulty] = useState<SandboxDifficulty>("gentle");
  const [personaOverride, setPersonaOverride] = useState<SandboxPersona | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [subtext, setSubtext] = useState("");
  const [briefs, setBriefs] = useState<CompanionBrief[]>([]);
  const [copied, setCopied] = useState(false);
  const [counterpart, setCounterpart] = useState("");
  const [source, setSource] = useState<"llm" | "rule_fallback" | "community_memory" | null>(null);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [personaHints, setPersonaHints] = useState<string[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [strengths, setStrengths] = useState<string[]>([]);
  const [risks, setRisks] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    setMode(allowSandbox ? startMode : "advise");
    const timer = window.setTimeout(() => inputRef.current?.focus(), 260);
    return () => window.clearTimeout(timer);
  }, [open, allowSandbox, startMode]);

  useEffect(() => {
    if (!open) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [open, turns, loading, suggestion, subtext]);

  // 跨议题记忆简报：只读用户自己的画像与历史
  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/companion/brief`, { cache: "no-store" })
      .then(async (response) =>
        response.ok ? ((await response.json()) as { briefs?: CompanionBrief[] }) : null
      )
      .then((payload) => {
        if (active) setBriefs(payload?.briefs ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, issueId]);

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
    const nextTurns: Turn[] = [...turns, { role: "user", content: message }];
    setTurns(nextTurns);
    if (!override) setInput("");
    setLoading(true);
    try {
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
        setError(payload.ai_message ?? "当前社区未配置有效的 AI 模型，请主持人前往治理台配置自带的 API Key。");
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
        setFallbackReason(payload.fallback_reason ?? null);
        return;
      }
      setTurns([...nextTurns, { role: "assistant", content: payload.reply ?? "" }]);
      setSuggestion(payload.suggestion ?? "");
      setSubtext(payload.subtext ?? "");
      setCounterpart(payload.counterpart_summary ?? "");
      setSource(payload.source ?? "llm");
      setFallbackReason(payload.fallback_reason ?? null);
      setPersonaHints(payload.persona_hints ?? []);
      setCitations(payload.citations ?? []);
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
        setError(payload.ai_message ?? "当前社区未配置有效的 AI 模型，请主持人前往治理台配置自带的 API Key。");
      }
      setSuggestion(payload.suggestion ?? "");
      setStrengths(payload.strengths ?? []);
      setRisks(payload.risks ?? []);
      setSource(payload.source ?? "llm");
      setFallbackReason(payload.fallback_reason ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "议小伴暂时没有回应");
    } finally {
      setLoading(false);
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
        aria-label="我的议小伴"
        className="yj-drawer-up fixed inset-x-0 bottom-0 z-[71] flex h-[78dvh] max-h-[720px] flex-col rounded-t-3xl bg-white shadow-2xl"
        style={{
          bottom: keyboardOffset,
          height: keyboardOffset > 0 ? `calc(100dvh - ${keyboardOffset + 10}px)` : undefined,
        }}
      >
        <header className="flex items-start justify-between gap-3 border-b border-orange-100 px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-orange-200 to-teal-100 text-xs font-semibold text-orange-900">
                伴
              </span>
              <h2 className="text-sm font-semibold">我的议小伴</h2>
              <span className="rounded-full bg-gray-50 px-2 py-0.5 text-[10px] text-gray-400">私密</span>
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

          {turns.length === 0 && mode === "advise" && briefs.length > 0 && (
            <div data-testid="companion-briefs" className="space-y-2">
              <p className="text-[10px] text-stone-400">小议翻了你自己的记录（只有你看得到）</p>
              {briefs.map((brief) => (
                <div
                  key={brief.id}
                  className={
                    brief.kind === "concession"
                      ? "rounded-2xl bg-gray-50 p-3"
                      : "rounded-2xl bg-white p-3 shadow-sm"
                  }
                >
                  <p className="text-xs font-medium leading-5 text-stone-800">{brief.title}</p>
                  <p className="mt-1 text-[11px] leading-5 text-stone-600">{brief.detail}</p>
                  {brief.query && onAskKb && (
                    <button
                      type="button"
                      onClick={() => {
                        onAskKb(brief.query as string);
                        onClose();
                      }}
                      className="mt-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-[11px] text-gray-600"
                    >
                      帮我查相关规定
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {turns.length === 0 && mode === "advise" && (
            <div className="rounded-2xl bg-gray-50 p-3 text-[13px] leading-5 text-gray-500">
              <p className="font-semibold text-gray-700">先吐槽也没关系</p>
              <p className="mt-1">说气话也行，我帮你把它翻译成能落地的话。</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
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
                    {mode === "sandbox" ? `影子对手 · ${personaMeta.label} · ${difficultyMeta.label}（模拟）` : "议小伴（只对你可见）"}
                  </p>
                )}
                <p className="whitespace-pre-wrap">{turn.content}</p>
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
                {mode === "sandbox" ? "影子对手正在组织反驳…" : "议小伴正在琢磨怎么帮你把话说清楚…"}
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
                  {mode === "sandbox" ? "沙盘演练总结话术" : "议小伴拟的话术草稿"}
                </h3>
                <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] text-stone-500">
                  {source === "rule_fallback" ? "规则版草稿" : "AI 结合你的偏好生成"}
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
                <p className="text-[11px] font-medium text-orange-900">小议正在查阅卷宗……</p>
                <p className="text-[10px] text-orange-900/60">只整理表达与依据，不替你表态。</p>
              </div>
            </div>
          )}
          <div className="flex items-end gap-2">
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
                  : "在这儿吐槽、说气话都行，说完我帮你整理…"
              }
              className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border border-orange-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
            />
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
              {loading ? "思考中…" : mode === "sandbox" ? "开始对练" : "问议小伴"}
            </button>
          </div>
          <p className="mt-1.5 text-[10px] leading-4 text-black/40">
            AI 不裁判、不投票。最终发到议见厅的内容，必须由你本人确认并发送。
          </p>
        </form>
      </section>
    </>
  );
}
