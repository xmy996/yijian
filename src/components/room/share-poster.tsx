"use client";

import { useEffect, useState } from "react";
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
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [groupCopied, setGroupCopied] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") setInviteUrl(`${window.location.origin}/issue/${issueId}/room`);
  }, [issueId]);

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

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border border-orange-200 bg-white px-3 py-1.5 text-[11px] text-orange-700 hover:border-orange-400"
      >
        邀请 / 分享
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-sm overflow-y-auto rounded-3xl border border-orange-100 bg-[#fffbf5] p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold">邀请居民参与</h2>
                <p className="mt-1 text-xs text-black/50">扫码或转发链接，方便转发到业主微信群。</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-black/40 hover:text-black">
                关闭
              </button>
            </div>

            <div className="mt-4 rounded-2xl border border-orange-100 bg-gradient-to-br from-[#fff7ed] to-[#e7f3ef] p-4 text-center">
              <p className="text-[11px] tracking-[0.3em] text-orange-700">议见 · 邀请</p>
              <h3 className="mt-1 text-sm font-medium leading-snug">{title}</h3>
              <p className="mt-1 text-[11px] text-black/50">
                当前阶段：{guide?.label ?? stage ?? "进行中"}
              </p>
              {inviteUrl && !qrFailed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrSrc(inviteUrl)}
                  alt="议题邀请二维码"
                  width={180}
                  height={180}
                  className="mx-auto mt-3 h-44 w-44"
                  onError={() => setQrFailed(true)}
                />
              ) : (
                <p className="mt-3 rounded-lg border border-dashed border-orange-200 p-3 text-[11px] text-black/50">
                  二维码暂不可用，请复制下方链接。
                </p>
              )}
              <p className="mt-2 break-all text-[11px] text-black/50">{inviteUrl}</p>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={copyGroup}
                className="flex-1 rounded-full bg-teal-700 px-3 py-2 text-xs font-medium text-white"
              >
                {groupCopied ? "发群文案已复制" : "复制发群文案"}
              </button>
              <button
                type="button"
                onClick={copy}
                className="flex-1 rounded-full border border-orange-200 bg-white px-3 py-2 text-xs"
              >
                {copied ? "链接已复制" : "复制链接"}
              </button>
              <Link
                href={`/issue/${issueId}/poster`}
                target="_blank"
                className="flex-1 rounded-full border border-orange-200 bg-white px-3 py-2 text-center text-xs"
              >
                打开可打印海报
              </Link>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-black/45">
              发到微信群后，链接会显示议题卡片；居民点开即可看记录、发言。
            </p>
          </div>
        </div>
      )}
    </>
  );
}
