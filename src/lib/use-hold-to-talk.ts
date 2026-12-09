"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 按住说话：优先用浏览器原生语音识别（Chrome/Edge/Safari）。
 * 微信内置浏览器（iOS WKWebView）通常不提供语音识别，此时退化为
 * MediaRecorder 录音：先确保麦克风权限真正被申请到，再明确告知用户
 * “当前内核不支持自动转写”，而不是按住后毫无反应。
 */
export function useHoldToTalk(onFinal: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [live, setLive] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef("");
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as any;
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    const canRecord =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof win.MediaRecorder !== "undefined";

    if (SpeechRecognition) {
      setSupported(true);
      const recognition = new SpeechRecognition();
      recognition.lang = "zh-CN";
      recognition.interimResults = true;
      recognition.continuous = true;

      recognition.onresult = (event: any) => {
        let text = "";
        for (let i = 0; i < event.results.length; i += 1) {
          text += event.results[i][0]?.transcript ?? "";
        }
        transcriptRef.current = text;
        setLive(text);
      };
      recognition.onerror = (event: any) => {
        setListening(false);
        const code = String(event?.error ?? "");
        if (code === "not-allowed" || code === "service-not-allowed") {
          setNotice("麦克风权限未开启：请在浏览器或微信设置中允许麦克风后重试。");
        } else if (code === "network") {
          setNotice("语音识别需要网络，当前网络不可用。已保留输入框内容，可改用文字。");
        }
      };
      recognition.onend = () => {
        setListening(false);
        const finalText = transcriptRef.current.trim();
        if (finalText) onFinalRef.current(finalText);
        transcriptRef.current = "";
        setLive("");
      };
      recognitionRef.current = recognition;
    } else if (canRecord) {
      // 无语音识别但能录音：按钮仍可用，按下时真正调用麦克风
      setSupported(true);
    }

    return () => {
      try {
        const active = recognitionRef.current;
        if (active) {
          active.onend = null;
          active.onerror = null;
          active.stop();
        }
      } catch {
        // 忽略
      }
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (recorderRef.current && recorderRef.current.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      if (recorderRef.current && recorderRef.current.state === "recording") recorderRef.current.stop();
    } catch {
      // 忽略
    }
  }, []);

  const startRecordingFallback = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const seconds = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setListening(false);
        setLive("");
        if (seconds === 0) {
          setNotice("说话时间太短，请按住说完再松手。");
          return;
        }
        setNotice(
          `已录下 ${seconds} 秒语音，但当前微信内核不支持自动转写；可点右上角“在浏览器打开”用语音转文字，或直接键盘输入。`
        );
      };
      recorder.start();
      setListening(true);
      setLive("正在录音…（当前内核不支持自动转写）");
      timerRef.current = window.setTimeout(() => stopRecording(), 60000);
    } catch {
      setListening(false);
      setNotice("无法访问麦克风：请允许麦克风权限，或改用文字输入。");
    }
  }, [stopRecording]);

  const start = useCallback(() => {
    setNotice(null);
    const recognition = recognitionRef.current;
    if (recognition) {
      transcriptRef.current = "";
      setLive("");
      try {
        recognition.start();
        setListening(true);
      } catch {
        // 重复 start 等异常忽略
      }
      return;
    }
    void startRecordingFallback();
  }, [startRecordingFallback]);

  const stop = useCallback(() => {
    const recognition = recognitionRef.current;
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // 忽略
      }
      return;
    }
    stopRecording();
  }, [stopRecording]);

  return { supported, listening, live, notice, start, stop };
}
