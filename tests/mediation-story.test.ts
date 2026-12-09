import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFallbackMediationStory,
  mediationStoryText,
  normalizeMediationStory,
  validateGeneratedMediationStory,
  type MediationStoryEvidence,
  type MediationStoryFacts,
} from "../src/lib/mediation-story.ts";

const facts: MediationStoryFacts = {
  issue_title: "3号楼加装电梯",
  duration_days: 6,
  participant_count: 8,
  public_message_count: 12,
  position_card_count: 4,
  pause_count: 1,
  pause_reasons: ["连续三轮无新增有效信息"],
  npc_questions: ["租户今后的维修责任写清楚了吗？"],
  compromise_options: ["各退一步：低层补偿取双方中间值"],
  consensus_items: ["按方案包 B 推进后续确认"],
  minority_opinions: ["一层居民：仍担心采光，要求施工前复核"],
  evaluation_totals: { acceptable: 5, discussable: 2, unacceptable: 0 },
  first_softening: {
    name: "李阿姨",
    text: "我愿意接受施工前再做一次采光复核。",
    at: "2026-12-01T08:00:00.000Z",
  },
  first_position: {
    name: "张师傅",
    text: "先完成费用和采光复核，再决定是否施工。",
    at: "2026-11-28T08:00:00.000Z",
  },
  public_excerpts: [],
};

const evidence: MediationStoryEvidence = {
  message_ids: ["m1"],
  position_card_ids: ["c1"],
  pause_report_ids: ["p1"],
  trade_record_ids: [],
  consensus_card_id: "cc1",
};

test("调停手记：规则版写入真实休会、公开让步、NPC 与少数意见", () => {
  const story = buildFallbackMediationStory(facts, evidence);
  const article = story.paragraphs.join("\n");
  assert.ok(article.includes("1次正式休会"));
  assert.ok(article.includes("李阿姨"));
  assert.ok(article.includes("我愿意接受施工前再做一次采光复核"));
  assert.ok(article.includes("租户今后的维修责任"));
  assert.ok(article.includes("一层居民：仍担心采光"));
  assert.equal(story.evidence.consensus_card_id, "cc1");
  assert.ok(mediationStoryText(story).includes("发布前请核对"));
});

test("调停手记：没有记录的情节不被虚构", () => {
  const sparse = { ...facts, pause_count: 0, pause_reasons: [], first_softening: null, npc_questions: [] };
  const article = buildFallbackMediationStory(sparse, evidence).paragraphs.join("\n");
  assert.ok(!article.includes("过程中留下了1次"));
  assert.ok(!article.includes("新的可能出现在"));
  assert.ok(!article.includes("方案快成形时"));
});

test("调停手记：模型新增数字或虚构引语时校验失败", () => {
  const candidate = {
    title: "把条件慢慢说开",
    paragraphs: [
      "为了3号楼加装电梯，8位相关方把各自担心的事写进立场卡，讨论不再停留在一句同意或不同意，而是开始核对费用、采光和施工影响。",
      "李阿姨说：“我愿意接受施工前再做一次采光复核。”这句公开表达让双方看到继续商量的空间，小议同时保留休会报告和缺失信息，没有替任何人作决定。",
      "最后写进谈拢卡的是按方案包 B 推进后续确认。一层居民仍担心采光，要求施工前复核，这条少数意见与共识一起留档，后续仍需相关方逐项确认。方案不是系统替居民作出的选择，执行前还要把任务、时间和责任边界逐项写清，再由相关方自己确认。", 
    ],
    closing: "分歧没有被藏起来，事情就有了继续向前的余地。",
  };
  assert.ok(validateGeneratedMediationStory(candidate, facts));
  assert.equal(validateGeneratedMediationStory({ ...candidate, title: "经过999天讨论" }, facts), null);
  const fakeQuote = [...candidate.paragraphs];
  fakeQuote[1] = fakeQuote[1].replace("我愿意接受施工前再做一次采光复核。", "我保证以后再也不反对了。");
  assert.equal(validateGeneratedMediationStory({ ...candidate, paragraphs: fakeQuote }, facts), null);
});

test("调停手记：消息载荷必须保留事实与证据结构", () => {
  const story = buildFallbackMediationStory(facts, evidence);
  const restored = normalizeMediationStory({ kind: "mediation_story", ...story });
  assert.equal(restored?.facts.pause_count, 1);
  assert.equal(restored?.evidence.pause_report_ids[0], "p1");
  assert.equal(normalizeMediationStory({ kind: "mediation_story", title: "空文" }), null);
});
