import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProactiveCards,
  buildReply,
  greeting,
  parseIntent,
  type GovernanceBriefing,
} from "../src/lib/governance-command.ts";
import { buildRuleTranslation, buildRuleBridge } from "../src/lib/generation-translator.ts";

const briefing: GovernanceBriefing = {
  community_name: "梧桐里",
  active_issues: 5,
  dying_issues: [
    { id: "i1", title: "加装电梯", hours: 96 },
    { id: "i2", title: "停车位", hours: 80 },
  ],
  pending_kb: 2,
  pending_redemptions: 1,
  pending_reviews: 0,
  care_count: 2,
  closed_consensus: 3,
  closed_total: 4,
  month_consensus_rate: 75,
  month_messages: 128,
  pending_tasks: 2,
};

test("意图识别：关键功能都能被口语唤起", () => {
  assert.equal(parseIntent("今天有哪些议题濒死了"), "nudge");
  assert.equal(parseIntent("催办一下静默的议题"), "nudge");
  assert.equal(parseIntent("有哪些知识需要审核"), "review");
  assert.equal(parseIntent("积分兑换待核销"), "points");
  assert.equal(parseIntent("我要看交接报告"), "handover");
  assert.equal(parseIntent("打开全息大屏"), "dashboard");
  assert.equal(parseIntent("导出这个月的数据"), "export");
  assert.equal(parseIntent("关怀雷达有需要走访的人吗"), "care");
  assert.equal(parseIntent("生成年度微年鉴"), "yearbook");
  assert.equal(parseIntent("今天天气怎么样"), "help");
});

test("主动卡片：静默议题可一键催办，且保留真实议题ID", () => {
  const cards = buildProactiveCards(briefing);
  const nudge = cards.find((card) => card.id === "dying");
  assert.ok(nudge);
  assert.equal(nudge?.tone, "urgent");
  assert.equal(nudge?.primary?.action, "nudge_dying");
  assert.deepEqual(nudge?.primary?.issue_ids, ["i1", "i2"]);
  assert.match(nudge?.detail ?? "", /96/);
});

test("主动卡片：没有静默议题时不制造焦虑", () => {
  const cards = buildProactiveCards({ ...briefing, dying_issues: [] });
  assert.equal(cards.some((card) => card.id === "dying"), false);
});

test("回复：催办意图返回真实数字与行动按钮", () => {
  const reply = buildReply("nudge", briefing);
  assert.match(reply.text, /2/);
  assert.ok(reply.cards.some((card) => card.primary?.action === "nudge_dying"));
  assert.ok(reply.suggestions.length > 0);
});

test("问候语：带社区名与当天最该处理的事", () => {
  const text = greeting(briefing);
  assert.match(text, /梧桐里/);
  assert.match(text, /2/);
});

test("翻译官：把“不懂节约”翻译成怕公共资源被占，不贴标签", () => {
  const result = buildRuleTranslation("这些人就是不懂节约，把公共地方当自己家", "张大爷");
  assert.equal(result.source, "rules");
  assert.ok(result.core_need.length > 0);
  assert.match(result.avoid, /观念落后|你想多了/);
  assert.doesNotMatch(result.subtext, /自私|没素质/);
});

test("翻译官：程序敏感场景会建议先给依据", () => {
  const result = buildRuleTranslation("这事儿没公示就开始干，肯定有猫腻", "李阿姨");
  assert.match(result.core_need, /程序|公开|依据/);
  assert.ok(result.confidence === "medium" || result.confidence === "high");
});

test("公域总结：双方诉求并列，给折中建议而不是裁决", () => {
  const bridge = buildRuleBridge({
    messages: [
      { author: "张大爷", body: "装电梯要花这么多钱，我低层又用不上。" },
      { author: "小李", body: "高层老人下楼实在太难了，希望尽快装。" },
    ],
    positions: [],
  });
  assert.ok(bridge.side_a.need.length > 0);
  assert.ok(bridge.side_b.need.length > 0);
  assert.ok(bridge.compromise.length > 0);
  assert.doesNotMatch(bridge.compromise, /应该由|必须由/);
});
