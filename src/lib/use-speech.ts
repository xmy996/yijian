"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSupported("speechSynthesis" in window);
    try {
      setAutoPlay(window.localStorage.getItem(AUTO_SPEAK_KEY) === "1");
    } catch {
      // 忽略存储失败
    }
    return () => {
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

  const speak = useCallback((text: string, id: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const content = (text ?? "").trim();
    if (!content) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(content.slice(0, 800));
      utterance.lang = "zh-CN";
      utterance.rate = 0.95;
      utterance.pitch = 1;
      utterance.onend = () => setSpeakingId((current) => (current === id ? null : current));
      utterance.onerror = () => setSpeakingId((current) => (current === id ? null : current));
      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
      setSpeakingId(id);
    } catch {
      setSpeakingId(null);
    }
  }, []);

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
