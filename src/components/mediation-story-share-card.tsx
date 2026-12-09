"use client";

import { useEffect, useRef, useState } from "react";
import type { MediationStory } from "@/lib/mediation-story";
import { buildPosterModel, posterFileName } from "@/lib/share-poster";
import { computeLayout, drawPoster, PADDING, SCALE, WIDTH } from "@/lib/share-poster-canvas";

function nextFrame() {
  return new Promise<void>((resolve) => {
    if (typeof window === "undefined") return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    // 后台标签页里 rAF 可能被节流到 1fps；加 60ms 兜底，避免“生成中”长时间卡住。
    window.requestAnimationFrame(finish);
    window.setTimeout(finish, 60);
  });
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 4000);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    image.src = src;
  });
}

export function SharePosterButton({
  story,
  issueId,
  communityName,
}: {
  story: MediationStory;
  issueId: string;
  communityName?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  function close() {
    if (busy) return;
    setOpen(false);
    setNotice(null);
  }

  async function generate() {
    if (busy) return;
    setOpen(true);
    setBusy(true);
    setNotice(null);
    setElapsed(null);
    setProgress("正在准备分享长图…");
    const started = performance.now();
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setImageUrl(null);

    try {
      const qrUrl = `${window.location.origin}/issue/${issueId}/minutes`;
      const model = buildPosterModel(story, { communityName, qrUrl });
      // 二维码走网络：与排版绘制并行加载，避免网络慢时把整张长图拖住。
      const qrPromise = loadImage(`/api/qr?size=260&url=${encodeURIComponent(qrUrl)}`);
      const measureCanvas = document.createElement("canvas");
      const measureCtx = measureCanvas.getContext("2d");
      if (!measureCtx) throw new Error("当前浏览器不支持 Canvas");
      const layout = computeLayout(measureCtx, model);
      const height = Math.ceil(layout.height);

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(WIDTH * SCALE);
      canvas.height = Math.round(height * SCALE);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("当前浏览器不支持 Canvas");
      ctx.scale(SCALE, SCALE);
      ctx.textBaseline = "alphabetic";

      setProgress("正在绘制社区印章与标题…");
      await nextFrame();
      drawPoster(ctx, model, layout, null, Array.from(model.community_name)[0] ?? "议");

      setProgress("正在生成可扫码的二维码…");
      const qr = await qrPromise;
      if (qr) {
        const qrX = WIDTH - PADDING - 88;
        ctx.drawImage(qr, qrX + 6, layout.footerTop + 6, 76, 76);
      }

      setProgress("正在导出高清图片…");
      await nextFrame();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("图片导出失败，请改用“复制到公众号 / 居民群”");
      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;
      setImageUrl(url);
      setElapsed(Math.round(performance.now() - started));
      setProgress("");
      if (!qr) setNotice("二维码服务暂时不可用，长图已生成但二维码位置为占位框；可直接使用下方链接。");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "分享长图生成失败");
      setProgress("");
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!imageUrl) return;
    const link = document.createElement("a");
    link.href = imageUrl;
    link.download = posterFileName(story);
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return (
    <>
      <button
        type="button"
        data-testid="generate-share-card"
        onClick={() => void generate()}
        className="min-h-11 rounded-full border border-amber-800 bg-amber-50 px-5 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
      >
        生成分享卡片
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm"
          onClick={close}
        >
          <div
            className="my-3 w-full max-w-[420px] rounded-2xl bg-[#fffdf8] p-3 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <div>
                <h3 className="text-sm font-medium text-stone-900">《社区调停手记》分享长图</h3>
                <p className="mt-0.5 text-[11px] text-stone-500">375px 手机版 · 可直接发业主群 / 朋友圈</p>
              </div>
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="rounded-full px-2 py-1 text-sm text-stone-400 hover:text-stone-700 disabled:opacity-40"
              >
                关闭
              </button>
            </div>

            {busy && (
              <div
                data-testid="share-card-progress"
                className="mt-3 flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-amber-200 bg-amber-50/50 p-6 text-center"
              >
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-amber-300 border-t-amber-800" />
                <p className="mt-3 text-xs text-amber-900">{progress || "正在生成…"}</p>
                <p className="mt-1 text-[10px] text-amber-800/60">长图较长，生成时不会阻塞聊天，请稍候。</p>
              </div>
            )}

            {!busy && imageUrl && (
              <div className="mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt="社区调停手记分享长图"
                  data-testid="share-card-image"
                  className="w-full rounded-xl border border-amber-200 shadow-sm"
                />
                <p className="mt-2 text-center text-[10px] leading-4 text-stone-500">
                  手机上可长按图片保存到相册；电脑端点击下方按钮下载。
                </p>
              </div>
            )}

            {notice && (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] leading-5 text-amber-900">{notice}</p>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {imageUrl && (
                <button
                  type="button"
                  data-testid="download-share-card"
                  onClick={download}
                  className="min-h-11 rounded-full bg-amber-800 px-5 py-2 text-sm font-medium text-white hover:bg-amber-900"
                >
                  下载长图
                </button>
              )}
              <button
                type="button"
                onClick={() => void generate()}
                disabled={busy}
                className="min-h-11 rounded-full border border-amber-300 bg-white px-4 py-2 text-xs font-medium text-amber-900 disabled:opacity-50"
              >
                {imageUrl ? "重新生成" : "开始生成"}
              </button>
              {elapsed !== null && (
                <span className="ml-auto text-[10px] text-stone-400">生成用时约 {elapsed} ms</span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
