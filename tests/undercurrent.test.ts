import test from "node:test";
import assert from "node:assert/strict";
import { buildUndercurrentRadar, type UndercurrentInput } from "../src/lib/undercurrent.ts";

const base: UndercurrentInput = {
  issues: [{ id: "i1", title: "加装电梯", current_stage: "CLOSED", closure_type: "closed_with_consensus" }],
  members: [
    { issue_id: "i1", user_id: "u1", display_name: "一楼王阿姨", stakeholder_type: "低层住户" },
    { issue_id: "i1", user_id: "u2", display_name: "六楼李师傅", stakeholder_type: "高层住户" },
  ],
  stances: [
    { issue_id: "i1", user_id: "u1", stance: "support", created_at: "2026-12-01T08:00:00Z" },
    { issue_id: "i1", user_id: "u1", stance: "abstain", created_at: "2026-12-02T08:00:00Z" },
    { issue_id: "i1", user_id: "u2", stance: "support", created_at: "2026-12-02T08:00:00Z" },
  ],
  notifications: [
    { id: "msg:m1", issue_id: "i1", recipient_id: "u1", created_at: "2026-12-03T08:00:00Z" },
    { id: "msg:m2", issue_id: "i1", recipient_id: "u2", created_at: "2026-12-03T08:00:00Z" },
  ],
  reads: [{ recipient_id: "u2", notification_id: "msg:m2" }],
  responses: [],
};

test("暗流雷达：弃权取最后一次表态，未读未回应按通知与回应共同判断", () => {
  const [item] = buildUndercurrentRadar(base);
  assert.equal(item.abstain_count, 1);
  assert.equal(item.abstain_rate, 50);
  assert.equal(item.unread_unanswered_count, 1);
  assert.equal(item.unread_unanswered_rate, 50);
  assert.equal(item.members[0].display_name, "一楼王阿姨");
  assert.equal(item.members[0].abstained, true);
  assert.ok(item.suggestion.includes("带点水果"));
  assert.ok(item.suggestion.includes("不急着劝服"));
  assert.ok(item.caveat.includes("不是情绪识别"));
});

test("暗流雷达：通知后公开回应可排除未读未回应，但不抹去弃权线索", () => {
  const [item] = buildUndercurrentRadar({
    ...base,
    responses: [{ issue_id: "i1", user_id: "u1", created_at: "2026-12-04T08:00:00Z" }],
  });
  assert.equal(item.unread_unanswered_count, 0);
  assert.equal(item.abstain_count, 1);
});

test("暗流雷达：已读且无弃权时不生成对人的负面标签", () => {
  const items = buildUndercurrentRadar({
    ...base,
    stances: base.stances.filter((row) => row.stance !== "abstain"),
    reads: [
      { recipient_id: "u1", notification_id: "msg:m1" },
      { recipient_id: "u2", notification_id: "msg:m2" },
    ],
  });
  assert.equal(items.length, 0);
});
