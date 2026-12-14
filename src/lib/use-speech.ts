"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  dialectOption,
  inferSpeechEmotion,
  pickVoice,
  readSpeechPrefs,
  speechParams,
  type SpeechPrefs,
} from "@/lib/speech-style";

const AUTO_SPEAK_KEY = "yijian.auto-speak";

/**
 * 无障碍语音播报：调用浏览器原生 Web Speech API（TTS）。
 * - 不支持时 supported=false，界面应隐藏播报按钮；
 * - 同一时间只播一条，切换时先取消上一条；
 * - “自动播报”偏好保存在本地，刷新后仍生效。
 */
export function useSpeech() {
  const [supported, setSupported] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [prefs, setPrefs] = useState<SpeechPrefs>({ dialect: "mandarin", emotional: true });
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSupported("speechSynthesis" in window);
    setPrefs(readSpeechPrefs());
    try {
      setAutoPlay(window.localStorage.getItem(AUTO_SPEAK_KEY) === "1");
    } catch {
      // 忽略存储失败
    }
    // 个人页改完方言/情感化后，所有已挂载的播报按钮立即跟随
    const syncPrefs = () => setPrefs(readSpeechPrefs());
    window.addEventListener("yijian:speech-pref", syncPrefs);
    window.addEventListener("storage", syncPrefs);
    return () => {
      window.removeEventListener("yijian:speech-pref", syncPrefs);
      window.removeEventListener("storage", syncPrefs);
      try {
        window.speechSynthesis.cancel();
      } catch {
        // 忽略
      }
    };
  }, []);

  const stop = useCallback(() => {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // 忽略
    }
    setSpeakingId(null);
  }, []);

  const speak = useCallback(
    (text: string, id: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const content = (text ?? "").trim();
      if (!content) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(content.slice(0, 800));
        const dialect = dialectOption(prefs.dialect);
        // 方言 + 情感语气：庆祝上扬、安抚放慢、预警略快，长者模式下按钮会被 CSS 放大
        const params = speechParams(inferSpeechEmotion(content), prefs.emotional);
        utterance.lang = dialect.lang;
        utterance.rate = params.rate;
        utterance.pitch = params.pitch;
        const voice = pickVoice(window.speechSynthesis.getVoices(), prefs.dialect);
        if (voice) utterance.voice = voice as SpeechSynthesisVoice;
        utterance.onend = () => setSpeakingId((current) => (current === id ? null : current));
        utterance.onerror = () => setSpeakingId((current) => (current === id ? null : current));
        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
        setSpeakingId(id);
      } catch {
        setSpeakingId(null);
      }
    },
    [prefs]
  );

  const toggleAutoPlay = useCallback(() => {
    setAutoPlay((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(AUTO_SPEAK_KEY, next ? "1" : "0");
      } catch {
        // 忽略存储失败，当前页面仍生效
      }
      if (!next) stop();
      return next;
    });
  }, [stop]);

  return { supported, speakingId, speak, stop, autoPlay, toggleAutoPlay };
}
