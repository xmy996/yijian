"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { stageGuide } from "@/lib/stage-guide";
import type { IssueStage } from "@/lib/stage-machine";

function qrSrc(url: string) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(url)}`;
}

/** 邀请：带二维码的分享海报弹窗，方便居委会转发到业主群或打印张贴。 */
export function SharePosterButton({
  issueId,
  title,
  stage,
}: {
  issueId: string;
  title: string;
  stage: IssueStage | null;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [groupCopied, setGroupCopied] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== "undefined") setInviteUrl(`${window.location.origin}/issue/${issueId}/room`);
  }, [issueId]);

  // 打开时锁滚动、监听 Esc 关闭
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const guide = stageGuide(stage);

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 忽略
    }
  }

  const groupText = `【议见】邀请你参与「${title}」的议事。\n当前阶段：${
    guide?.label ?? stage ?? "进行中"
  }\n用手机点开就能发言、看记录：${inviteUrl}`;

  async function copyGroup() {
    try {
      await navigator.clipboard.writeText(groupText);
      setGroupCopied(true);
      window.setTimeout(() => setGroupCopied(false), 2000);
    } catch {
      // 忽略
    }
  }

  // 弹窗必须挂到 body：议见厅顶栏带 backdrop-blur，会成为 fixed 的包含块，
  // 直接渲染会把遮罩限制在顶栏范围内（看起来像“没有遮罩”）。
  const modal = (
    <div
      data-testid="share-modal"
      role="presentation"
      onClick={() => setOpen(false)}
      className="yj-modal-backdrop fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="yj-modal-card max-h-[88dvh] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-base font-semibold text-stone-900">
              邀请居民参与
            </h2>
            <p className="mt-1 text-xs leading-5 text-stone-500">扫码或转发链接，方便发到业主微信群。</p>
          </div>
          <button
            type="button"
            data-testid="share-modal-close"
            onClick={() => setOpen(false)}
            aria-label="关闭分享弹窗"
            className="yj-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 transition hover:bg-gray-200 hover:text-gray-700"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-orange-100 bg-gradient-to-br from-[#fff7ed] to-[#e7f3ef] p-4 text-center">
          <p className="text-[11px] tracking-[0.3em] text-orange-700">议见 · 邀请</p>
          <h3 className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-stone-800">{title}</h3>
          <p className="mt-1 text-[11px] text-stone-500">当前阶段：{guide?.label ?? stage ?? "进行中"}</p>

          {inviteUrl && !qrFailed ? (
            <div className="mx-auto mt-3 w-fit rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrSrc(inviteUrl)}
                alt="议题邀请二维码"
                width={176}
                height={176}
                className="h-44 w-44"
                onError={() => setQrFailed(true)}
              />
              <p className="mt-1.5 text-[10px] text-stone-400">扫码进厅</p>
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-orange-200 bg-white/70 p-3 text-[11px] text-stone-500">
              二维码暂不可用，请复制下方链接。
            </p>
          )}

          <p className="mt-2 break-all text-[11px] text-stone-500">{inviteUrl}</p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={copyGroup}
            className="yj-press col-span-2 rounded-xl bg-teal-700 px-3 py-2.5 text-sm font-medium text-white transition hover:bg-teal-800"
          >
            {groupCopied ? "✓ 发群文案已复制" : "复制发群文案"}
          </button>
          <button
            type="button"
            onClick={copy}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-700 transition hover:border-orange-300 hover:text-orange-700"
          >
            {copied ? "✓ 链接已复制" : "复制链接"}
          </button>
          <Link
            href={`/issue/${issueId}/poster`}
            target="_blank"
            className="flex items-center justify-center rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-700 transition hover:border-orange-300 hover:text-orange-700"
          >
            可打印海报
          </Link>
        </div>

        <p className="mt-3 text-center text-[11px] leading-5 text-stone-400">
          发到微信群后，链接会显示议题卡片；居民点开即可看记录、发言。
        </p>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="邀请 / 分享"
        className="shrink-0 rounded-full border border-orange-200 bg-white px-2.5 py-1.5 text-[11px] text-orange-700 hover:border-orange-400 sm:px-3"
      >
        <span aria-hidden className="sm:hidden">↗</span>
        <span className="hidden sm:inline">邀请 / 分享</span>
      </button>

      {open && mounted ? createPortal(modal, document.body) : null}
    </>
  );
}
