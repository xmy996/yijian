"use client";

/** AI 产出的统一免责声明：内容由 AI 辅助整理，最终解释权归提出人所有。 */
export function AiDisclaimer({ className }: { className?: string }) {
  return (
    <p data-testid="ai-disclaimer" className={`text-[11px] leading-5 text-black/40 ${className ?? ""}`}>
      内容由 AI 辅助整理，最终解释权归提出人所有。
    </p>
  );
}

/** 知识库检索的可信度说明：强调每条都标注原文出处。 */
export function KbSourceNote() {
  return (
    <p className="mt-2 text-[11px] leading-5 text-black/40">
      以上依据均来自知识库原文并标注出处，可点击“依据原文出处”核对；若未命中，请人工核实，系统不会编造依据。
    </p>
  );
}

/** Realtime 断线提醒：连接断开时顶部醒目提示，而不是让用户干等。 */
export function RealtimeBanner({ status }: { status: string }) {
  const disconnected = status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED";
  if (!disconnected) return null;
  return (
    <div
      data-testid="realtime-offline-banner"
      className="fixed inset-x-0 top-0 z-[70] bg-rose-600 px-4 py-2 text-center text-sm text-white shadow-lg"
      role="alert"
    >
      网络连接已断开，正在重连…（实时消息可能有延迟，请勿关闭页面）
    </div>
  );
}
