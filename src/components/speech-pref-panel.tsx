"use client";

import { useEffect, useState } from "react";
import { useSpeech } from "@/lib/use-speech";
import {
  SPEECH_DIALECTS,
  inferSpeechEmotion,
  readSpeechPrefs,
  speechParams,
  writeSpeechPrefs,
  type SpeechDialect,
} from "@/lib/speech-style";

const DEMO_TEXT = {
  celebrate: "恭喜大家，这件事终于谈拢了。",
  soothe: "没关系，慢慢说，我们先把情绪放一放。",
  alert: "注意，3 号楼议题已经静默 80 小时，建议今天催办。",
};

/**
 * 播报语音设置：普通话 / 粤语 / 四川话 + 情感化语气。
 * 只保存在本机浏览器，因为是否有对应语音取决于设备；没有粤语语音时浏览器会按语言回退。
 */
export function SpeechPrefPanel() {
  const [dialect, setDialect] = useState<SpeechDialect>("mandarin");
  const [emotional, setEmotional] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const { supported, speakingId, speak, stop } = useSpeech();

  useEffect(() => {
    const prefs = readSpeechPrefs();
    setDialect(prefs.dialect);
    setEmotional(prefs.emotional);
  }, []);

  function update(next: { dialect?: SpeechDialect; emotional?: boolean }) {
    const saved = writeSpeechPrefs(next);
    setDialect(saved.dialect);
    setEmotional(saved.emotional);
    setNotice("播报设置已保存到本机浏览器，议见厅与大屏的朗读会立即跟随。");
  }

  return (
    <div data-testid="speech-pref-panel" className="mt-5 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
      <h3 className="text-xs font-medium text-sky-900">播报语音</h3>
      <p className="mt-1 text-[11px] leading-5 text-sky-900/70">
        默认普通话，也可以选粤语或四川话。是否有对应口音取决于浏览器与本机语音包；没有时按语言回退，不会假装会方言。
      </p>

      <div className="mt-2 grid grid-cols-3 gap-2">
        {SPEECH_DIALECTS.map((option) => {
          const active = dialect === option.value;
          return (
            <button
              key={option.value}
              type="button"
              data-testid={`speech-dialect-${option.value}`}
              onClick={() => update({ dialect: option.value })}
              className={`rounded-xl border px-2 py-2 text-xs font-medium ${
                active
                  ? "border-sky-500 bg-white text-sky-800 ring-1 ring-sky-300"
                  : "border-sky-200 bg-white/60 text-stone-500 hover:border-sky-400"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <label className="mt-3 flex items-start gap-2.5 rounded-xl bg-white/70 p-2.5">
        <input
          type="checkbox"
          data-testid="speech-emotional-toggle"
          checked={emotional}
          onChange={(event) => update({ emotional: event.target.checked })}
          className="mt-0.5 h-4 w-4 accent-sky-600"
        />
        <span>
          <span className="block text-xs font-medium text-sky-900">情感化播报</span>
          <span className="mt-0.5 block text-[11px] leading-5 text-sky-900/65">
            庆祝时语调上扬，安抚时语速放慢，预警时略快但仍克制。关闭后统一用平稳语速。
          </span>
        </span>
      </label>

      {supported ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {(["celebrate", "soothe", "alert"] as const).map((emotion) => (
            <button
              key={emotion}
              type="button"
              onClick={() => speak(DEMO_TEXT[emotion], `demo-${emotion}`)}
              className="rounded-full border border-sky-300 bg-white px-2.5 py-1 text-[10px] text-sky-800"
            >
              试听·{emotion === "celebrate" ? "庆祝" : emotion === "soothe" ? "安抚" : "预警"}
            </button>
          ))}
          {speakingId && (
            <button type="button" onClick={stop} className="text-[10px] text-stone-500">
              停止
            </button>
          )}
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-stone-500">当前浏览器不支持语音播报，朗读按钮会自动隐藏。</p>
      )}

      <p className="mt-2 text-[10px] leading-4 text-sky-900/50">
        当前语气判定：{inferSpeechEmotion(DEMO_TEXT.alert) === "alert" ? "预警 → 语速 " : "中性 → 语速 "}
        {speechParams(inferSpeechEmotion(DEMO_TEXT.alert), emotional).rate} · 音调{" "}
        {speechParams(inferSpeechEmotion(DEMO_TEXT.alert), emotional).pitch}
      </p>
      {notice && <p className="mt-1 text-[11px] text-sky-800">{notice}</p>}
    </div>
  );
}
