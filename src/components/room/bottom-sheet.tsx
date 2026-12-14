"use client";

import { useEffect } from "react";

/**
 * 半屏底部抽屉：卡片点开后承载复杂操作。
 * 移动端从底部上滑，桌面端居中浮层；背景轻微暗化。
 */
export function BottomSheet({
  open,
  onClose,
  title,
  wide = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** 需要表单 + 向导分栏时加宽，其余浮层维持原尺寸 */
  wide?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" data-testid="bottom-sheet">
      <button
        type="button"
        aria-label="关闭浮层"
        onClick={onClose}
        className="yj-fade-in absolute inset-0 cursor-default bg-black/30 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`yj-sheet-in relative z-10 max-h-[86vh] w-full overflow-y-auto rounded-t-3xl bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-3xl ${
          wide ? "sm:max-w-6xl" : "sm:max-w-2xl"
        }`}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-black/10" />
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-stone-800">{title ?? "小议"}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            data-testid="bottom-sheet-close"
            className="yj-press flex h-8 w-8 items-center justify-center rounded-full text-lg text-stone-400 hover:bg-black/5"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
