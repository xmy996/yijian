import test from "node:test";
import assert from "node:assert/strict";
import { buildFramingNodes, buildFramingSummary, validateFramingNodes } from "../src/lib/agents/framing.ts";
import { detectLoop, evaluatePauseTriggers } from "../src/lib/pause-rules.ts";
import { buildPauseReport, validatePauseReport } from "../src/lib/agents/pause-reporter.ts";
import { composeBundles, conditionKey, validateBundleDrafts } from "../src/lib/bundle.ts";
import { buildStressTest, evaluateConvergence } from "../src/lib/agents/convergence.ts";

const NODES = buildFramingNodes("elevator", "3号楼加装电梯");

test("分歧地图：合法结构通过，排序/推荐字段被拒绝", () => {
  const valid = validateFramingNodes(NODES);
  assert.equal(valid.ok, true);
  assert.equal(valid.nodes.length, 3);

  const ranked = validateFramingNodes([
    { description: "是否加装", involved_parties: ["高层"], divergence_type: "principle", priority: 1 },
  ]);
  assert.equal(ranked.ok, false);
  assert.match(ranked.errors.join("；"), /priority/);
});

test("分歧地图：规则版覆盖要不要做 / 怎么做 / 谁承担三层，摘要不排序", () => {
  const types = new Set(NODES.map((node) => node.divergence_type));
  assert.deepEqual(types, new Set(["principle", "distribution", "missing_info"]));
  const summary = buildFramingSummary(NODES);
  assert.match(summary, /原则性分歧 1 个/);
  assert.match(summary, /不代表任何一方对错/);
  assert.doesNotMatch(summary, /优先|推荐|排序/);
});

test("循环检测：连续 3 轮无新内容才判定停滞", () => {
  const repeated = detectLoop([
    { round: 1, contents: ["费用应该按楼层分摊"] },
    { round: 2, contents: ["费用应该按楼层分摊"] },
    { round: 3, contents: ["费用应该按楼层分摊"] },
    { round: 4, contents: ["费用应该按楼层分摊"] },
  ]);
  assert.equal(repeated.looped, true);
  assert.equal(repeated.repeated_rounds, 3);

  const withNewInfo = detectLoop([
    { round: 1, contents: ["费用应该按楼层分摊"] },
    { round: 2, contents: ["费用应该按楼层分摊"] },
    { round: 3, contents: ["费用应该按楼层分摊"] },
    { round: 4, contents: ["物业提供了维修基金余额"] },
  ]);
  assert.equal(withNewInfo.looped, false);

  const tooFew = detectLoop([{ round: 1, contents: ["只有一轮"] }]);
  assert.equal(tooFew.looped, false);
});

test("暂停判定：AI 建议不单独触发；手动、循环、超时由应用层触发", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const aiOnly = evaluatePauseTriggers({
    stage: "POSITIONING",
    manualRequested: false,
    rounds: [],
    now,
    aiSuggestedPause: true,
  });
  assert.equal(aiOnly.triggered, false);
  assert.equal(aiOnly.ai_suggestion_ignored, true);

  const manual = evaluatePauseTriggers({
    stage: "POSITIONING",
    manualRequested: true,
    rounds: [],
    now,
  });
  assert.equal(manual.triggered, true);
  assert.equal(manual.trigger_type, "manual_pause");

  const loop = evaluatePauseTriggers({
    stage: "POSITIONING",
    manualRequested: false,
    rounds: [1, 2, 3, 4].map((round) => ({ round, contents: ["重复说同一句话"] })),
    now,
  });
  assert.equal(loop.triggered, true);
  assert.equal(loop.trigger_type, "loop_detected");

  const timeout = evaluatePauseTriggers({
    stage: "FRAMING",
    manualRequested: false,
    rounds: [],
    missingInfo: [{ description: "维修基金余额未核实", first_seen_at: "2026-12-05T10:00:00Z" }],
    lastActivityAt: "2026-12-05T10:00:00Z",
    now,
  });
  assert.equal(timeout.triggered, true);
  assert.equal(timeout.trigger_type, "missing_info_timeout");
});

test("暂停判定：PAUSED / CLOSED 不接受新的暂停触发", () => {
  const decision = evaluatePauseTriggers({
    stage: "CLOSED",
    manualRequested: true,
    rounds: [],
    now: new Date(),
  });
  assert.equal(decision.triggered, false);
});

