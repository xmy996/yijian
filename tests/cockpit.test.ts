import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeTopics,
  buildConsensusFunnel,
  buildEmotionHeatmap,
  timeSlotIndex,
  weekdayIndex,
} from "../src/lib/cockpit.ts";

test("话题词频：统计命中次数并给出合计占比", () => {
  const topics = analyzeTopics([
    "停车位太紧张了，晚上根本停不了车，乱停和占位都没人管",
    "楼下停车吵得很，还有噪音扰民",
    "高空抛物必须管，掉东西太危险",
  ]);
  assert.equal(topics.length, 3);
  assert.equal(topics[0].label, "停车与车位");
  const total = topics.reduce((sum, item) => sum + item.count, 0);
  assert.ok(total >= 3);
  assert.ok(topics[0].ratio > 0 && topics[0].ratio <= 100);
});

test("话题词频：没有命中时返回空数组，不编造话题", () => {
  assert.deepEqual(analyzeTopics(["今天天气不错", ""]), []);
});

test("时段与星期映射：周一为 0，深夜与晚上分桶正确", () => {
  assert.equal(weekdayIndex(new Date("2026-12-07T09:00:00")), 0); // 周一
  assert.equal(timeSlotIndex(new Date("2026-12-07T02:00:00")), 0);
  assert.equal(timeSlotIndex(new Date("2026-12-07T09:00:00")), 1);
  assert.equal(timeSlotIndex(new Date("2026-12-07T15:00:00")), 2);
  assert.equal(timeSlotIndex(new Date("2026-12-07T21:00:00")), 3);
});

test("情绪热力图：空格子为 null，有发言的格子给出健康度", () => {
  const now = new Date("2026-12-13T20:00:00");
  const heatmap = buildEmotionHeatmap(
    [
      { body: "大家商量一下，各让一步", created_at: "2026-12-13T10:00:00" },
      { body: "绝对不行，没得谈", created_at: "2026-12-13T11:00:00" },
    ],
    now
  );
  assert.equal(heatmap.cells.length, 28);
  assert.equal(heatmap.total_messages, 2);
  const empty = heatmap.cells.find((cell) => cell.messages === 0);
  assert.ok(empty);
  assert.equal(empty?.score, null);
  assert.ok(typeof heatmap.average_score === "number");
});

test("化解漏斗：按阶段序号统计到达数，结案不超过发起数", () => {
  const funnel = buildConsensusFunnel(["CLOSED", "CONSOLIDATING", "FRAMING"]);
  assert.equal(funnel[0].count, 3);
  assert.equal(funnel.at(-1)?.count, 1);
  assert.equal(funnel.at(-1)?.conversion, 50);
  assert.equal(funnel[0].ratio, 100);
  assert.equal(funnel[0].conversion, null);
});
