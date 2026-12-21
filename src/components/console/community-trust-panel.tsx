"use client";

import { useCallback, useEffect, useState } from "react";

interface PendingJoin {
  user_id: string;
  display_name: string;
  building: string;
  created_at: string;
}

interface ModerationItem {
  id: string;
  user_id: string;
  author_name: string;
  body: string;
  kind: string;
  surface: string;
  category_label: string;
  reason: string;
}

interface ReportItem {
  id: string;
  content: string;
  reason: string;
  ai_level: string;
  ai_category_label?: string;
  ai_category?: string;
}

interface AppealItem {
  id: string;
  user_id: string;
  reason: string;
  message: string;
  status: string;
}

export function CommunityTrustPanel() {
  const [autoApprove, setAutoApprove] = useState(true);
  const [whitelistCount, setWhitelistCount] = useState(0);
  const [pending, setPending] = useState<PendingJoin[]>([]);
  const [queue, setQueue] = useState<ModerationItem[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [appeals, setAppeals] = useState<AppealItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [manualReview, setManualReview] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [joinRes, modRes] = await Promise.all([
      fetch("/api/console/community-join", { cache: "no-store" }),
      fetch("/api/console/moderation", { cache: "no-store" }),
    ]);
    if (joinRes.ok) {
      const data = (await joinRes.json()) as {
        auto_approve_whitelist?: boolean;
        whitelist_count?: number;
        pending?: PendingJoin[];
      };
      setAutoApprove(data.auto_approve_whitelist !== false);
      setWhitelistCount(Number(data.whitelist_count) || 0);
      setPending(data.pending ?? []);
    }
    if (modRes.ok) {
      const data = (await modRes.json()) as {
        pending_queue?: ModerationItem[];
        reports?: ReportItem[];
        appeals?: AppealItem[];
      };
      setQueue(data.pending_queue ?? []);
      setReports(data.reports ?? []);
      setAppeals(data.appeals ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(url: string, body: Record<string, unknown>, okText: string) {
    setBusyId(String(body.user_id ?? body.queue_id ?? body.appeal_id ?? "action"));
    setNotice(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? "操作失败");
      setNotice(okText);
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section data-testid="admin-trust-panel" className="mt-5 rounded-2xl border border-teal-100 bg-white/95 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-stone-900">白名单快速加入 · 候客厅审批 · 内容安全监管</h2>
          <p className="mt-0.5 text-[11px] text-stone-400">
            名单仅服务端校验、不公开；永久处罚必须人工复核；全部动作写入审计日志。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="whitelist-count" className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] text-teal-800">
            已导入白名单 {whitelistCount} 条
          </span>
          <button
            type="button"
            disabled={busyId !== null}
            data-testid="whitelist-auto-toggle"
            onClick={() =>
              void post(
                "/api/console/community-join",
                { action: "set_auto", auto_approve: !autoApprove },
                !autoApprove ? "已开启白名单自动通过" : "已关闭白名单自动通过，命中后转加入申请"
              )
            }
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
              autoApprove ? "bg-teal-700 text-white" : "border border-stone-300 bg-white text-stone-600"
            }`}
          >
            白名单自动通过：{autoApprove ? "已开启" : "已关闭"}
          </button>
          <label className="flex items-center gap-1 text-[11px] text-stone-500">
            <input
              type="checkbox"
              checked={manualReview}
              onChange={(event) => setManualReview(event.target.checked)}
              data-testid="manual-review-check"
              className="h-3.5 w-3.5 accent-teal-700"
            />
            永久封禁人工复核确认
          </label>
        </div>
      </div>
      {notice && (
        <p data-testid="admin-trust-notice" className="mt-2 rounded-lg bg-teal-50 px-3 py-1.5 text-[11px] text-teal-900">
          {notice}
        </p>
      )}

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-orange-100 bg-orange-50/30 p-3" data-testid="admin-join-requests">
          <h3 className="text-xs font-semibold text-stone-800">待审批加入申请（{pending.length}）</h3>
          {pending.length === 0 ? (
            <p className="mt-1.5 text-[11px] text-stone-400">暂无待审批申请。</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {pending.map((item) => (
                <li key={item.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2">
                  <span className="min-w-0 flex-1 truncate text-[11px] text-stone-700">
                    {item.display_name || "邻居"} · {item.building || "楼栋未绑定"}
                  </span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      disabled={busyId !== null}
                      data-testid="join-approve"
                      onClick={() =>
                        void post("/api/console/community-join", { action: "review", user_id: item.user_id, decision: "approve" }, "已通过加入申请")
                      }
                      className="rounded-full bg-teal-700 px-2.5 py-1 text-[10px] text-white disabled:opacity-50"
                    >
                      通过
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      data-testid="join-reject"
                      onClick={() =>
                        void post("/api/console/community-join", { action: "review", user_id: item.user_id, decision: "reject" }, "已拒绝加入申请")
                      }
                      className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-500 disabled:opacity-50"
                    >
                      拒绝
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-orange-100 bg-orange-50/30 p-3" data-testid="admin-moderation-queue">
          <h3 className="text-xs font-semibold text-stone-800">内容安全待审队列（{queue.length}）</h3>
          {queue.length === 0 ? (
            <p className="mt-1.5 text-[11px] text-stone-400">暂无需人工审核的内容。</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {queue.map((item) => (
                <li key={item.id} className="rounded-lg bg-white px-2.5 py-2">
                  <p className="break-words text-[11px] text-stone-700">
                    {item.author_name}：{item.body}
                  </p>
                  <p className="mt-0.5 text-[10px] text-amber-800">
                    AI 分级：中危 · {item.category_label}（{item.reason}）
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <button
                      type="button"
                      disabled={busyId !== null}
                      data-testid="moderation-approve"
                      onClick={() =>
                        void post("/api/console/moderation", { action: "review_queue", queue_id: item.id, decision: "approve" }, "已放行并记录")
                      }
                      className="rounded-full bg-teal-700 px-2.5 py-1 text-[10px] text-white disabled:opacity-50"
                    >
                      放行
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      data-testid="moderation-reject"
                      onClick={() =>
                        void post("/api/console/moderation", { action: "review_queue", queue_id: item.id, decision: "reject" }, "已拒绝并记录")
                      }
                      className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-500 disabled:opacity-50"
                    >
                      拒绝
                    </button>
                    {(["warning", "mute", "remove_waiting", "ban"] as const).map((type) => (
                      <button
                        key={type}
                        type="button"
                        disabled={busyId !== null}
                        data-testid={`punish-${type}`}
                        onClick={() =>
                          void post(
                            "/api/console/moderation",
                            {
                              action: "punish",
                              user_id: item.user_id,
                              type,
                              reason: `处理待审内容：${item.body}`,
                              manual_review: type === "ban" ? manualReview : false,
                            },
                            type === "ban" ? "已人工复核并封禁" : "已记录处罚"
                          )
                        }
                        className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[10px] text-orange-800 disabled:opacity-50"
                      >
                        {type === "warning" ? "警告" : type === "mute" ? "禁言" : type === "remove_waiting" ? "移出候客厅" : "封禁"}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-orange-100 bg-white p-3" data-testid="admin-reports">
          <h3 className="text-xs font-semibold text-stone-800">用户举报（{reports.length}）</h3>
          {reports.length === 0 ? (
            <p className="mt-1.5 text-[11px] text-stone-400">暂无举报。</p>
          ) : (
            <ul className="mt-1.5 space-y-1">
              {reports.slice(0, 5).map((item) => (
                <li key={item.id} className="rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px] text-stone-600">
                  <span className="break-words">{item.reason || item.content}</span>
                  <span className="ml-1 text-[10px] text-amber-800">
                    AI：{item.ai_level === "high" ? "高危" : item.ai_level === "medium" ? "中危" : "低危"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-orange-100 bg-white p-3" data-testid="admin-appeals">
          <h3 className="text-xs font-semibold text-stone-800">申诉复核（{appeals.filter((item) => item.status === "pending").length}）</h3>
          {appeals.length === 0 ? (
            <p className="mt-1.5 text-[11px] text-stone-400">暂无申诉。</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {appeals.slice(0, 5).map((item) => (
                <li key={item.id} className="rounded-lg bg-stone-50 px-2.5 py-2 text-[11px] text-stone-600">
                  <p className="break-words">{item.reason || item.message || "申诉"}</p>
                  {item.status === "pending" ? (
                    <div className="mt-1 flex gap-1">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          void post("/api/console/moderation", { action: "resolve_appeal", appeal_id: item.id, decision: "approve" }, "申诉通过，已撤销处罚")
                        }
                        className="rounded-full bg-teal-700 px-2.5 py-1 text-[10px] text-white disabled:opacity-50"
                      >
                        通过并撤销
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          void post("/api/console/moderation", { action: "resolve_appeal", appeal_id: item.id, decision: "reject" }, "申诉已驳回")
                        }
                        className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-500 disabled:opacity-50"
                      >
                        驳回
                      </button>
                    </div>
                  ) : (
                    <p className="mt-0.5 text-[10px] text-stone-400">已处理：{item.status === "approved" ? "通过" : "驳回"}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
