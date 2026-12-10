import test from "node:test";
import assert from "node:assert/strict";
import { computeHonors, HONOR_META, type HonorInput } from "../src/lib/honors.ts";

function baseInput(overrides: Partial<HonorInput> = {}): HonorInput {
  return {
    user_id: "u1",
    display_name: "张阿姨",
    issue_titles: { "issue-a": "地面停车位轮换", "issue-b": "加装电梯分摊" },
    trades: [],
    consensus: [],
    positions: [],
    ...overrides,
  };
}

test("高光：第一次主动让步获得【破冰先锋】", () => {
  const badges = computeHonors(
    baseInput({
      trades: [
        {
          issue_id: "issue-a",
          from_user: "u1",
          concession: "接受先交半年停车费",
          exchange: "换取优先选车位",
          status: "accepted",
          created_at: "2025-04-01T00:00:00.000Z",
        },
      ],
    })
  );
  const ice = badges.find((badge) => badge.kind === "icebreaker");
  assert.ok(ice, "应有破冰先锋");
  assert.equal(ice!.label, HONOR_META.icebreaker.label);
  assert.equal(ice!.evidence[0].issue_title, "地面停车位轮换");
  assert.ok(ice!.evidence[0].excerpt.includes("接受先交半年停车费"));
  assert.ok(!badges.some((badge) => badge.kind === "compromiser"), "一次让步还不算妥协大师");
});

test("高光：两次及以上让步获得【妥协大师】", () => {
  const badges = computeHonors(
    baseInput({
      trades: [
        { issue_id: "issue-a", from_user: "u1", concession: "让出固定车位", status: "accepted" },
        { issue_id: "issue-b", from_user: "u1", concession: "多承担 5% 电梯费", status: "accepted" },
      ],
    })
  );
  const compromiser = badges.find((badge) => badge.kind === "compromiser");
  assert.ok(compromiser);
  assert.equal(compromiser!.count, 2);
  assert.equal(compromiser!.evidence.length, 2);
});

test("高光：立场被写进已生效谈拢卡获得【社区诸葛】", () => {
  const badges = computeHonors(
    baseInput({
      consensus: [
        {
          issue_id: "issue-a",
          agreeing_parties: ["张阿姨", "李叔叔"],
          status: "confirmed",
          created_at: "2025-05-01T00:00:00.000Z",
        },
      ],
      positions: [{ issue_id: "issue-a", user_id: "u1", position: "支持按月轮换车位" }],
    })
  );
  const strategist = badges.find((badge) => badge.kind === "strategist");
  assert.ok(strategist);
  assert.ok(strategist!.evidence[0].excerpt.includes("支持按月轮换车位"));
});

test("高光：草稿谈拢卡、被拒绝的交换都不发徽章", () => {
  const badges = computeHonors(
    baseInput({
      consensus: [
        { issue_id: "issue-a", agreeing_parties: ["张阿姨"], status: "draft" },
      ],
      trades: [
        { issue_id: "issue-a", from_user: "u1", concession: "让步", status: "rejected" },
      ],
    })
  );
  assert.equal(badges.length, 0);
});

test("高光：没有证据就不发徽章，绝不凭空授予", () => {
  assert.deepEqual(computeHonors(baseInput()), []);
});
