import test from "node:test";
import assert from "node:assert/strict";
import {
  ISSUE_STAGES,
  STAGE_TRANSITIONS,
  allowedTransitions,
  canTransition,
  canResumeTo,
  closureTypeRequired,
} from "../src/lib/stage-machine.ts";

test("转换矩阵只使用已定义阶段，且不存在重复转换", () => {
  const seen = new Set<string>();
  for (const t of STAGE_TRANSITIONS) {
    assert.ok(ISSUE_STAGES.includes(t.from), `未知起始阶段 ${t.from}`);
    assert.ok(ISSUE_STAGES.includes(t.to), `未知目标阶段 ${t.to}`);
    const key = `${t.from}->${t.to}`;
    assert.ok(!seen.has(key), `重复转换 ${key}`);
    seen.add(key);
  }
});

test("CLOSED 是终态", () => {
  assert.equal(allowedTransitions("CLOSED").length, 0);
  assert.equal(canTransition("CLOSED", "FRAMING"), false);
});

test("DRAFT 不能跳过 FRAMING", () => {
  assert.equal(canTransition("DRAFT", "FRAMING"), true);
  assert.equal(canTransition("DRAFT", "POSITIONING"), false);
});

test("PAUSED 只能恢复到进入冻结前的阶段", () => {
  assert.equal(canResumeTo("POSITIONING", "POSITIONING"), true);
  assert.equal(canResumeTo("POSITIONING", "CONSOLIDATING"), false);
  assert.equal(canResumeTo(null, "FRAMING"), false);
});

test("CLOSED 必须声明结案类型，且两种结案类型均存在", () => {
  assert.equal(closureTypeRequired("CLOSED"), true);
  assert.equal(closureTypeRequired("CONSOLIDATING"), false);
  const closeKinds = STAGE_TRANSITIONS.filter((t) => t.to === "CLOSED" && t.kind === "close");
  assert.ok(closeKinds.length >= 2, "至少应支持正常结案与报告后结案两条路径");
});

test("PAUSED_REPORT 不可回到 FRAMING", () => {
  assert.equal(canTransition("PAUSED_REPORT", "FRAMING"), false);
  assert.equal(canTransition("PAUSED_REPORT", "POSITIONING"), true);
  assert.equal(canTransition("PAUSED_REPORT", "HYBRIDIZING"), true);
});
