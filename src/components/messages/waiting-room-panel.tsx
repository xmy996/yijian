"use client";

import { useCallback, useEffect, useState } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

interface WaitingCard {
  id: string;
  card_type: string;
  content: string;
  status: string;
  created_at: string;
}

interface WaitingData {
  needs_community?: boolean;
  status: "joined" | "pending" | "none";
  community_name?: string | null;
  public_announcements: Array<{ id: string; title: string; summary: string; created_at: string }>;
  public_issues: Array<{ id: string; title: string; current_stage?: string; updated_at?: string }>;
  cards: WaitingCard[];
  awaiting_confirm: WaitingCard[];
  last_reminded_at?: string | null;
}

const CARD_STATUS_LABEL: Record<string, string> = {
  pending_review: "待内容审核",
  queued: "待转交（审批通过后由你确认发送）",
  approved: "已通过",
  rejected: "未通过审核",
  posted: "已发布到大群",
};

export function WaitingRoomPanel({
  joined = false,
  onChanged,
}: {
  joined?: boolean;
  onChanged?: () => void;
}) {
  const [data, setData] = useState<WaitingData | null>(null);
  const [askInput, setAskInput] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askReply, setAskReply] = useState<string | null>(null);
  const [cardType, setCardType] = useState<"suggestion" | "demand">("suggestion");
  const [cardContent, setCardContent] = useState("");
  const [cardBusy, setCardBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/community/waiting-room", { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as WaitingData;
      setData({
        ...payload,
        public_announcements: payload.public_announcements ?? [],
        public_issues: payload.public_issues ?? [],
        cards: payload.cards ?? [],
        awaiting_confirm: payload.awaiting_confirm ?? [],
      });
    } catch {
      // 静默重试
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, joined]);

  async function post(body: Record<string, unknown>) {
    const response = await fetch("/api/community/waiting-room", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, status: response.status, payload };
  }

  async function ask(text?: string) {
    const message = (text ?? askInput).trim();
    if (!message || askBusy) return;
    setAskBusy(true);
    setNotice(null);
    try {
      const { ok, payload } = await post({ action: "ask_xiaoyi", message });
      if (!ok) throw new Error(typeof payload.message === "string" ? payload.message : "小议暂时没接住");
      const reply = payload.reply as { text?: string; source_label?: string } | undefined;
      setAskReply(`${reply?.text ?? ""}\n—— ${reply?.source_label ?? "模板 · 候客厅陪伴"}`);
      if (!text) setAskInput("");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "小议暂时没接住");
    } finally {
      setAskBusy(false);
    }
  }

  async function submitCard() {
    if (!cardContent.trim() || cardBusy) return;
    setCardBusy(true);
    setNotice(null);
    try {
      const { ok, status, payload } = await post({ action: "submit_card", card_type: cardType, content: cardContent.trim() });
      if (status === 422) throw new Error(typeof payload.message === "string" ? payload.message : "内容未通过安全预检");
      if (!ok) throw new Error(typeof payload.message === "string" ? payload.message : "提交失败");
      const mod = payload.moderation as { message?: string } | undefined;
      setNotice(mod?.message ?? "已提交");
      setCardContent("");
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "提交失败");
    } finally {
      setCardBusy(false);
    }
  }

  async function act(body: Record<string, unknown>, okText: string) {
    try {
      const { ok, payload } = await post(body);
      if (!ok) throw new Error(typeof payload.message === "string" ? payload.message : "操作失败");
      setNotice(typeof payload.message === "string" ? payload.message : okText);
      await load();
      onChanged?.();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "操作失败");
    }
  }

  if (!data) return null;

  if (joined) {
    if (data.awaiting_confirm.length === 0) return null;
    return (
      <section data-testid="waiting-room-ready-cards" className="mx-auto mb-3 max-w-2xl rounded-2xl border border-teal-200 bg-teal-50/60 p-3">
        <p className="text-xs font-semibold text-teal-900">候客厅转交卡待你确认</p>
        <p className="mt-0.5 text-[10px] text-stone-500">审批已通过；只有你点“确认发送”后才会发到大群，不会自动公屏发言。</p>
        {notice && <p className="mt-1 text-[11px] text-teal-900">{notice}</p>}
        <div className="mt-2 space-y-1.5">
          {data.awaiting_confirm.map((card) => (
            <div key={card.id} className="rounded-xl bg-white p-2.5">
              <p className="text-xs text-stone-700">{card.card_type === "demand" ? "诉求卡" : "建议卡"}：{card.content}</p>
              <button
                type="button"
                data-testid="waiting-card-confirm-publish"
                onClick={() => void act({ action: "confirm_publish_card", card_id: card.id }, "已发送到大群")}
                className="mt-1.5 rounded-full bg-teal-700 px-3 py-1 text-[11px] font-medium text-white"
              >
                确认发送到大群
              </button>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div data-testid="waiting-room" className="mx-auto max-w-md space-y-2.5">
      <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
        <div className="flex items-center gap-2">
          <XiaoyiFace size={30} state="listening" />
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900">候客厅 · 待审批</span>
        </div>
        <h3 className="mt-2 text-sm font-semibold text-stone-800">申请已提交，先在候客厅等一等</h3>
        <p className="mt-1 text-[11px] leading-5 text-stone-500">
          这里不是开放广场：你可以看公开议题和公告摘要、请小议陪你查政策/看公开案例/教第一句话；不能进大群、不能私聊成员、不能看成员隐私。
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void act({ action: "remind_admin" }, "已提醒管理员")}
            className="rounded-full border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-medium text-amber-900"
          >
            提醒管理员
          </button>
          <button
            type="button"
            onClick={() => void act({ action: "cancel_application" }, "已取消申请")}
            className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-500"
          >
            取消申请
          </button>
        </div>
        {notice && <p data-testid="waiting-room-notice" className="mt-1.5 text-[11px] text-amber-900">{notice}</p>}
      </section>

      <section className="rounded-2xl border border-teal-100 bg-white p-3">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
          <XiaoyiFace size={22} state="idle" /> 候客厅小议陪伴
        </h4>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {["查政策", "看公开案例", "教第一句话", "审批进度"].map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => void ask(item)}
              className="rounded-full border border-teal-200 bg-teal-50/50 px-2.5 py-1 text-[10px] text-teal-800"
            >
              {item}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5">
          <input
            value={askInput}
            onChange={(event) => setAskInput(event.target.value)}
            data-testid="waiting-room-ask-input"
            placeholder="直接问：有什么政策依据？/ 审批到哪了？"
            className="min-w-0 flex-1 rounded-xl border border-orange-200 px-2.5 py-1.5 text-xs outline-none focus:border-orange-400"
          />
          <button
            type="button"
            disabled={askBusy || !askInput.trim()}
            onClick={() => void ask()}
            data-testid="waiting-room-ask-send"
            className="shrink-0 rounded-xl bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
          >
            {askBusy ? "…" : "让小议接住"}
          </button>
        </div>
        {askReply && (
          <p data-testid="waiting-room-ask-reply" className="mt-2 whitespace-pre-line break-words rounded-xl bg-teal-50/60 px-2.5 py-2 text-[11px] leading-5 text-stone-700">
            {askReply}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-orange-100 bg-white p-3">
        <h4 className="text-xs font-semibold text-stone-800">建议卡 / 诉求卡</h4>
        <p className="mt-0.5 text-[10px] leading-4 text-stone-500">提交后进入待转交队列；审批通过后由你确认是否发到大群，不直接公屏发言。</p>
        <div className="mt-1.5 flex gap-1.5">
          {([["suggestion", "建议卡"], ["demand", "诉求卡"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setCardType(value)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${
                cardType === value ? "bg-orange-600 text-white" : "border border-orange-200 bg-white text-stone-500"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <textarea
          value={cardContent}
          onChange={(event) => setCardContent(event.target.value)}
          data-testid="waiting-room-card-input"
          maxLength={300}
          rows={2}
          placeholder="写一条你希望转交给大群的建议或诉求…"
          className="mt-1.5 w-full rounded-xl border border-orange-200 px-2.5 py-2 text-xs outline-none focus:border-orange-400"
        />
        <button
          type="button"
          disabled={cardBusy || !cardContent.trim()}
          onClick={() => void submitCard()}
          data-testid="waiting-room-card-submit"
          className="mt-1.5 rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
        >
          {cardBusy ? "提交中…" : "提交到待转交队列"}
        </button>
      </section>

      {data.public_issues.length > 0 && (
        <section data-testid="waiting-room-public-issues" className="rounded-2xl border border-stone-100 bg-white p-3">
          <h4 className="text-xs font-semibold text-stone-800">只读公开议题</h4>
          <ul className="mt-1.5 space-y-1">
            {data.public_issues.map((issue) => (
              <li key={issue.id} className="truncate rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px] text-stone-600">
                {issue.title}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.cards.length > 0 && (
        <section data-testid="waiting-room-my-cards" className="rounded-2xl border border-stone-100 bg-white p-3">
          <h4 className="text-xs font-semibold text-stone-800">我的卡片与审批状态</h4>
          <ul className="mt-1.5 space-y-1.5">
            {data.cards.map((card) => (
              <li key={card.id} className="rounded-xl bg-orange-50/40 px-2.5 py-2">
                <p className="text-[11px] text-stone-700">{card.card_type === "demand" ? "诉求卡" : "建议卡"}：{card.content}</p>
                <p className="mt-0.5 text-[10px] text-amber-800">{CARD_STATUS_LABEL[card.status] ?? card.status}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
