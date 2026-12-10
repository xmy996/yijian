import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { getMaskedModelConfig } from "@/lib/server/model-config";
import { AI_RATE_LIMIT_MESSAGE, evaluateQuota, type QuotaState } from "@/lib/rate-limit";

/**
 * AI 接口统一限流。所有调用大模型 / 向量模型的入口都先过这一层：
 * - 同一用户每分钟最多 5 次（所有用户）；
 * - 平台默认额度额外限制每天 1000 次（全局）；BYOK 社区只受分钟限流。
 *
 * 返回 null 表示放行；返回 NextResponse 表示应直接以 429 结束请求。
 * 计数在进程内存中，冷启动会重置；对“防连点、防脚本刷量”足够，且无第三方依赖。
 */

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 可用环境变量微调，便于本机压测：AI_PER_MINUTE / AI_DAILY_LIMIT */
const PER_MINUTE = intEnv("AI_PER_MINUTE", 5);
const PLATFORM_DAILY = intEnv("AI_DAILY_LIMIT", 1000);

const userBuckets = new Map<string, QuotaState>();
let platformBucket: QuotaState | null = null;

function deny(scope: "minute" | "daily", retryAfterSec: number) {
  return NextResponse.json(
    {
      error: "AI_RATE_LIMITED",
      message: AI_RATE_LIMIT_MESSAGE,
      scope,
      retry_after: retryAfterSec,
    },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSec) },
    }
  );
}

/** 社区是否配置了自己的模型密钥（BYOK 不受平台日限额约束） */
async function communityUsesByok(userId: string): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const communityId = await getUserCommunity(admin, userId);
    const masked = await getMaskedModelConfig(communityId);
    return masked.has_llm_key || masked.has_embedding_key;
  } catch {
    // 读取失败时按“平台额度”保守处理，宁可少放行也不刷爆钱包
    return false;
  }
}

export async function guardAiRequest(userId: string): Promise<NextResponse | null> {
  const now = Date.now();

  const userDecision = evaluateQuota(userBuckets.get(userId) ?? null, now, {
    perMinute: PER_MINUTE,
    daily: null,
  });
  if (!userDecision.allowed) {
    return deny(userDecision.scope ?? "minute", userDecision.retryAfterSec);
  }

  const byok = await communityUsesByok(userId);
  if (!byok) {
    const platformDecision = evaluateQuota(platformBucket, now, {
      perMinute: Number.POSITIVE_INFINITY,
      daily: PLATFORM_DAILY,
    });
    if (!platformDecision.allowed) {
      return deny(platformDecision.scope ?? "daily", platformDecision.retryAfterSec);
    }
    platformBucket = platformDecision.state;
  }

  userBuckets.set(userId, userDecision.state);
  return null;
}

/** 仅供测试与本机排查：清空内存计数 */
export function resetAiQuotaState() {
  userBuckets.clear();
  platformBucket = null;
}
