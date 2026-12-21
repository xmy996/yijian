"use client";

import { useEffect, useState } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

interface InviteItem {
  id: string;
  issue_id: string;
  issue_title: string;
  from_name: string;
  created_at: string;
}

/** 第六十九阶段：站内议题邀请，由本人确认后才加入议题群（不自动拉人）。 */
export function IncomingInvites({ onChanged }: { onChanged?: (issueId?: string) => void }) {
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch("/api/me/invites", { cache: "no-store" })
        .then(async (response) => (response.ok ? await response.json() : null))
        .then((payload) => {
          if (active && Array.isArray(payload?.invites)) setInvites(payload.invites as InviteItem[]);
        })
        .catch(() => null);
    };
    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  async function respond(invite: InviteItem, decision: "accept" | "decline") {
    if (busyId) return;
    setBusyId(invite.id);
    setNotice(null);
    try {
      const response = await fetch("/api/me/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invite_id: invite.id, decision }),
      });
      const payload = (await response.json()) as { ok?: boolean; message?: string; error?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.message ?? payload.error ?? "处理邀请失败");
      setInvites((prev) => prev.filter((item) => item.id !== invite.id));
      onChanged?.(decision === "accept" ? invite.issue_id : undefined);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "处理邀请失败，请稍后再试");
    } finally {
      setBusyId(null);
    }
  }

  if (invites.length === 0 && !notice) return null;

  return (
    <section data-testid="issue-invite-banner" className="mx-2 mt-2 rounded-2xl border border-teal-200 bg-teal-50/70 p-2">
      {notice && <p className="mb-1 text-[10px] text-amber-800">{notice}</p>}
      {invites.map((invite) => (
        <div key={invite.id} className="flex items-start gap-2">
          <XiaoyiFace size={26} state="speaking" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5 text-[11px] leading-4 text-stone-700">
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-900" data-testid="issue-invite-pending">
                待确认
              </span>
              <span>
                {invite.from_name} 邀请你加入议题
                <span className="font-medium text-teal-900">「{invite.issue_title}」</span>
              </span>
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busyId === invite.id}
                data-testid="issue-invite-accept"
                onClick={() => void respond(invite, "accept")}
                className="rounded-full bg-teal-700 px-2.5 py-1 text-[10px] font-medium text-white disabled:opacity-50"
              >
                {busyId === invite.id ? "处理中…" : "接受并加入"}
              </button>
              <button
                type="button"
                disabled={busyId === invite.id}
                data-testid="issue-invite-decline"
                onClick={() => void respond(invite, "decline")}
                className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-500 disabled:opacity-50"
              >
                暂不加入
              </button>
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
