import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDissentMemo,
  hasReachedReconsiderThreshold,
  isReconsiderWindowOpen,
  reconsiderDeadline,
  requiredReconsiderVotes,
} from "../src/lib/dissent.ts";

test("复议：20% 门槛向上取整且至少 1 人", () => {
  assert.equal(requiredReconsiderVotes(10), 2);
  assert.equal(requiredReconsiderVotes(11), 3);
  assert.equal(requiredReconsiderVotes(3), 1);
  assert.equal(requiredReconsiderVotes(0), 1);
});

test("复议：7 天窗口内可发起，过期关闭", () => {
  const closedAt = "2026-12-01T00:00:00.000Z";
  assert.equal(isReconsiderWindowOpen(closedAt, new Date("2026-12-07T00:00:00.000Z")), true);
  assert.equal(isReconsiderWindowOpen(closedAt, new Date("2026-12-09T00:00:00.000Z")), false);
  assert.equal(isReconsiderWindowOpen(null), false);
  assert.ok(reconsiderDeadline(closedAt));
});

test("复议：联署数达到门槛才触发", () => {
  assert.equal(hasReachedReconsiderThreshold(1, 10), false);
  assert.equal(hasReachedReconsiderThreshold(2, 10), true);
  assert.equal(hasReachedReconsiderThreshold(3, 10), true);
});

test("异议备忘录：完整记录明确反对者与未采纳少数意见", () => {
  const memo = buildDissentMemo({
    issue: {
      title: "3 号楼加装电梯",
      current_stage: "CLOSED",
      closure_type: "closed_with_consensus",
      closed_at: "2026-12-01T00:00:00.000Z",
    },
    evaluations: [
      { user_id: "u1", evaluation: "unacceptable", reason: "施工噪音无法接受" },
      { user_id: "u2", evaluation: "acceptable", reason: null },
    ],
    minority: [
      { opinion: "低层不应分摊费用", held_by: "1 楼住户", reason_not_adopted: "按楼层系数分摊更公平" },
    ],
    participantCount: 10,
    now: new Date("2026-12-02T00:00:00.000Z"),
  });
  assert.ok(memo.title.includes("异议保护备忘录"));
  assert.equal(memo.dissenters.length, 1);
  assert.equal(memo.dissenters[0].reason, "施工噪音无法接受");
  assert.equal(memo.minority.length, 1);
  assert.equal(memo.reconsideration.required_votes, 2);
  assert.equal(memo.reconsideration.open, true);
  assert.ok(memo.protection_points.some((item) => item.includes("不删除")));
  assert.ok(memo.summary.includes("1 位"));
});

test("异议备忘录：没有反对票也如实说明，不虚构冲突", () => {
  const memo = buildDissentMemo({
    issue: {
      title: "小区公约",
      current_stage: "CLOSED",
      closure_type: "closed_with_consensus",
      closed_at: "2026-12-01T00:00:00.000Z",
    },
    evaluations: [],
    minority: [],
    participantCount: 4,
    now: new Date("2026-12-02T00:00:00.000Z"),
  });
  assert.equal(memo.dissenters.length, 0);
  assert.ok(memo.summary.includes("未发现明确反对意见"));
  assert.equal(memo.reconsideration.required_votes, 1);
});
