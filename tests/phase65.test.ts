import test from "node:test";
import assert from "node:assert/strict";
import { pickDutyCards } from "../src/lib/dashboard-visual.ts";

test("值班屏右侧：只挑逾期 / 静默 / 红线，按紧急顺序取前 3 条", () => {
  const cards = [
    { id: "overdue-1", agent: "fidelity", title: "逾期 8 天 · 公示维修基金", basis: "履约台账：承诺项已逾期 8 天" },
    { id: "silent-1", agent: "director", title: "「3号楼加装电梯」已安静约 96 小时", basis: "超过 72 小时无新增发言" },
    { id: "verify-1", agent: "knowledge", title: "有 2 条新判例待人工核实", basis: "2 条新判例待核实" },
    { id: "kb-1", agent: "knowledge", title: "有 3 条新知识待审核", basis: "approved=false" },
    { id: "redline-1", agent: "compliance", title: "红线拦截待核实：维修基金程序", basis: "合规判例触发红线拦截" },
    { id: "overdue-2", agent: "fidelity", title: "逾期 3 天 · 楼道照明", basis: "逾期 3 天" },
  ];
  const picked = pickDutyCards(cards, 3);
  assert.deepEqual(
    picked.map((item) => item.id),
    ["overdue-1", "silent-1", "redline-1"]
  );
  assert.equal(pickDutyCards(cards, 10).length, 4);
  assert.deepEqual(pickDutyCards([], 3), []);
});

test("值班屏右侧：无匹配卡片时返回空数组，由静默预警兜底", () => {
  const picked = pickDutyCards(
    [
      { id: "a", agent: "knowledge", title: "查依据结果", detail: "政策条文" },
      { id: "b", agent: "director", title: "谈拢卡待确认", detail: "draft" },
    ],
    3
  );
  assert.deepEqual(picked, []);
});
