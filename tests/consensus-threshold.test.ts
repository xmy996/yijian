import test from "node:test";
import assert from "node:assert/strict";
import { evaluateConsensus } from "../src/lib/consensus-threshold.ts";

test("比例达标但存在绝对不可接受时仍不达成", () => {
  const result = evaluateConsensus({
    evaluations: ["acceptable", "acceptable", "discussable", "acceptable", "acceptable", "acceptable", "acceptable", "unacceptable", "acceptable", "discussable"],
    relatedPartyCount: 10,
    threshold: 0.7,
  });
  assert.equal(result.acceptableOrDiscussable, 9);
  assert.equal(result.unacceptableCount, 1);
  assert.equal(result.reached, false, "存在 unacceptable 时即使比例达标也不达成");
  assert.match(result.reason, /绝对不可接受/);
});

test("恰好 70% 且无绝对反对时达成共识", () => {
  const result = evaluateConsensus({
    evaluations: ["acceptable", "acceptable", "acceptable", "acceptable", "acceptable", "discussable", "discussable"],
    relatedPartyCount: 10,
    threshold: 0.7,
  });
  assert.equal(result.acceptableRate, 0.7);
  assert.equal(result.reached, true);
});

test("69.9% 低于阈值时不达成", () => {
  const evaluations = Array.from({ length: 699 }, () => "acceptable" as const);
  const result = evaluateConsensus({ evaluations, relatedPartyCount: 1000, threshold: 0.7 });
  assert.equal(result.reached, false);
  assert.ok(result.acceptableRate < 0.7);
});

test("相关方未全部评价时以相关方总数为分母", () => {
  const result = evaluateConsensus({
    evaluations: ["acceptable", "acceptable"],
    relatedPartyCount: 5,
    threshold: 0.7,
  });
  assert.equal(result.acceptableRate, 0.4);
  assert.equal(result.reached, false);
});

test("没有相关方时直接判定未达成，避免除零误判", () => {
  const result = evaluateConsensus({ evaluations: [], relatedPartyCount: 0, threshold: 0.7 });
  assert.equal(result.reached, false);
  assert.equal(result.acceptableRate, 0);
});
