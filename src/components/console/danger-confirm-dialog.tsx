"use client";

import { useEffect, useState } from "react";

/**
 * 高危操作二次验证：必须手动输入指定文字（如小区名称）才能执行。
 * 用于清空数据、初始化社区、更换管理员等不可恢复的操作，防止手滑或恶意连点。
 */
export function DangerConfirmDialog({
  open,
  title,
  description,
  keyword,
  confirmLabel = "确认执行",
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  /** 需要原样输入的文字，例如当前小区名称 */
  keyword: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState("");

  useEffect(() => {
    if (open) setTyped("");
  }, [open, keyword]);

  if (!open) return null;
  const matched = typed.trim() === keyword.trim();

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-sm"
      onClick={busy ? undefined : onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="danger-dialog-title"
        data-testid="danger-confirm-dialog"
        className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="text-[10px] font-semibold tracking-[0.18em] text-rose-600">不可恢复的操作</p>
        <h2 id="danger-dialog-title" className="mt-1 text-base font-semibold text-stone-900">
          {title}
        </h2>
        <p className="mt-2 whitespace-pre-line text-xs leading-5 text-stone-600">{description}</p>

        <div className="mt-3 rounded-xl bg-stone-50 p-3">
          <p className="text-[11px] text-stone-600">
            请输入 <span className="font-semibold text-rose-700">{keyword}</span> 以确认：
          </p>
          <input
            data-testid="danger-confirm-input"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={keyword}
            autoFocus
            className="mt-2 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-400"
          />
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-stone-200 px-4 py-2 text-sm text-stone-600 disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            data-testid="danger-confirm-submit"
            onClick={onConfirm}
            disabled={!matched || busy}
            className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {busy ? "执行中…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
