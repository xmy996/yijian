"use client";

import { useCallback, useEffect, useState } from "react";

interface JoinRequestItem {
  id: string;
  user_id: string;
  display_name: string;
  created_at: string;
}

/** 主持人管理：设置加入方式（公开 / 需审批），并审批加入申请。 */
export function HostMenu({ issueId, canManage }: { issueId: string; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  const [policy, setPolicy] = useState<"open" | "approval" | null>(null);
  const [requests, setRequests] = useState<JoinRequestItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (!canManage) return;
    try {
      const response = await fetch(`/api/issues/${issueId}/join-requests`);
      if (!response.ok) return;
      const payload = (await response.json()) as { requests?: JoinRequestItem[] };
      setRequests(payload.requests ?? []);
    } catch {
      // 忽略网络波动
    }
  }, [canManage, issueId]);

  useEffect(() => {
    if (!canManage) return;
    void loadRequests();
    const timer = window.setInterval(() => void loadRequests(), 25000);
    return () => window.clearInterval(timer);
  }, [canManage, loadRequests]);

  async function openPanel() {
    setOpen(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/join-policy`);
      if (response.ok) {
        const payload = (await response.json()) as { policy?: "open" | "approval" };
        setPolicy(payload.policy ?? "open");
      }
    } catch {
      // 忽略
    }
    await loadRequests();
  }

  async function changePolicy(next: "open" | "approval") {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/join-policy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policy: next }),
      });
      if (!response.ok) {
        setNotice("设置失败，请稍后重试。");
        return;
      }
      setPolicy(next);
      setNotice(next === "approval" ? "已设为“需审批加入”，新成员申请后会出现在这里。" : "已设为“公开加入”，打开链接即可加入。");
    } finally {
      setBusy(false);
    }
  }

  async function decide(requestId: string, decision: "approved" | "rejected") {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/join-requests`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: requestId, decision }),
      });
      if (!response.ok) {
        setNotice("审批失败，请稍后重试。");
        return;
      }
      const payload = (await response.json()) as { requests?: JoinRequestItem[] };
      setRequests(payload.requests ?? []);
      setNotice(decision === "approved" ? "已同意该居民加入。" : "已拒绝该申请。");
    } finally {
      setBusy(false);
    }
  }

  if (!canManage) return null;

  return (
    <div className="mt-3">
      {requests.length > 0 && !open && (
        <button
          type="button"
          onClick={openPanel}
          className="mb-2 w-full rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left text-xs text-amber-900"
        >
          有 {requests.length} 条加入申请待审批，点击处理 →
        </button>
      )}
      <button
        type="button"
        onClick={openPanel}
        className="rounded-full border border-black/20 bg-white px-3 py-1.5 text-xs hover:border-black/40"
      >
        主持人管理{requests.length > 0 ? `（${requests.length}）` : ""}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[66] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-orange-100 bg-[#fffbf5] p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold">主持人管理</h2>
                <p className="mt-1 text-xs text-black/50">控制谁能加入本议题，并审批加入申请。</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-black/40 hover:text-black">
                关闭
              </button>
            </div>

            <section className="mt-4">
              <h3 className="text-xs font-medium text-black/60">加入方式</h3>
              <div className="mt-2 grid gap-2">
                <button
                  type="button"
                  onClick={() => changePolicy("open")}
                  disabled={busy}
                  className={
                    policy === "open"
                      ? "rounded-xl border border-orange-400 bg-orange-50 px-3 py-2 text-left text-xs"
                      : "rounded-xl border border-orange-100 px-3 py-2 text-left text-xs text-stone-500"
                  }
                >
                  <span className="font-medium">公开加入</span>
                  <span className="mt-0.5 block text-[11px] text-black/50">打开邀请链接即可直接加入。</span>
                </button>
                <button
                  type="button"
                  onClick={() => changePolicy("approval")}
                  disabled={busy}
                  className={
                    policy === "approval"
                      ? "rounded-xl border border-orange-400 bg-orange-50 px-3 py-2 text-left text-xs"
                      : "rounded-xl border border-orange-100 px-3 py-2 text-left text-xs text-stone-500"
                  }
                >
                  <span className="font-medium">需审批加入</span>
                  <span className="mt-0.5 block text-[11px] text-black/50">其他居民申请后，由主持人同意才能加入。</span>
                </button>
              </div>
            </section>

            <section className="mt-4">
              <h3 className="text-xs font-medium text-black/60">待审批申请（{requests.length}）</h3>
              {requests.length === 0 ? (
                <p className="mt-2 text-xs text-black/45">暂无待审批申请。</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {requests.map((request) => (
                    <li key={request.id} className="flex items-center justify-between gap-2 rounded-xl border border-black/10 bg-white p-2">
                      <span className="text-xs">{request.display_name}</span>
                      <span className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => decide(request.id, "approved")}
                          disabled={busy}
                          className="rounded-full bg-teal-700 px-3 py-1.5 text-[11px] text-white disabled:opacity-50"
                        >
                          同意
                        </button>
                        <button
                          type="button"
                          onClick={() => decide(request.id, "rejected")}
                          disabled={busy}
                          className="rounded-full border border-black/15 bg-white px-3 py-1.5 text-[11px] disabled:opacity-50"
                        >
                          拒绝
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {notice && <p className="mt-3 rounded-lg bg-teal-50 p-2 text-[11px] text-teal-800">{notice}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
