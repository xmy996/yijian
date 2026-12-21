"use client";

import { useState } from "react";

export function WhitelistQuickJoinForm({
  communityId,
  onChanged,
  fallbackApply,
}: {
  communityId: string | null;
  onChanged: () => void;
  fallbackApply?: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [building, setBuilding] = useState("");
  const [room, setRoom] = useState("");
  const [phoneTail, setPhoneTail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [confirmBind, setConfirmBind] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [canFallbackApply, setCanFallbackApply] = useState(false);

  async function submit() {
    if (busy) return;
    if (!name.trim() || !confirmBind) {
      setNotice("请填写姓名并勾选“我确认绑定以上信息”。");
      return;
    }
    setBusy(true);
    setNotice(null);
    setCanFallbackApply(false);
    try {
      const response = await fetch("/api/community/whitelist/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          community_id: communityId || undefined,
          name: name.trim(),
          building: building.trim(),
          room: room.trim(),
          phone_tail: phoneTail.trim(),
          invite_code: inviteCode.trim(),
          confirm: confirmBind,
        }),
      });
      const payload = (await response.json()) as {
        matched?: boolean;
        needs_confirmation?: boolean;
        joined?: boolean;
        status?: string;
        message?: string;
        error?: string;
        needs_application?: boolean;
      };
      if (!response.ok) {
        setNotice(payload.message ?? "暂时无法校验，请稍后再试或提交加入申请。");
        setCanFallbackApply(Boolean(communityId));
        return;
      }
      if (payload.matched && payload.needs_confirmation) {
        setNotice(payload.message ?? "信息匹配成功，请确认绑定。");
        return;
      }
      if (payload.matched) {
        setNotice(payload.message ?? (payload.joined ? "已自动通过，欢迎进入社区大群。" : "已转入加入申请，等待管理员审批。"));
        onChanged();
        return;
      }
      setNotice(payload.message ?? "未匹配到预登记信息，可提交加入申请等待审批。");
      setCanFallbackApply(payload.needs_application === true && Boolean(communityId || fallbackApply));
    } catch {
      setNotice("网络异常，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="community-whitelist-form" className="mt-2 rounded-2xl border border-teal-200 bg-teal-50/40 p-3">
      <h4 className="text-xs font-semibold text-stone-800">已登记白名单？快速加入</h4>
      <p className="mt-0.5 text-[10px] leading-4 text-stone-500">
        姓名 +（手机尾号4位或邀请码），并可选填楼栋/房号；名单只在服务端校验，不会公开展示。
      </p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          data-testid="whitelist-name"
          placeholder="姓名"
          className="rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-500"
        />
        <input
          value={phoneTail}
          onChange={(event) => setPhoneTail(event.target.value.replace(/\D/g, "").slice(0, 4))}
          data-testid="whitelist-phone-tail"
          inputMode="numeric"
          placeholder="手机尾号4位"
          className="rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-500"
        />
        <input
          value={building}
          onChange={(event) => setBuilding(event.target.value)}
          data-testid="whitelist-building"
          placeholder="楼栋，如 3号楼"
          className="rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-500"
        />
        <input
          value={room}
          onChange={(event) => setRoom(event.target.value)}
          data-testid="whitelist-room"
          placeholder="房号，如 302"
          className="rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-500"
        />
        <input
          value={inviteCode}
          onChange={(event) => setInviteCode(event.target.value)}
          data-testid="whitelist-invite-code"
          placeholder="邀请码（可选）"
          className="col-span-2 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-teal-500"
        />
      </div>
      <label className="mt-2 flex items-start gap-1.5 text-[11px] leading-4 text-stone-600">
        <input
          type="checkbox"
          checked={confirmBind}
          onChange={(event) => setConfirmBind(event.target.checked)}
          data-testid="whitelist-confirm"
          className="mt-0.5 h-3.5 w-3.5 accent-teal-700"
        />
        我确认绑定以上姓名与楼栋/房号信息，仅用于本小区加入校验
      </label>
      {notice && (
        <p data-testid="whitelist-notice" className="mt-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] leading-5 text-stone-700">
          {notice}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy || !confirmBind || !name.trim()}
          onClick={() => void submit()}
          data-testid="whitelist-submit"
          className="rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
        >
          {busy ? "校验中…" : "确认绑定并校验快速加入"}
        </button>
        {canFallbackApply && fallbackApply && (
          <button
            type="button"
            data-testid="whitelist-fallback-apply"
            onClick={() => void fallbackApply()}
            className="rounded-full border border-orange-300 bg-white px-3 py-1.5 text-[11px] font-medium text-orange-800"
          >
            未命中，转提交加入申请
          </button>
        )}
      </div>
    </section>
  );
}
