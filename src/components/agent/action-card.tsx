"use client";

import Link from "next/link";
import {
  ACTION_CARD_TONE_STYLE,
  type ActionCard,
} from "@/lib/agent-router";
import { getWaiterProfile } from "@/lib/agent-persona";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

const KIND_LABEL: Record<ActionCard["kind"], string> = {
  nudge: "催办/提醒",
  confirm: "待确认",
  review: "待核实",
  kb_answer: "参考依据",
  precedent: "判例",
  compliance: "合规证据",
  fidelity: "履约",
  whisper: "私下递话",
  template: "话术模板",
  stepdown: "台阶话术",
  restart: "重启议题",
  export: "导出",
  wechat_handoff: "群聊唤起",
  status: "动态",
};

const LAYER_LABEL: Record<string, string> = {
  normative: "规范层",
  case: "案例层",
  procedural: "程序层",
};

export interface AgentActionCardProps {
  card: ActionCard;
  /** 需要人类确认的动作：确认后才由页面调用 /api/agent/action 执行 */
  onConfirm?: (card: ActionCard) => void | Promise<void>;
  onAcknowledge?: (card: ActionCard) => void | Promise<void>;
  busy?: boolean;
  compact?: boolean;
}

/**
 * 统一行动卡片：六个智能体共用同一套卡片语言。
 * 需要人类确认的动作会停在确认卡——按钮文案明确写“确认…”，智能体不会自己执行。
 */
export function AgentActionCard({ card, onConfirm, onAcknowledge, busy = false, compact = false }: AgentActionCardProps) {
  const style = ACTION_CARD_TONE_STYLE[card.tone];
  const primary = card.primary;
  const secondary = card.secondary;
  const confirmMode = card.requires_confirmation && Boolean(onConfirm);
  // 卡片归属人：知识判例的卡就写“知识判例”，不一律挂小议的名字
  const speaker = getWaiterProfile(card.agent);

  return (
    <article
      data-testid={`agent-card-${card.kind}`}
      data-requires-confirmation={card.requires_confirmation ? "true" : "false"}
      className={`rounded-2xl border p-3 shadow-sm ${style.box} ${compact ? "" : "md:p-4"}`}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${style.chip}`}>
          {speaker.id === "xiaoyi" ? (
            <XiaoyiFace size={16} state="idle" />
          ) : (
            <span aria-hidden>{speaker.emoji}</span>
          )}
          {speaker.name}
        </span>
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-stone-600 ring-1 ring-stone-200/70">
          {KIND_LABEL[card.kind] ?? card.kind}
        </span>
        {card.requires_confirmation && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200">
            需要你确认
          </span>
        )}
      </div>

      <h3 className="mt-2 text-sm font-semibold leading-5 text-stone-900">{card.title}</h3>
      <p className="mt-1 whitespace-pre-line text-xs leading-5 text-stone-600">{card.detail}</p>

      {card.basis && (
        <p
          data-testid="agent-card-basis"
          className="mt-1.5 rounded-lg bg-white/70 px-2 py-1 text-[11px] leading-4 text-stone-500 ring-1 ring-stone-200/50"
        >
          <span className="font-medium text-stone-700">触发依据：</span>
          {card.basis}
        </p>
      )}

      {card.evidence && card.evidence.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-xl bg-white/80 p-2 ring-1 ring-stone-200/60">
          {card.evidence.map((item, index) => (
            <li key={`${item.source_ref ?? item.label}-${index}`} className="text-[11px] leading-4 text-stone-600">
              <span className="font-medium text-stone-800">· {item.label}</span>
              {(item.source_ref || item.layer) && (
                <span className="mt-0.5 block text-[10px] text-stone-400">
                  {item.layer ? `[${LAYER_LABEL[item.layer] ?? item.layer}] ` : ""}
                  {item.source_ref ? `来源：${item.source_ref}` : ""}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {(primary || secondary) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {primary && (
            <>
              {confirmMode ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onConfirm?.(card)}
                  className="rounded-full bg-amber-600 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-amber-700 disabled:bg-stone-300"
                >
                  {busy ? "处理中…" : card.confirm_label ?? primary.label}
                </button>
              ) : primary.href ? (
                <Link
                  href={primary.href}
                  className="rounded-full bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-stone-700"
                >
                  {primary.label}
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onAcknowledge?.(card)}
                  className="rounded-full bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-stone-700 disabled:bg-stone-300"
                >
                  {busy ? "处理中…" : primary.label}
                </button>
              )}
            </>
          )}
          {secondary &&
            (secondary.href ? (
              <Link
                href={secondary.href}
                className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-600 transition hover:bg-stone-50"
              >
                {secondary.label}
              </Link>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onAcknowledge?.(card)}
                className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-600 transition hover:bg-stone-50"
              >
                {secondary.label}
              </button>
            ))}
        </div>
      )}

      {card.requires_confirmation && (
        <p className="mt-2 text-[10px] leading-4 text-amber-800/80">
          需要确认的动作：{card.confirm_label ?? primary?.label ?? "确认发送"}（智能体不会自动执行）
        </p>
      )}
    </article>
  );
}
