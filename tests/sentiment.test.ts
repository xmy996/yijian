import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeCommunitySentiment,
  countWords,
  healthScore,
  heatLevel,
  type SentimentMessage,
} from "../src/lib/sentiment.ts";

test("情感雷达：能数出妥协词与极端词的真实次数", () => {
  const counts = countWords("大家商量一下，互相理解各让一步；但绝对不行，必须按我说的来，滚。");
  assert.equal(counts.cooperation, 3);
  assert.equal(counts.extreme, 3);
  assert.equal(counts.extreme_hits["绝对不行"], 1);
  assert.equal(counts.cooperation_hits["商量"], 1);
});

test("健康度：中性为 60，合作越多越高，极端越多越低", () => {
  assert.equal(healthScore(0, 0), 60);
  assert.ok(healthScore(10, 0) > healthScore(0, 10));
  const low = healthScore(1, 10);
  assert.equal(heatLevel(low), "hot");
  assert.equal(heatLevel(healthScore(10, 0)), "calm");
  assert.ok(healthScore(100, 0) <= 100 && healthScore(0, 100) >= 0);
});

test("社区健康度：近 24 小时极端词升高时触发介入提示", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");
  const messages: SentimentMessage[] = [
    { issue_id: "i1", body: "咱们商量一下，理解彼此。", created_at: "2026-12-08T10:00:00.000Z" },
    { issue_id: "i1", body: "绝对不行，没得谈，必须听我的。", created_at: "2026-12-08T11:00:00.000Z" },
    { issue_id: "i2", body: "可以合作，各让一步。", created_at: "2026-12-08T09:00:00.000Z" },
  ];
  const result = analyzeCommunitySentiment(messages, ["i1", "i2"], now);
  assert.equal(result.extreme_recent_24h, 3);
  assert.equal(result.cooperation_total, 4);
  assert.ok(result.alert?.includes("24 小时"));
  assert.equal(result.issues[0].issue_id, "i1");
  assert.equal(result.issues[0].heat, "hot");
});

test("社区健康度：没有可用发言时给出中性基线且不误报", () => {
  const result = analyzeCommunitySentiment([], ["i1"], new Date("2026-12-08T12:00:00.000Z"));
  assert.equal(result.score, 60);
  assert.equal(result.extreme_total, 0);
  assert.equal(result.alert, null);
  assert.equal(result.issues[0].message_count, 0);
});
