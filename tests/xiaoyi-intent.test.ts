import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBreakthroughLine,
  buildSoftOpposition,
  detectOppositionHelp,
  isNegativeUtterance,
  shouldOfferBreakthrough,
} from "../src/lib/xiaoyi-intent.ts";

test("意图识别：反对 + 不知道怎么开口", () => {
  assert.equal(detectOppositionHelp("我想反对，但不知道怎么开口"), true);
  assert.equal(detectOppositionHelp("我不同意这个方案，怕伤和气"), true);
  assert.equal(detectOppositionHelp("我同意这个方案"), false);
  assert.equal(detectOppositionHelp("怎么开口跟邻居说"), false);
});

test("负面语气识别", () => {
  assert.equal(isNegativeUtterance("这个费用不合理，我反对"), true);
  assert.equal(isNegativeUtterance("我觉得可以试试"), false);
});

test("话术保留用户顾虑，不添加新立场", () => {
  const phrase = buildSoftOpposition("我反对，担心电梯费用全摊给一楼");
  assert.match(phrase, /电梯费用全摊给一楼/);
  assert.match(phrase, /我愿意一起往下推进/);
  assert.doesNotMatch(phrase, /我支持/);
});

test("破局文案按模板点出卡点", () => {
  assert.match(buildBreakthroughLine("parking"), /车位分配和费用/);
  assert.match(buildBreakthroughLine("public_funds"), /钱从哪出/);
  assert.match(buildBreakthroughLine(), /费用和时间安排/);
});

test("破局提醒需要连续反驳且过了冷却期", () => {
  const now = 1_000_000;
  assert.equal(shouldOfferBreakthrough(2, 0, now), true);
  assert.equal(shouldOfferBreakthrough(1, 0, now), false);
  assert.equal(shouldOfferBreakthrough(3, now - 60_000, now), false);
});
