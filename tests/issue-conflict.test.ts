import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectConflicts,
  extractLocationTags,
  filterOngoing,
  type ConflictOngoingIssue,
} from "../src/lib/issue-conflict.ts";

describe("issue-conflict", () => {
  it("extractLocationTags 命中场地关键词并去重", () => {
    assert.deepEqual(extractLocationTags("加装电梯，占用电梯井"), ["电梯井/电梯位"]);
    assert.deepEqual(extractLocationTags("在大门附近建电动车棚"), [
      "电动车棚用地",
      "小区大门/出入口",
    ]);
    assert.deepEqual(extractLocationTags("纯文本讨论"), []);
  });

  it("无在议议题时无冲突，allocated 为 0", () => {
    const result = detectConflicts({ title: "修路灯", description: "", budget: 1000 }, [], 50000);
    assert.equal(result.conflicts.length, 0);
    assert.equal(result.allocated, 0);
    assert.equal(result.budget_exceeded, false);
  });

  it("场地重叠时产出空间冲突理由", () => {
    const ongoing: ConflictOngoingIssue[] = [
      { id: "b", title: "电动车棚建设", description: "占用南门空地", current_stage: "POSITIONING" },
    ];
    const result = detectConflicts(
      { title: "南门再建一排电动车棚", description: "与现有车棚共用场地", budget: undefined },
      ongoing,
      null
    );
    assert.equal(result.conflicts.length, 1);
    assert.equal(result.conflicts[0].title, "电动车棚建设");
    assert.ok(result.conflicts[0].reasons.some((r) => r.includes("同一空间")));
  });

  it("公共预算超支时产出预算冲突理由", () => {
    const ongoing: ConflictOngoingIssue[] = [
      { id: "a", title: "修小区大门", current_stage: "FRAMING", budget: 80000 },
    ];
    const result = detectConflicts(
      { title: "建电动车棚", description: "", budget: 50000 },
      ongoing,
      100000
    );
    assert.equal(result.budget_exceeded, true);
    assert.equal(result.allocated, 80000);
    assert.ok(result.conflicts[0].reasons.some((r) => r.includes("公共预算")));
    assert.ok(result.pool_warning?.includes("超出本社区公共预算额度"));
  });

  it("未配置资源池总额时不判定预算超支", () => {
    const ongoing: ConflictOngoingIssue[] = [
      { id: "a", title: "修大门", current_stage: "FRAMING", budget: 80000 },
    ];
    const result = detectConflicts({ title: "建车棚", description: "", budget: 50000 }, ongoing, null);
    assert.equal(result.budget_exceeded, false);
    assert.equal(result.pool_total, null);
  });

  it("已结案议题不计入 ongoing，不占用资源", () => {
    const ongoing: ConflictOngoingIssue[] = [
      { id: "a", title: "旧议题", current_stage: "CLOSED", budget: 90000 },
      { id: "b", title: "进行中", current_stage: "POSITIONING", budget: 10000 },
    ];
    assert.equal(filterOngoing(ongoing).length, 1);
    const result = detectConflicts({ title: "新议题", description: "", budget: 5000 }, ongoing, 20000);
    assert.equal(result.allocated, 10000);
    assert.equal(result.budget_exceeded, false);
  });

  it("预算超支但无议题占用预算时，只给池级提示不给议题贴标签", () => {
    const ongoing: ConflictOngoingIssue[] = [
      { id: "a", title: "文明养宠公约", description: "行为规范讨论", current_stage: "FRAMING" },
    ];
    const result = detectConflicts({ title: "楼栋粉刷", description: "", budget: 60000 }, ongoing, 50000);
    assert.equal(result.budget_exceeded, true);
    assert.equal(result.conflicts.length, 0);
    assert.ok(result.pool_warning?.includes("60000"));
  });

  it("不重叠且不超支时无冲突", () => {
    const ongoing: ConflictOngoingIssue[] = [
      { id: "a", title: "楼顶防水", description: "屋面", current_stage: "FRAMING", budget: 20000 },
    ];
    const result = detectConflicts(
      { title: "儿童游乐设施", description: "中心广场", budget: 10000 },
      ongoing,
      100000
    );
    assert.equal(result.conflicts.length, 0);
  });
});
