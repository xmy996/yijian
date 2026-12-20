"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface Candidate {
  id: string;
  display_name: string;
  building: string;
  role: string;
  role_label: string;
}

interface SentInvite {
  id: string;
  to_id: string;
  to_name: string;
  created_at: string;
}

interface Overview {
  can_invite: boolean;
  issue: { id: string; title: string };
  candidates: Candidate[];
  sent: SentInvite[];
}

/**
 * 第六十九阶段：议题群顶部「邀请邻居」。
 * 发起人/主持人按楼栋与角色选人发出站内邀请；对方确认后才加入，绝不自动拉全小区。
 */
export function IssueInviteButton({ issueId }: { issueId: string }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [open, setOpen] = useState(false);
  const [building, setBuilding] = useState("");
  const [roleLabel, setRoleLabel] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/issues/${issueId}/invite`, { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as Overview;
      setOverview(payload);
    } catch {
      // 忽略网络波动
    }
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => window.clearInterval(timer);
  }, [open, load]);

  const buildings = useMemo(() => {
    const set = new Set<string>();
    for (const item of overview?.candidates ?? []) {
      if (item.building) set.add(item.building);
    }
    return Array.from(set);
  }, [overview]);
  const roles = useMemo(() => {
    const set = new Set<string>();
    for (const item of overview?.candidates ?? []) set.add(item.role_label || "普通居民");
    return Array.from(set);
  }, [overview]);
  const filtered = useMemo(
    () =>
      (overview?.candidates ?? []).filter((item) => {
        if (building && item.building !== building) return false;
        if (roleLabel && (item.role_label || "普通居民") !== roleLabel) return false;
        return true;
      }),
    [overview, building, roleLabel]
  );

  if (!overview?.can_invite) return null;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function sendInvites() {
    if (selected.size === 0 || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_ids: Array.from(selected) }),
      });
      const payload = (await response.json()) as { ok?: boolean; created?: number; skipped?: number; message?: string; error?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.message ?? payload.error ?? "发送邀请失败");
      setNotice(`已发出 ${payload.created ?? 0} 份站内邀请${payload.skipped ? `，${payload.skipped} 位已忽略` : ""}；对方确认后才加入。`);
      setSelected(new Set());
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "发送邀请失败，请稍后再试");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const url = `${window.location.origin}/issue/${issueId}/room`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement("input");
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      document.body.removeChild(input);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <button
        type="button"
        data-testid="issue-invite-open"
        onClick={() => {
          setOpen(true);
          setNotice(null);
        }}
        className="shrink-0 rounded-full border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
      >
        邀请邻居
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-3"
          data-testid="issue-invite-modal"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-orange-100 px-4 py-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-stone-900">邀请邻居加入「{overview.issue.title}」</h3>
                <p className="mt-0.5 text-[10px] leading-4 text-stone-400">
                  只邀请本小区已通过审批的成员；对方在消息页确认后才加入，不会自动拉全小区。
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} data-testid="issue-invite-close" className="shrink-0 text-xs text-stone-400">
                关闭
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={building}
                  onChange={(event) => setBuilding(event.target.value)}
                  data-testid="issue-invite-building"
                  className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-stone-600 outline-none"
                >
                  <option value="">全部楼栋</option>
                  {buildings.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
                <select
                  value={roleLabel}
                  onChange={(event) => setRoleLabel(event.target.value)}
                  data-testid="issue-invite-role"
                  className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-stone-600 outline-none"
                >
                  <option value="">全部角色</option>
                  {roles.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  data-testid="issue-invite-copy-link"
                  className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] text-stone-600 hover:bg-stone-100"
                >
                  {copied ? "链接已复制" : "复制议题邀请链接"}
                </button>
              </div>

              {notice && (
                <p data-testid="issue-invite-notice" className="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900">
                  {notice}
                </p>
              )}

              <div className="mt-3 space-y-1.5" data-testid="issue-invite-candidates">
                {filtered.length === 0 && (
                  <p className="rounded-xl border border-dashed border-stone-200 px-3 py-2.5 text-xs text-stone-400">
                    这个筛选条件下没有可邀请的邻居（已在议题群里的不再重复列出）。
                  </p>
                )}
                {filtered.map((candidate) => {
                  const checked = selected.has(candidate.id);
                  return (
                    <label
                      key={candidate.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 ${
                        checked ? "border-teal-300 bg-teal-50/60" : "border-stone-100 bg-white"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(candidate.id)}
                        data-testid="issue-invite-candidate"
                        className="h-4 w-4 shrink-0 accent-teal-700"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-stone-800">{candidate.display_name}</span>
                        <span className="block truncate text-[10px] text-stone-400">
                          {candidate.role_label} · {candidate.building || "楼栋未绑定"}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {overview.sent.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-medium text-stone-500">已发出、等对方确认（{overview.sent.length}）</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {overview.sent.map((item) => (
                      <span key={item.id} className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-900">
                        {item.to_name} · 待确认
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-orange-100 px-4 py-3">
              <span className="text-[10px] text-stone-400">邀请只走站内，不公开居民手机号</span>
              <button
                type="button"
                disabled={busy || selected.size === 0}
                onClick={() => void sendInvites()}
                data-testid="issue-invite-send"
                className="rounded-full bg-teal-700 px-4 py-1.5 text-xs font-medium text-white disabled:bg-stone-300"
              >
                {busy ? "发送中…" : `发送邀请（${selected.size}）`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
