import test from "node:test";
import assert from "node:assert/strict";
import {
  computePoolUsage,
  estimateBundleBudget,
  FULL_SCOPE_COST_FACTOR,
  type PoolIssue,
} from "../src/lib/resource-pool.ts";

test("资源池：已结案有共识计入支出，进行中计入预留，无共识不计支出", () => {
  const issues: PoolIssue[] = [
    { id: "a", title: "已达成", current_stage: "CLOSED", closure_type: "closed_with_consensus", budget: 18000 },
    { id: "b", title: "进行中", current_stage: "HYBRIDIZING", closure_type: null, budget: 20000 },
    { id: "c", title: "未达成", current_stage: "CLOSED", closure_type: "closed_without_consensus", budget: 9000 },
    { id: "d", title: "无预算", current_stage: "POSITIONING", closure_type: null, budget: 0 },
  ];
  const usage = computePoolUsage(50000, issues);
  assert.equal(usage.spent, 18000);
  assert.equal(usage.reserved, 20000);
  assert.equal(usage.available, 12000);
  assert.equal(usage.issues_with_budget, 3);
  assert.ok(usage.usage_ratio > 0 && usage.usage_ratio < 1);
});

test("资源池：总额为 0 时不除零，可用余额为 0", () => {
  const usage = computePoolUsage(0, [
    { id: "a", title: "进行中", current_stage: "FRAMING", closure_type: null, budget: 100 },
  ]);
  assert.equal(usage.usage_ratio, 0);
  assert.equal(usage.available, 0);
  assert.equal(usage.reserved, 100);
});

test("预算估算：全面方案按系数估算，会真实超出预算上限", () => {
  const full = estimateBundleBudget(50000, 3, 3);
  assert.equal(full.amount, Math.round(50000 * FULL_SCOPE_COST_FACTOR));
  assert.equal(full.over_budget, true);
  assert.ok((full.amount ?? 0) > 50000);
});

test("预算估算：部分覆盖方案按比例降低，未超预算", () => {
  const partial = estimateBundleBudget(50000, 1, 3);
  assert.equal(partial.amount, Math.round((50000 * FULL_SCOPE_COST_FACTOR) / 3));
  assert.equal(partial.over_budget, false);
});

test("预算估算：未设置预算或没有条件时返回空金额", () => {
  assert.equal(estimateBundleBudget(null, 2, 3).amount, null);
  assert.equal(estimateBundleBudget(50000, 0, 0).amount, null);
});
