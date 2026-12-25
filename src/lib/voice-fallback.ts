/**
 * 语音降级提示（纯函数）。
 *
 * 微信内置内核通常没有语音识别：此时不假装能识别，明确提示并保留文字输入。
 */

export const VOICE_UNSUPPORTED_HINT = "当前内核不支持语音识别：直接打字一样能办，按住说话只在支持的浏览器里可用。";

export interface VoiceInputState {
  supported: boolean;
  live?: string | null;
  notice?: string | null;
}

/** 先给具体错误（权限/网络），再给能力降级，能力正常时不打扰 */
export function voiceInputHint(state: VoiceInputState): string | null {
  const notice = (state.notice ?? "").trim();
  if (notice) return notice;
  if (!state.supported) return VOICE_UNSUPPORTED_HINT;
  return null;
}
