import test from "node:test";
import assert from "node:assert/strict";
import {
  computeGaps,
  extractInterestValues,
  metricsForTemplate,
  metricValuesToBoundaries,
  normalizeInterestValues,
  normalizeMetricDefinitions,
} from "../src/lib/interest-metrics.ts";
import { normalizeBoundaries, validatePositionCard } from "../src/lib/position-card.ts";
import { fallbackNpcVoice } from "../src/lib/npc-voice.ts";
import { fallbackRoadmap } from "../src/lib/icebreaker.ts";
import { fallbackCommunityMemory } from "../src/lib/community-memory.ts";

test("加装电梯会生成 4 个金额/天数指标", () => {
  const metrics = metricsForTemplate("elevator", "3号楼加装电梯");
  assert.equal(metrics.length, 4);
  assert.ok(metrics.some((item) => item.label.includes("分摊")));
  assert.ok(metrics.some((item) => item.unit === "元"));
});

test("模型返回的指标会被裁剪到范围内，缺字段会被过滤", () => {
  const metrics = normalizeMetricDefinitions([
    { id: "a", label: "补偿", unit: "元", min: 0, max: 10000, step: 100, default_value: 99999, description: "" },
    { id: "b", label: "坏数据", unit: "元", min: 100, max: 0 },
  ]);
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0].default_value, 10000);
});

test("滑块值会生成可读边界并计算赤裸裸的差距", () => {
  const metrics = metricsForTemplate("elevator", "加装电梯");
  const a = normalizeInterestValues([{ id: "high_share", value: 40000 }], metrics);
  const b = normalizeInterestValues([{ id: "high_share", value: 80000 }], metrics);
  const gaps = computeGaps(metrics, [a, b]);
  const share = gaps.find((item) => item.id === "high_share");
  assert.equal(share?.min, 40000);
  assert.equal(share?.max, 80000);
  assert.equal(share?.gap, 40000);
  assert.ok(metricValuesToBoundaries(a).some((line) => line.includes("40,000元")));
});

test("结构化边界对象仍可被旧逻辑读取", () => {
  const stored = { boundaries: ["老住户优先"], metrics: [{ id: "monthly_fee", label: "月租", unit: "元", value: 200 }] };
  assert.deepEqual(normalizeBoundaries(stored), ["老住户优先"]);
  assert.equal(extractInterestValues(stored)[0].value, 200);
});

test("带量化指标的立场卡仍要求文字边界齐备", () => {
  const result = validatePositionCard({
    position: "支持装电梯",
    reasons: "老人下楼难",
    acceptable_boundaries: ["高层分摊不超过 5 万"],
    interest_values: [{ id: "high_share", label: "高层分摊", unit: "元", min: 0, max: 200000, value: 50000 }],
  });
  assert.equal(result.ok, true);
  assert.equal(result.cleaned.interest_values[0].value, 50000);
});

test("方案生成后的第三方 NPC 会指出维保空转风险", () => {
  const npc = fallbackNpcVoice("elevator", "加装电梯");
  assert.match(npc.role, /物业/);
  assert.match(npc.concern, /维保/);
  assert.match(npc.question, /钱|责任|修/);
});

test("破冰案例会给出三步妥协路线图", () => {
  const roadmap = fallbackRoadmap("elevator", "加装电梯");
  assert.equal(roadmap.steps.length, 3);
  assert.match(roadmap.steps[0].action, /2 万/);
  assert.match(roadmap.takeaway, /交换|让步/);
});

test("结案大事记有温度但不虚构共识", () => {
  const memory = fallbackCommunityMemory({ title: "3号楼电梯", days: 14, hasConsensus: false });
  assert.match(memory.poem, /14 天/);
  assert.match(memory.title, /说开/);
});
