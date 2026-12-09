/**
 * 小议发言时的轻微提示音。只在前端播放，不依赖任何音频文件。
 * 浏览器通常要求先有一次用户交互才能播放，因此失败时静默忽略；
 * 移动端同时给一个很短的震动反馈。
 */
let audioContext: AudioContext | null = null;

export function playHostChime() {
  if (typeof window === "undefined") return;
  try {
    audioContext ??= new window.AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
    if (audioContext.state !== "running") return;

    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, now);
    oscillator.frequency.setValueAtTime(880, now + 0.07);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.26);
  } catch {
    // 微信内置浏览器或静音模式下忽略
  }
}

export function vibrateHost() {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate([16, 36, 16]);
  } catch {
    // 忽略
  }
}
