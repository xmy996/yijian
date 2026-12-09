import test from "node:test";
import assert from "node:assert/strict";
import {
  SANDBOX_DIFFICULTIES,
  SANDBOX_PERSONAS,
  buildSandboxConclusion,
  buildSandboxFallback,
  critiqueHints,
  sandboxDifficulty,
  sandboxPersona,
} from "../src/lib/sandbox.ts";

const LOW_FLOOR = SANDBOX_PERSONAS.find((item) => item.id === "low_floor")!;

test("沙盘：默认角色是低层住户，未知角色安全回落", () => {
  assert.equal(sandboxPersona(undefined).id, "low_floor");
  assert.equal(sandboxPersona("unknown").id, "low_floor");
  assert.equal(sandboxPersona("committee").id, "committee");
});

test("沙盘：只喊口号时，漏洞提示会指出缺依据、缺钱、缺影响", () => {
  const hints = critiqueHints("绝对不行，我不同意这个方案。");
  assert.equal(hints.length, 3);
  assert.ok(hints.some((item) => item.includes("法律") || item.includes("政策")));
  assert.ok(hints.some((item) => item.includes("钱")));
});

test("沙盘：要素齐全时，提示转为“留出让步空间”的建设性建议", () => {
  const hints = critiqueHints(
    "依据民法典和相关政策，费用按楼层分摊，施工期噪音由物业补偿，三个月内完成验收。"
  );
  assert.equal(hints.length, 1);
  assert.ok(hints[0].includes("让步"));
});

test("沙盘：规则版对练保持角色，不复读用户原话作结论", () => {
  const turn = buildSandboxFallback(LOW_FLOOR, "我不同意，你们不能这么干");
  assert.ok(turn.opponent_reply.includes("采光") || turn.opponent_reply.includes("施工"));
  assert.ok(turn.critique.length > 0);
  assert.ok(turn.coach_tip.length > 0);
});

test("沙盘：三种难度有明确的角色和话语逻辑", () => {
  assert.equal(SANDBOX_DIFFICULTIES.length, 3);
  assert.equal(sandboxDifficulty("unknown").id, "gentle");
  const angry = buildSandboxFallback(LOW_FLOOR, "大家互相理解一下，先通过吧", "angry");
  assert.ok(angry.opponent_reply.includes("坚决不同意"));
  assert.ok(angry.opponent_reply.includes("采光") || angry.opponent_reply.includes("施工"));
  const legal = buildSandboxFallback(LOW_FLOOR, "这是大家共同的愿望", "legal");
  assert.ok(legal.opponent_reply.includes("依据"));
  assert.ok(legal.opponent_reply.includes("程序"));
  assert.ok(legal.opponent_reply.includes("书面"));
});

test("沙盘：总结话术只重组用户说过的内容，缺失条件时留占位", () => {
  const conclusion = buildSandboxConclusion(LOW_FLOOR, [
    { role: "user", content: "我不同意现在的补偿方案。" },
    { role: "assistant", content: "那我们低层怎么办？" },
    { role: "user", content: "依据政策，费用应该按楼层分摊。" },
  ]);
  assert.ok(conclusion.suggestion.includes("费用应该按楼层分摊"));
  assert.ok(conclusion.suggestion.includes("请补一条具体条件"));
  assert.ok(conclusion.strengths.length > 0);
  assert.ok(conclusion.risks.length > 0);
});

test("沙盘：用户说过可接受条件时，总结会把它放进话术", () => {
  const conclusion = buildSandboxConclusion(LOW_FLOOR, [
    { role: "user", content: "我的底线是低层不出钱，如果你们同意，我就不反对。" },
  ]);
  assert.ok(conclusion.suggestion.includes("低层不出钱"));
});
