import test from "node:test";
import assert from "node:assert/strict";
import { communityName, createCustomCommunityId, isCommunityId } from "../src/lib/community.ts";
import { ANONYMOUS_NAME, anonymizeMessagePayload } from "../src/lib/privacy.ts";

test("新建社区 ID 可显示真实名称，不再回落到阳光花园", () => {
  const id = createCustomCommunityId("锦绣江南");
  assert.equal(isCommunityId(id), true);
  assert.equal(communityName(id), "锦绣江南");
  assert.equal(communityName("sunshine_garden"), "阳光花园小区");
});

test("自定义社区名称会清理长度与英文冒号", () => {
  const id = createCustomCommunityId("  幸福:家园  ");
  assert.equal(communityName(id), "幸福：家园");
  assert.equal(isCommunityId("custom:not-a-real-id"), false);
});

test("消息脱敏只替换身份字段，保留立场和少数意见", () => {
  const result = anonymizeMessagePayload({
    author_name: "张大爷",
    position: "反对",
    minority_opinions: [{ reason: "担心采光" }],
  });
  assert.equal(result.author_name, ANONYMOUS_NAME);
  assert.equal(result.display_name, ANONYMOUS_NAME);
  assert.equal(result.position, "反对");
  assert.deepEqual(result.minority_opinions, [{ reason: "担心采光" }]);
});

test("空消息载荷也能安全脱敏", () => {
  assert.equal(anonymizeMessagePayload(null).sender_name, ANONYMOUS_NAME);
  assert.equal(anonymizeMessagePayload([]).author_name, ANONYMOUS_NAME);
});
