import test from "node:test";
import assert from "node:assert/strict";
import { checkPublishable, normalizeBoundaries, validatePositionCard } from "../src/lib/position-card.ts";
import { translatePositionCard } from "../src/lib/agents/position-translator.ts";

test("立场卡三项缺一即校验失败，不改写未表达内容", () => {
  const result = validatePositionCard({ position: "同意加装", reasons: "", acceptable_boundaries: [] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ["reasons", "acceptable_boundaries"]);
  assert.equal(result.cleaned.reasons, "");
});

test("未确认时禁止发布（AI 不得自动发布）", () => {
  const validation = validatePositionCard({
    position: "同意加装",
    reasons: "老人出行不便",
    acceptable_boundaries: ["费用按楼层系数分摊"],
  });
  const result = checkPublishable({ status: "draft", confirmed: false, validation });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "CONFIRMATION_REQUIRED");
});

test("已确认且三项齐备时允许发布", () => {
  const validation = validatePositionCard({
    position: "同意加装",
    reasons: "老人出行不便",
    acceptable_boundaries: ["费用按楼层系数分摊"],
  });
  assert.deepEqual(checkPublishable({ status: "draft", confirmed: true, validation }), { ok: true });
});

test("边界结构只做归一化，不添加用户未表达的条件", () => {
  const boundaries = normalizeBoundaries([{ condition: "费用分摊", tolerance: "3-6 层可谈" }, ""]);
  assert.deepEqual(boundaries, ["费用分摊（可接受范围：3-6 层可谈）"]);
});

test("翻译器区分立场与边界，未表达理由时留空并提示用户补全", () => {
  const draft = translatePositionCard("我同意加装电梯。可接受的条件：费用按楼层系数分摊。");
  assert.equal(draft.position, "我同意加装电梯");
  assert.deepEqual(draft.acceptable_boundaries, ["费用按楼层系数分摊"]);
  assert.equal(draft.reasons, "");
  assert.ok(draft.missing_fields.includes("reasons"));
  assert.equal(draft.needs_user_confirmation, true);
});
