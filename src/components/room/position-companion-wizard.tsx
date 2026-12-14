"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { useCompanionName } from "@/lib/companion-name";
import { buildPositionTemplate, buildPositionWizardSummary, cleanWizardAnswer } from "@/lib/position-wizard";

type WizardStep = "idle" | "request" | "boundary" | "ready";
interface WizardMessage {
  role: "assistant" | "user";
  text: string;
}

const REQUEST_TAGS = ["施工太吵", "担心采光", "怕费用分摊不清", "车位离家太远", "担心后期没人维保"];
const BOUNDARY_TAGS = ["限定在施工时段内", "先写清费用与补偿口径", "先明确后期维保责任"];

export function PositionCompanionWizard({
  ownerId,
  rawInput,
  busy,
  onFillRaw,
  onFocusRaw,
  onPolish,
}: {
  ownerId?: string | null;
  rawInput: string;
  busy: boolean;
  onFillRaw: (text: string) => void;
  onFocusRaw: () => void;
  onPolish: () => void;
}) {
  const { name } = useCompanionName(ownerId);
  const [step, setStep] = useState<WizardStep>("idle");
  const [messages, setMessages] = useState<WizardMessage[]>([]);
  const [answer, setAnswer] = useState("");
  const [request, setRequest] = useState("");
  const [summary, setSummary] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [filled, setFilled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, summary]);

  function startWizard() {
    setStep("request");
    setRequest("");
    setSummary("");
    setAnswer("");
    setFilled(false);
    setNotice(null);
    setMessages([
      { role: "assistant", text: "别慌，把烂摊子交给我，咱们先理清最核心的一条。" },
      { role: "assistant", text: "你最主要的诉求是什么？（比如：嫌吵、要采光、怕出钱）" },
    ]);
  }

  function submitAnswer(value?: string) {
    const clean = cleanWizardAnswer(value ?? answer);
    if (!clean || step === "idle" || step === "ready") return;
    setAnswer("");
    setFilled(false);
    if (step === "request") {
      setRequest(clean);
      setStep("boundary");
      setMessages((current) => [
        ...current,
        { role: "user", text: clean },
        { role: "assistant", text: "记住了，这是你的核心诉求。那你最多能接受什么条件？（比如：补多少钱、限制施工时段）" },
      ]);
      return;
    }
    const nextSummary = buildPositionWizardSummary(request, clean);
    setSummary(nextSummary);
    setStep("ready");
    setMessages((current) => [
      ...current,
      { role: "user", text: clean },
      { role: "assistant", text: "线索齐了。我只复述你刚才说过的内容，不替你增加立场。看看这段，确认后再填入立场卡。" },
    ]);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submitAnswer();
  }

  return (
    <aside
      data-testid="position-companion-guide"
      className="relative self-start overflow-hidden rounded-2xl border border-teal-200 bg-gradient-to-br from-[#f0f9f5] via-[#f8fcf9] to-[#fff5e8] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] lg:sticky lg:top-0"
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-orange-200/30 blur-2xl" />
      <div className="relative flex items-start gap-3">
        <div className="relative -ml-1 -mt-2 shrink-0">
          <div className="absolute inset-x-1 bottom-0 h-4 rounded-full bg-teal-900/10 blur-md" />
          <XiaoyiFace size={58} className="yj-mascot-float relative drop-shadow-[0_9px_8px_rgba(15,118,110,0.18)]" />
          <span className="absolute -right-1 top-1 rounded-full bg-orange-500 px-1.5 py-0.5 text-[9px] font-medium text-white shadow-sm">向导</span>
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-[0.18em] text-teal-700">POSITION SPELL · 立场梳理术</p>
          <h3 className="mt-1 text-sm font-semibold text-stone-900">{name}陪你商量对策</h3>
          <p className="mt-1 text-xs leading-5 text-stone-600">不是写公文，是跟你的军师把真实想法说明白。</p>
        </div>
      </div>

      {step === "idle" && (
        <div className="relative mt-4 space-y-2">
          <button
            type="button"
            data-testid="position-guide-start"
            onClick={startWizard}
            className="yj-press w-full rounded-2xl rounded-tl-md border border-teal-200 bg-white/90 px-3 py-2.5 text-left text-xs font-medium leading-5 text-teal-950 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-400"
          >
            💡 不知道写啥？点我帮你梳理思路
          </button>
          <button
            type="button"
            data-testid="position-guide-template"
            onClick={() => {
              onFillRaw(buildPositionTemplate());
              onFocusRaw();
              setFilled(true);
              setNotice("句式模板已放入左侧，横线部分由你亲自补全。");
            }}
            className="yj-press w-full rounded-2xl rounded-tl-md border border-orange-200 bg-white/90 px-3 py-2.5 text-left text-xs font-medium leading-5 text-orange-950 shadow-sm transition hover:-translate-y-0.5 hover:border-orange-400"
          >
            🎯 我帮你套个模板
          </button>
          <button
            type="button"
            data-testid="position-guide-polish"
            disabled={busy}
            onClick={() => {
              if (!rawInput.trim()) {
                setNotice("先在左侧随便写几句，不用管格式。写完点我，我再帮你润色。 ");
                onFocusRaw();
                return;
              }
              setNotice("保留你的原意，正在整理主张、理由和条件边界。 ");
              onPolish();
            }}
            className="yj-press w-full rounded-2xl rounded-tl-md border border-stone-200 bg-white/90 px-3 py-2.5 text-left text-xs font-medium leading-5 text-stone-700 shadow-sm transition hover:-translate-y-0.5 hover:border-stone-400 disabled:opacity-50"
          >
            💬 你随便说，我来帮你润色
          </button>
        </div>
      )}

      {step !== "idle" && (
        <div className="relative mt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="rounded-full bg-white/80 px-2.5 py-1 text-[10px] text-teal-800">
              {step === "request" ? "第 1 步 · 找核心诉求" : step === "boundary" ? "第 2 步 · 画条件边界" : "完成 · 由你确认"}
            </span>
            <button type="button" onClick={() => setStep("idle")} className="text-[10px] text-stone-400 hover:text-stone-700">
              收起对话
            </button>
          </div>
          <div ref={scrollRef} aria-live="polite" className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                <p
                  className={`max-w-[92%] whitespace-pre-wrap px-3 py-2 text-xs leading-5 ${
                    message.role === "user"
                      ? "rounded-2xl rounded-br-md bg-orange-100 text-orange-950"
                      : "rounded-2xl rounded-tl-md border border-white bg-white/85 text-stone-700 shadow-sm"
                  }`}
                >
                  {message.text}
                </p>
              </div>
            ))}
          </div>

          {(step === "request" || step === "boundary") && (
            <>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(step === "request" ? REQUEST_TAGS : BOUNDARY_TAGS).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    data-testid={`position-guide-tag-${tag}`}
                    onClick={() => submitAnswer(tag)}
                    className="rounded-full border border-teal-100 bg-white px-2.5 py-1 text-[10px] text-teal-800 transition hover:border-teal-300 hover:bg-teal-50"
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSubmit} className="mt-2 flex gap-2">
                <input
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  data-testid="position-guide-input"
                  autoFocus
                  placeholder={step === "request" ? "用一句大白话说你的诉求" : "写下你能接受的条件"}
                  className="min-h-10 min-w-0 flex-1 rounded-xl border border-teal-200 bg-white px-3 text-xs outline-none focus:border-teal-500"
                />
                <button
                  type="submit"
                  data-testid="position-guide-submit"
                  disabled={!answer.trim()}
                  className="min-h-10 rounded-xl bg-teal-700 px-3 text-xs font-medium text-white disabled:opacity-40"
                >
                  回答
                </button>
              </form>
            </>
          )}

          {step === "ready" && summary && (
            <div className="mt-3 rounded-2xl border border-orange-200 bg-[#fffaf1] p-3">
              <p className="text-[10px] font-medium text-orange-800">军师整理稿 · 仍可修改</p>
              <p data-testid="position-guide-summary" className="mt-1.5 whitespace-pre-line text-xs leading-5 text-stone-700">{summary}</p>
              <button
                type="button"
                data-testid="position-guide-fill"
                onClick={() => {
                  onFillRaw(summary);
                  onFocusRaw();
                  setFilled(true);
                  setNotice("已填入左侧立场卡原话。请继续核对，再由你决定何时整理和发布。 ");
                }}
                className="mt-2.5 min-h-10 w-full rounded-xl bg-orange-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-orange-700"
              >
                {filled ? "已填入 · 再点可覆盖更新" : "一键填入立场卡"}
              </button>
              <button type="button" onClick={startWizard} className="mt-1.5 w-full py-1 text-[10px] text-stone-500 hover:text-stone-800">
                重新梳理
              </button>
            </div>
          )}
        </div>
      )}

      {notice && <p className="relative mt-2 text-[11px] leading-5 text-teal-800">{notice}</p>}
      <p className="relative mt-3 border-t border-teal-900/10 pt-2 text-[10px] leading-4 text-stone-500">
        我只整理你明确表达的内容，不替你投票、不自动发布，也不编造金额和条件。
      </p>
    </aside>
  );
}
