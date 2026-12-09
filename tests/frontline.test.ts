import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCompromiseBody,
  buildCompromiseOptions,
  compromiseFingerprint,
  normalizeCompromiseSuggestion,
  selectPrimaryGap,
  type CompromiseSuggestion,
} from "../src/lib/compromise.ts";
import type { InterestGap } from "../src/lib/interest-metrics.ts";

const moneyGap: InterestGap = {
  id: "low_compensation",
  label: "一层可接受的最低补偿",
  unit: "元",
  min: 33333,
  max: 100000,
  gap: 66667,
  samples: 2,
};

test("折中计算给出 15%/20% 双向台阶与准确的中间值", () => {
  const options = buildCompromiseOptions(moneyGap);
  assert.equal(options.length, 3);
  assert.equal(options[0].lower_value, 38333);
  assert.equal(options[0].upper_value, 80000);
  assert.equal(options[0].remaining_gap, 41667);
  assert.equal(options[1].target_value, 66667);
  assert.match(options[2].detail, /未获批前不算已到账资金/);
});

test("同一组差距有稳定指纹，新差距会生成新指纹", () => {
  assert.equal(compromiseFingerprint(moneyGap), "low_compensation:33333:100000:66667:2");
  assert.notEqual(compromiseFingerprint(moneyGap), compromiseFingerprint({ ...moneyGap, max: 90000, gap: 56667 }));
});

test("优先选择金额差距，且至少需要两份数字样本", () => {
  const days = { ...moneyGap, id: "days", unit: "天" as const, min: 10, max: 100, gap: 90 };
  assert.equal(selectPrimaryGap([days, moneyGap])?.id, moneyGap.id);
  assert.equal(selectPrimaryGap([{ ...moneyGap, samples: 1 }]), null);
});

test("折中消息保留非裁决提示，规范化拒绝其他消息", () => {
  const suggestion: CompromiseSuggestion = {
    gap: moneyGap,
    opening: "双方相差 66,667 元",
    host_note: "这些台阶都可以拒绝。",
    question: "是否愿意尝试？",
    options: buildCompromiseOptions(moneyGap),
    cases: [],
    source: "rule_fallback",
    fallback_reason: null,
    fingerprint: compromiseFingerprint(moneyGap),
    deadlock_reason: "连续三轮无新增内容",
  };
  assert.match(buildCompromiseBody(suggestion), /是否愿意尝试/);
  const normalized = normalizeCompromiseSuggestion({ kind: "compromise_suggestion", ...suggestion });
  assert.equal(normalized?.options[0].remaining_gap, 41667);
  assert.equal(normalizeCompromiseSuggestion({ kind: "npc_voice" }), null);
});
