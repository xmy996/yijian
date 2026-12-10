/**
 * AI 接口限流（纯逻辑，便于单测）。
 *
 * 两级窗口：
 * - 分钟级：所有用户统一 5 次/分钟，防止连点刷额度；
 * - 日级：仅平台默认额度需要控制的全局总次数（BYOK 社区不设日限）。
 *
 * 说明：计数保存在进程内存（单实例 / 单区域足够）；多实例部署时可换 Redis，
 * 对外契约（decision / retryAfterSec）保持不变。
 */

export const AI_RATE_LIMIT_MESSAGE = "小议正在翻阅海量资料，请喝口水稍后再试。";

export interface QuotaBucket {
  count: number;
  resetAt: number;
}

export interface QuotaState {
  minute: QuotaBucket;
  day: QuotaBucket;
}

export interface QuotaLimits {
  /** 每分钟允许次数 */
  perMinute: number;
  /** 每天总次数；null 表示不限（BYOK） */
  daily: number | null;
}

export type QuotaScope = "minute" | "daily";

export interface QuotaDecision {
  allowed: boolean;
  scope?: QuotaScope;
  retryAfterSec: number;
  state: QuotaState;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeBucket(bucket: QuotaBucket | undefined, now: number, windowMs: number): QuotaBucket {
  if (!bucket || now >= bucket.resetAt) {
    return { count: 0, resetAt: now + windowMs };
  }
  return bucket;
}

export function evaluateQuota(
  state: QuotaState | null,
  now: number,
  limits: QuotaLimits
): QuotaDecision {
  const minute = normalizeBucket(state?.minute, now, MINUTE_MS);
  const day = normalizeBucket(state?.day, now, DAY_MS);

  if (minute.count >= limits.perMinute) {
    return {
      allowed: false,
      scope: "minute",
      retryAfterSec: Math.max(1, Math.ceil((minute.resetAt - now) / 1000)),
      state: { minute, day },
    };
  }

  if (limits.daily !== null && day.count >= limits.daily) {
    // 日限耗尽后要等到次日窗口重置
    return {
      allowed: false,
      scope: "daily",
      retryAfterSec: Math.max(1, Math.ceil((day.resetAt - now) / 1000)),
      state: { minute, day },
    };
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    state: {
      minute: { count: minute.count + 1, resetAt: minute.resetAt },
      day: { count: day.count + 1, resetAt: day.resetAt },
    },
  };
}
