"use client";

/** 每条消息旁的语音播报按钮：长者模式下由 CSS 自动放大 */
export function SpeakButton({
  text,
  supported,
  active,
  onSpeak,
  onStop,
}: {
  text: string;
  supported: boolean;
  active: boolean;
  onSpeak: () => void;
  onStop: () => void;
}) {
  if (!supported || !text.trim()) return null;
  return (
    <button
      type="button"
      data-testid="speak-button"
      aria-label={active ? "停止播报" : "朗读这条消息"}
      aria-pressed={active}
      onClick={(event) => {
        event.stopPropagation();
        if (active) onStop();
        else onSpeak();
      }}
      className={
        active
          ? "speak-button rounded-full bg-teal-700 px-1.5 py-0.5 text-[11px] text-white"
          : "speak-button rounded-full px-1.5 py-0.5 text-[11px] text-black/35 hover:bg-black/5 hover:text-black/60"
      }
    >
      {active ? "⏹" : "🔊"}
    </button>
  );
}
