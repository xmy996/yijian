/**
 * 第五十九阶段：方言 TTS 与情感化播报。
 * 只做“怎么读”的编排，不改变播报内容；浏览器没有对应语音时如实回退，绝不假装会粤语。
 */

export type SpeechDialect = "mandarin" | "cantonese" | "sichuan";

export interface SpeechDialectOption {
  value: SpeechDialect;
  label: string;
  lang: string;
  /** 浏览器语音名称里可能出现的关键词，用于挑选本地语音 */
  hints: string[];
}

export const SPEECH_DIALECTS: SpeechDialectOption[] = [
  { value: "mandarin", label: "普通话", lang: "zh-CN", hints: ["mandarin", "普通话", "中文", "Chinese"] },
  { value: "cantonese", label: "粤语", lang: "zh-HK", hints: ["cantonese", "粤语", "廣東話", "广东话", "Hong Kong"] },
  { value: "sichuan", label: "四川话", lang: "zh-CN", hints: ["四川", "sichuan", "四川话", "chengdu"] },
];

export const SPEECH_DIALECT_KEY = "yijian.speech.dialect";
export const SPEECH_EMOTION_KEY = "yijian.speech.emotion";

export function normalizeDialect(value: unknown): SpeechDialect {
  return value === "cantonese" || value === "sichuan" ? value : "mandarin";
}

export function dialectOption(value: SpeechDialect): SpeechDialectOption {
  return SPEECH_DIALECTS.find((item) => item.value === value) ?? SPEECH_DIALECTS[0];
}

export interface VoiceLike {
  name: string;
  lang: string;
}

/** 挑选与方言匹配的本地语音；找不到就返回 null，由浏览器按 lang 自行选择 */
export function pickVoice<T extends VoiceLike>(voices: T[], dialect: SpeechDialect): T | null {
  const option = dialectOption(dialect);
  const lang = option.lang.toLowerCase();
  const exact = voices.filter((voice) => voice.lang.toLowerCase() === lang);
  const pool = exact.length > 0 ? exact : voices.filter((voice) => voice.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  if (pool.length === 0) return null;
  for (const hint of option.hints) {
    const matched = pool.find(
      (voice) =>
        voice.name.toLowerCase().includes(hint.toLowerCase()) ||
        voice.lang.toLowerCase().includes(hint.toLowerCase())
    );
    if (matched) return matched;
  }
  return pool[0] ?? null;
}

export type SpeechEmotion = "celebrate" | "soothe" | "alert" | "neutral";

const EMOTION_KEYWORDS: Record<Exclude<SpeechEmotion, "neutral">, string[]> = {
  celebrate: ["达成", "谈拢", "通过", "成功", "恭喜", "感谢", "一致", "太好了", "已确认", "生效"],
  soothe: ["没关系", "慢慢", "别急", "理解", "辛苦", "先休息", "休会", "情绪", "不安", "不着急", "缓一缓"],
  alert: ["预警", "静默", "风险", "注意", "紧急", "催办", "卡住", "超时", "还没有", "迟迟"],
};

/** 从文案本身判断该用什么语气；判不出来就用中性，避免 AI 自作多情 */
export function inferSpeechEmotion(text: string): SpeechEmotion {
  const content = text ?? "";
  let best: { emotion: SpeechEmotion; score: number } = { emotion: "neutral", score: 0 };
  for (const [emotion, words] of Object.entries(EMOTION_KEYWORDS) as Array<
    [Exclude<SpeechEmotion, "neutral">, string[]]
  >) {
    const score = words.reduce((total, word) => (content.includes(word) ? total + 1 : total), 0);
    if (score > best.score) best = { emotion, score };
  }
  return best.emotion;
}

export interface SpeechParams {
  rate: number;
  pitch: number;
}

/** 庆祝时语调上扬，安抚时放慢，预警时略快但保持克制 */
export function speechParams(emotion: SpeechEmotion, emotional = true): SpeechParams {
  if (!emotional) return { rate: 0.95, pitch: 1 };
  switch (emotion) {
    case "celebrate":
      return { rate: 1.02, pitch: 1.16 };
    case "soothe":
      return { rate: 0.82, pitch: 0.95 };
    case "alert":
      return { rate: 1.05, pitch: 1.04 };
    default:
      return { rate: 0.95, pitch: 1 };
  }
}

export interface SpeechPrefs {
  dialect: SpeechDialect;
  emotional: boolean;
}

export function readSpeechPrefs(): SpeechPrefs {
  if (typeof window === "undefined") return { dialect: "mandarin", emotional: true };
  try {
    return {
      dialect: normalizeDialect(window.localStorage.getItem(SPEECH_DIALECT_KEY)),
      emotional: window.localStorage.getItem(SPEECH_EMOTION_KEY) !== "0",
    };
  } catch {
    return { dialect: "mandarin", emotional: true };
  }
}

export function writeSpeechPrefs(prefs: Partial<SpeechPrefs>): SpeechPrefs {
  const current = readSpeechPrefs();
  const next: SpeechPrefs = {
    dialect: prefs.dialect ? normalizeDialect(prefs.dialect) : current.dialect,
    emotional: typeof prefs.emotional === "boolean" ? prefs.emotional : current.emotional,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SPEECH_DIALECT_KEY, next.dialect);
      window.localStorage.setItem(SPEECH_EMOTION_KEY, next.emotional ? "1" : "0");
      window.dispatchEvent(new CustomEvent("yijian:speech-pref", { detail: next }));
    } catch {
      // 存储失败时仅当前页面生效
    }
  }
  return next;
}
