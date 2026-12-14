"use client";

import { useCallback, useEffect, useState } from "react";
import type { ConsensusCardContent, ConsensusConfirmationItem } from "@/lib/consensus-card";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";

interface ConsensusState {
  stage: string;
  can_manage: boolean;
  source_bundle_id: string | null;
  card: {
    id: string;
    content: ConsensusCardContent;
    status: "draft" | "confirmed";
    confirmed_at: string | null;
    created_at: string;
  } | null;
  items: ConsensusConfirmationItem[];
  members: Array<{
    user_id: string;
    display_name: string;
    confirmed_count: number;
    complete: boolean;
    can_confirm?: boolean;
    ownership?: string;
  }>;
  my_confirmed_keys: string[];
  fully_confirmed: boolean;
  my_voting_right?: "full" | "voice_only";
  tenant_member_count?: number;
}

export function ConsensusCardPanel({ issueId }: { issueId: string }) {
  const [data, setData] = useState<ConsensusState | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editor, setEditor] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/issues/${issueId}/consensus`, { cache: "no-store" });
      if (!response.ok) return;
      setData((await response.json()) as ConsensusState);
    } catch {
      // 面板加载失败不影响工作台其他真实数据
    }
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(body: Record<string, unknown>, success: string) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/consensus`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as ConsensusState & {
        message?: string;
        error?: string;
        tenant_demand_recorded?: boolean;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "操作失败");
      setData(payload);
      setNotice(payload.tenant_demand_recorded ? payload.message ?? "诉求已记录。" : success);
      if (body.action === "update") setEditorOpen(false);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function openEditor() {
    if (!data?.card) return;
    setEditor(JSON.stringify(data.card.content, null, 2));
    setEditorOpen(true);
  }

  async function save() {
    if (!data?.card) return;
    try {
      const content = JSON.parse(editor) as unknown;
      await send({ action: "update", card_id: data.card.id, content }, "草稿已保存；如内容有变化，旧版本确认已自动失效。");
    } catch (reason) {
      if (reason instanceof SyntaxError) setNotice("JSON 格式不正确，请检查引号、逗号和括号。");
    }
  }

  if (!data) return null;

  return (
    <section data-testid="consensus-card-panel" className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-emerald-950">谈拢卡 · 逐项确认</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-emerald-950/60">
            AI 只整理草稿，不替任何人同意。每位当前成员都必须亲自确认每一项；内容修改后须重新确认。
          </p>
          {data.my_voting_right === "voice_only" && (
            <p className="mt-2 max-w-2xl rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
              你是<b>租户</b>：在这里点“表达诉求”会把你的意见记为“租户心声”并附在纪要后，但不会计入业主确认完成度。
            </p>
          )}
        </div>
        {data.card?.status === "confirmed" && (
          <a href={`/issue/${issueId}/minutes`} className="rounded-full bg-emerald-700 px-3 py-1.5 text-xs text-white">
            查看红头纪要
          </a>
        )}
      </div>

      {!data.card ? (
        <div className="mt-4 rounded-xl border border-dashed border-emerald-300 bg-white/70 p-4 text-sm">
          <p className="text-black/55">尚未生成谈拢卡草稿。</p>
          {data.can_manage && data.stage === "CONSOLIDATING" && (
            <button
              type="button"
              disabled={busy || !data.source_bundle_id}
              onClick={() => void send({ action: "create" }, "已依据达阈值方案包生成草稿，请主持人核对后再请大家确认。")}
              className="mt-3 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              从达阈值方案生成草稿
            </button>
          )}
          {!data.source_bundle_id && <p className="mt-2 text-xs text-rose-700">未找到已应用阈值判定的方案包。</p>}
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
            <span className={`rounded-full px-2.5 py-1 ${data.card.status === "confirmed" ? "bg-emerald-700 text-white" : "bg-amber-100 text-amber-900"}`}>
              {data.card.status === "confirmed" ? "全员确认，已生效" : "草稿，尚未生效"}
            </span>
            {data.members.map((member) => (
              <span key={member.user_id} className="rounded-full bg-white px-2.5 py-1 text-black/60">
                {member.display_name}
                {member.can_confirm === false ? "（租户·仅诉求）" : ""}：
                {member.can_confirm === false
                  ? "不计入确认"
                  : member.complete
                    ? "已逐项确认"
                    : `${member.confirmed_count}/${data.items.length}`}
              </span>
            ))}
          </div>

          <ul className="mt-4 space-y-2">
            {data.items.map((item) => {
              const confirmed = data.my_confirmed_keys.includes(item.key) || data.card?.status === "confirmed";
              return (
                <li key={item.key} className="flex items-start gap-3 rounded-xl border border-emerald-100 bg-white p-3">
                  <span className="mt-0.5 shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">{item.group}</span>
                  <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm leading-6 text-black/75">{item.text}</p>
                  {data.card?.status === "draft" && data.stage === "CONSOLIDATING" && (
                    <button
                      type="button"
                      disabled={busy || (confirmed && data.my_voting_right !== "voice_only")}
                      onClick={() =>
                        void send(
                          { action: "confirm", card_id: data.card?.id, item_key: item.key },
                          data.my_voting_right === "voice_only"
                            ? "你的诉求已记录为“租户心声”，不计入业主确认。"
                            : "已记录你对此项的亲自确认。"
                        )
                      }
                      className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] ${
                        data.my_voting_right === "voice_only"
                          ? "bg-amber-600 text-white"
                          : confirmed
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-emerald-700 text-white"
                      } disabled:opacity-60`}
                    >
                      {data.my_voting_right === "voice_only"
                        ? "表达诉求（无表决权）"
                        : confirmed
                          ? "本人已确认"
                          : "我确认此项"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {data.can_manage && data.card.status === "draft" && data.stage === "CONSOLIDATING" && (
            <div className="mt-4">
              <button type="button" onClick={editorOpen ? () => setEditorOpen(false) : openEditor} className="text-xs text-emerald-800 underline underline-offset-4">
                {editorOpen ? "收起编辑器" : "主持人核对 / 编辑草稿"}
              </button>
              {editorOpen && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-white p-3">
                  <p className="text-[11px] leading-5 text-black/45">
                    可编辑共识、条件、少数意见、任务和复盘安排。来源方案及同意方由系统锁定，不能在 JSON 中伪造。
                  </p>
                  <CompanionTextareaGuide scene="consensus_json" className="mt-2">
                    <textarea
                      value={editor}
                      onChange={(event) => setEditor(event.target.value)}
                      spellCheck={false}
                      className="h-80 w-full rounded-lg border border-black/10 bg-stone-50 p-3 font-mono text-xs leading-5 outline-none focus:border-emerald-500"
                    />
                  </CompanionTextareaGuide>
                  <button type="button" disabled={busy} onClick={() => void save()} className="mt-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs text-white disabled:opacity-50">
                    保存为新版本
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {notice && <p role="status" className="mt-3 rounded-lg bg-white p-2.5 text-xs text-emerald-900">{notice}</p>}
    </section>
  );
}
