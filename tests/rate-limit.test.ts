import test from "node:test";
import assert from "node:assert/strict";
import { AI_RATE_LIMIT_MESSAGE, evaluateQuota, type QuotaState } from "../src/lib/rate-limit.ts";

const T0 = Date.UTC(2026, 11, 10, 2, 0, 0);

function run(state: QuotaState | null, now: number, perMinute: number, daily: number | null) {
  return evaluateQuota(state, now, { perMinute, daily });
}

test("AI 限流：同一用户每分钟最多 5 次，第 6 次返回 429 级拒绝", () => {
  let state: QuotaState | null = null;
  for (let index = 0; index < 5; index += 1) {
    const decision = run(state, T0 + index * 1000, 5, null);
    assert.equal(decision.allowed, true, `第 ${index + 1} 次应放行`);
    state = decision.state;
  }
  const blocked = run(state, T0 + 5000, 5, null);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.scope, "minute");
  assert.ok(blocked.retryAfterSec >= 1 && blocked.retryAfterSec <= 60);
  assert.ok(AI_RATE_LIMIT_MESSAGE.includes("喝口水"));
});

test("AI 限流：被拒绝时不消耗计数，过 60 秒窗口自动恢复", () => {
  let state: QuotaState | null = null;
  for (let index = 0; index < 5; index += 1) {
    state = run(state, T0, 5, null).state;
  }
  const blocked = run(state, T0 + 1000, 5, null);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.state.minute.count, 5, "拒绝时不应继续累加");

  const recovered = run(state, T0 + 61_000, 5, null);
  assert.equal(recovered.allowed, true);
  assert.equal(recovered.state.minute.count, 1);
});

test("AI 限流：平台默认额度每天 1000 次封顶", () => {
  let state: QuotaState | null = null;
  for (let index = 0; index < 1000; index += 1) {
    const decision = run(state, T0 + index * 400, Number.POSITIVE_INFINITY, 1000);
    assert.equal(decision.allowed, true);
    state = decision.state;
  }
  const blocked = run(state, T0 + 1000 * 400, Number.POSITIVE_INFINITY, 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.scope, "daily");
});

test("AI 限流：BYOK（daily = null）不受每日总量限制", () => {
  const state: QuotaState = {
    minute: { count: 0, resetAt: T0 + 60_000 },
    day: { count: 5000, resetAt: T0 + 24 * 3600_000 },
  };
  const decision = run(state, T0 + 1000, 5, null);
  assert.equal(decision.allowed, true);
});
