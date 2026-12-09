import test from "node:test";
import assert from "node:assert/strict";
import { buildHeroMoments, isPublicResidentMessage, type HeroBundle, type HeroCard, type HeroMessage } from "../src/lib/community-heroes.ts";

const messages: HeroMessage[] = [
  {
    id: "m1",
    issue_id: "i1",
    issue_title: "加装电梯",
    sender_id: "u1",
    body: "依据预算数据，施工补偿相差20000元，我愿意各让一步，先复核采光。",
    payload: {},
    message_type: "text",
    created_at: "2026-12-01T08:00:00Z",
  },
  {
    id: "m2",
    issue_id: "i1",
    issue_title: "加装电梯",
    sender_id: "u2",
    body: "我希望把施工时间和维修责任写具体。",
    payload: {},
    message_type: "text",
    created_at: "2026-12-02T08:00:00Z",
  },
];

const cards: HeroCard[] = [
  {
    id: "c1",
    issue_id: "i1",
    issue_title: "加装电梯",
    user_id: "u1",
    position: "先复核采光再签施工确认",
    reasons: "低层担心采光",
    acceptable_boundaries: ["施工前复核采光"],
    created_at: "2026-12-01T09:00:00Z",
  },
  {
    id: "c2",
    issue_id: "i1",
    issue_title: "加装电梯",
    user_id: "u2",
    position: "三个月内完成验收",
    reasons: "高层希望尽快改善出行",
    acceptable_boundaries: ["三个月内完成验收"],
    created_at: "2026-12-02T09:00:00Z",
  },
];

const bundles: HeroBundle[] = [
  { id: "b1", issue_id: "i1", issue_title: "加装电梯", bundle_label: "方案包 B", satisfies: [{ card_id: "c2", condition: "三个月内完成验收" }] },
  { id: "b2", issue_id: "i1", issue_title: "加装电梯", bundle_label: "方案包 C", satisfies: [{ card_id: "c1", condition: "施工前复核采光" }] },
];

test("社区达人：只有 applied=true 的方案才计为实际采纳", () => {
  const adopted = buildHeroMoments({ userId: "u2", messages, cards, bundles, adoptedBundleIds: ["b1"] });
  assert.equal(adopted.adopted_contributions.length, 1);
  assert.equal(adopted.adopted_contributions[0].condition, "三个月内完成验收");
  assert.ok(adopted.tags.includes("方案促成者"));

  const notAdopted = buildHeroMoments({ userId: "u1", messages, cards, bundles, adoptedBundleIds: ["b1"] });
  assert.equal(notAdopted.adopted_contributions.length, 0);
});

test("社区达人：高光语录来自原话，标签可解释", () => {
  const moments = buildHeroMoments({ userId: "u1", messages, cards, bundles, adoptedBundleIds: [] });
  assert.ok(moments.tags.includes("退一步海阔天空"));
  assert.ok(moments.tags.includes("数据帝"));
  assert.ok(moments.highlights[0].text.includes("20000元"));
});

test("社区达人：系统消息、快速表态不计入公开发言", () => {
  assert.equal(isPublicResidentMessage({ ...messages[0], message_type: "system" }), false);
  assert.equal(isPublicResidentMessage({ ...messages[0], payload: { kind: "quick_stance" } }), false);
  assert.equal(isPublicResidentMessage(messages[0]), true);
});