test("暂停报告：少数意见必须非空，结构完整才可写入", () => {
  const report = buildPauseReport({
    triggerReason: "循环停滞",
    cards: [
      { id: "c1", author_name: "李阿姨", position: "同意", boundaries: ["费用按楼层分摊", "先做一栋试点"] },
      { id: "c2", author_name: "小陈", position: "有保留", boundaries: ["费用按楼层分摊"] },
    ],
    nodes: NODES,
  });

  assert.ok(report.minority_opinions.length >= 1);
  assert.equal(report.minority_opinions[0].opinion, "先做一栋试点");
  assert.match(report.minority_opinions[0].reason_not_adopted, /尚未获得其他相关方呼应/);
  assert.equal(report.reached_consensus[0].condition, "费用按楼层分摊");

  const invalid = validatePauseReport({ trigger_reason: "循环", minority_opinions: [] });
  assert.equal(invalid.ok, false);
  assert.match(invalid.errors.join("；"), /minority_opinions/);
});

test("方案组合：至少 2 个方案包，每条条件都能追溯到立场卡原文", () => {
  const cards = [
    { id: "c1", author_name: "u1", boundaries: ["费用按楼层系数分摊", "先做一栋试点"] },
    { id: "c2", author_name: "u2", boundaries: ["费用按楼层系数分摊", "低层住户获得补偿"] },
  ];
  const composed = composeBundles({ cards, entries: [] });
  assert.equal(composed.ok, true);
  assert.ok(composed.bundles.length >= 2);

  const allowed = new Set<string>();
  for (const card of cards) {
    for (const boundary of card.boundaries) allowed.add(conditionKey(card.id, boundary));
  }
  const validation = validateBundleDrafts(composed.bundles, allowed, new Set());
  assert.equal(validation.ok, true, validation.errors.join("；"));

  for (const bundle of composed.bundles) {
    assert.ok(bundle.satisfies.length >= 1);
    for (const item of [...bundle.satisfies, ...bundle.unmet]) {
      assert.ok(allowed.has(conditionKey(item.card_id, item.condition)));
    }
  }
});

test("方案组合：条件不足时不制造空方案", () => {
  const composed = composeBundles({
    cards: [{ id: "c1", author_name: "u1", boundaries: ["唯一条件"] }],
    entries: [],
  });
  assert.equal(composed.ok, false);
  assert.match(composed.reason, /不足 2 条/);
});

test("方案包校验：凭空条件与 recommended 字段被拒绝", () => {
  const cards = [
    { id: "c1", author_name: "u1", boundaries: ["费用按楼层系数分摊", "先做一栋试点"] },
    { id: "c2", author_name: "u2", boundaries: ["费用按楼层系数分摊", "低层住户获得补偿"] },
  ];
  const composed = composeBundles({ cards, entries: [] });
  const allowed = new Set<string>();
  for (const card of cards) {
    for (const boundary of card.boundaries) allowed.add(conditionKey(card.id, boundary));
  }

  const invented = JSON.parse(JSON.stringify(composed.bundles));
  invented[0].satisfies.push({ card_id: "c1", condition: "费用全免" });
  const inventedResult = validateBundleDrafts(invented, allowed, new Set());
  assert.equal(inventedResult.ok, false);
  assert.match(inventedResult.errors.join("；"), /不存在的立场卡条件/);

  const recommended = JSON.parse(JSON.stringify(composed.bundles));
  recommended[0].recommended = true;
  const recommendedResult = validateBundleDrafts(recommended, allowed, new Set());
  assert.equal(recommendedResult.ok, false);
  assert.match(recommendedResult.errors.join("；"), /推荐/);
});

test("可收敛性标签与压力测试：只给结构与问题，不给排序和裁决", () => {
  const result = evaluateConvergence({
    nodes: NODES,
    cards: [
      { id: "c1", author_name: "李阿姨", position: "同意", boundaries: ["费用按楼层分摊", "先做一栋试点"] },
      { id: "c2", author_name: "小陈", position: "有保留", boundaries: ["费用按楼层分摊", "低层住户获得补偿"] },
    ],
  });
  assert.equal(result.summary.principle_conflict, 1);
  assert.equal(result.summary.exchangeable, 1);
  assert.equal(result.summary.info_gap, 1);
  assert.match(result.note, /不排序|不建议谁让步/);
  assert.doesNotMatch(JSON.stringify(result.signals), /recommended|priority|rank|score/);

  const stress = buildStressTest({
    card: { id: "c1", author_name: "李阿姨", position: "同意", boundaries: ["费用按楼层分摊"] },
    signals: result.signals,
  });
  assert.ok(stress.questions.length > 0);
  assert.match(stress.disclaimer, /不代表系统对错判断/);
  assert.match(stress.disclaimer, /不代表系统建议你让步/);
});
