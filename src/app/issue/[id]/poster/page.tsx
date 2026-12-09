"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Issue } from "@/lib/types/db";
import { stageGuide } from "@/lib/stage-guide";

function qrSrc(url: string) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=10&data=${encodeURIComponent(url)}`;
}

/** 可单独打开、可打印/保存的邀请海报页 */
export default function PosterPage() {
  const params = useParams<{ id: string }>();
  const issueId = params?.id ?? "";
  const [issue, setIssue] = useState<Issue | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined" && issueId) {
      setInviteUrl(`${window.location.origin}/issue/${issueId}/room`);
    }
  }, [issueId]);

  useEffect(() => {
    if (!issueId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}`)
      .then(async (response) => (response.ok ? ((await response.json()) as { issue?: Issue }) : null))
      .then((payload) => {
        if (active && payload?.issue) setIssue(payload.issue);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [issueId]);

  const guide = stageGuide(issue?.current_stage);

  return (
    <>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
        }
      `}</style>
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
          <a href={`/issue/${issueId}/room`} className="text-xs text-black/45 hover:text-black">
            ← 返回议见厅
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-full bg-orange-600 px-4 py-2 text-sm font-medium text-white"
          >
            打印线下海报 / 保存 PDF
          </button>
        </div>

        <article className="poster-sheet overflow-hidden rounded-3xl border border-orange-100 bg-gradient-to-br from-[#fff7ed] via-[#fffbf5] to-[#e7f3ef] p-10 shadow-lg">
          <p className="text-center text-xs tracking-[0.4em] text-orange-700">议见 · 邀请你参与议事</p>
          <h1 className="mt-4 text-center text-3xl font-bold leading-snug text-stone-800">
            {issue?.title ?? "社区议题"}
          </h1>

          <section className="mt-7">
            <h2 className="text-sm font-semibold text-orange-800">为什么要讨论这件事</h2>
            <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-black/70">
              {issue?.description?.trim()
                ? issue.description
                : "这件事关系到咱们小区的公共生活，需要大家一起把意见说清楚，才能谈拢。"}
            </p>
          </section>

          <section className="mt-6">
            <h2 className="text-sm font-semibold text-orange-800">当前进度</h2>
            <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-white/70 px-3 py-1 text-xs text-orange-800">
              {guide?.label ?? issue?.current_stage ?? "加载中"}
            </div>
          </section>

          <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl bg-white/85 p-6">
            {inviteUrl && !qrFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrSrc(inviteUrl)}
                alt="议题邀请二维码"
                width={260}
                height={260}
                className="h-[260px] w-[260px]"
                onError={() => setQrFailed(true)}
              />
            ) : (
              <p className="rounded-lg border border-dashed border-orange-200 p-6 text-center text-xs text-black/50">
                二维码暂不可用，请手动复制下方链接。
              </p>
            )}
            <p className="text-sm font-medium text-stone-700">扫一扫，进入议见厅参与讨论</p>
            <p className="break-all text-center text-[11px] text-black/50">{inviteUrl}</p>
          </div>

          <p className="mt-6 text-center text-[11px] text-black/40">
            议见，直到谈拢。AI 只帮忙梳理分歧、查依据、组方案，不替任何人投票。
          </p>
        </article>
      </main>
    </>
  );
}
