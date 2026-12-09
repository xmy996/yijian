"use client";

import { useState } from "react";
import { MicIcon } from "@/components/icons";
import { useHoldToTalk } from "@/lib/use-hold-to-talk";

/**
 * 按住说话：符合老年人用微信的习惯——按住说话、松手自动转文字。
 * 识别结果追加到输入框，仍可编辑。
 */
export function HoldToTalkButton({ disabled, onFinal }: { disabled?: boolean; onFinal: (text: string) => void }) {
  const { supported, listening, live, notice, start, stop } = useHoldToTalk(onFinal);
  const [hint, setHint] = useState<string | null>(null);

  function showHint(text: string) {
    setHint(text);
    window.setTimeout(() => setHint(null), 3200);
  }

  const tip = hint ?? notice;

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        aria-label="按住说话"
        title={supported ? "按住说话，松手转文字" : "当前浏览器不支持语音输入"}
        onPointerDown={(event) => {
          event.preventDefault();
          if (disabled) return;
          if (!supported) {
            showHint("当前浏览器不支持语音输入，请用文字输入。");
            return;
          }
          start();
        }}
        onPointerUp={(event) => {
          event.preventDefault();
          stop();
        }}
        onPointerLeave={() => {
          if (listening) stop();
        }}
        onPointerCancel={() => {
          if (listening) stop();
        }}
        onContextMenu={(event) => event.preventDefault()}
        className={`hold-to-talk flex h-12 w-12 touch-none select-none items-center justify-center rounded-full border disabled:opacity-40 ${
          listening ? "border-orange-500 bg-orange-600 text-white" : "border-orange-200 bg-white text-orange-700"
        }`}
      >
        <MicIcon className="h-5 w-5" />
      </button>

      {listening && (
        <div className="absolute bottom-14 left-0 z-40 w-64 rounded-xl border border-orange-200 bg-white p-3 text-xs shadow-lg">
          <p className="font-medium text-orange-800">正在聆听，松手结束…</p>
          <p className="mt-1 min-h-[1.5rem] text-black/60">{live || "请说话…"}</p>
        </div>
      )}
      {tip && (
        <div className="absolute bottom-14 left-0 z-40 w-60 rounded-xl border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-800 shadow">
          {tip}
        </div>
      )}
    </div>
  );
}
