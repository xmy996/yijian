import test from "node:test";
import assert from "node:assert/strict";
import { buildDutyInsight } from "../src/lib/dashboard-insight.ts";
import { parseProxyUpdate } from "../src/lib/persona-proxy.ts";

test("智能洞察：无数据时不编造，明确说等待数据", () => {
  const insight = buildDutyInsight({ stats: null, buildings: [], duty: [] });
  assert.match(insight.summary, /正在读取|数据/);
  assert.match(insight.risk, /不凭空|数据/);
  assert.deepEqual(insight.evidence, []);
});

test("智能洞察：基于真实数据给出态势总结、风险预测与数据依据", () => {
  const insight = buildDutyInsight({
    stats: { active_issues: 4, silent_issues: 2, month_messages: 161 },
    buildings: [
      { label: "3号楼", status: "risk", hours_silent: 96, top_issue: { id: "i1", title: "加装电梯" } },
      { label: "5号楼", status: "warn", hours_silent: 60, top_issue: { id: "i2", title: "车位划分" } },
      { label: "1号楼", status: "active", hours_silent: 2, top_issue: { id: "i3", title: "楼道照明" } },
      { label: "2号楼", status: "idle", hours_silent: null, top_issue: null },
    ],
    duty: [
      { id: "d1", title: "逾期 8 天 · 公示维修基金" },
      { id: "d2", title: "3号楼已安静约 96 小时" },
    ],
  });
  assert.match(insight.summary, /4 个议题在推进/);
  assert.match(insight.summary, /2 个已静默超 72 小时/);
  assert.match(insight.summary, /3号楼/);
  assert.match(insight.summary, /今日最优先：逾期 8 天/);
  assert.match(insight.risk, /3号楼已静默约 96 小时/);
  assert.match(insight.risk, /加装电梯/);
  assert.match(insight.risk, /2 项待处理/);
  assert.ok(insight.evidence.includes("进行中议题 4 个"));
  assert.ok(insight.evidence.includes("静默楼栋 1 栋"));
  assert.ok(insight.evidence.includes("今日待处理 2 项"));
  assert.ok(!insight.risk.includes("%"), "风险预测不编造概率数字");
});

test("智能洞察：没有静默楼栋时风险转向转冷或待处理，不虚构异常", () => {
  const insight = buildDutyInsight({
    stats: { active_issues: 1, silent_issues: 0 },
    buildings: [
      { label: "1号楼", status: "warn", hours_silent: 55, top_issue: { id: "i1", title: "养宠公约" } },
      { label: "2号楼", status: "active", hours_silent: 1, top_issue: { id: "i2", title: "路灯维修" } },
    ],
    duty: [],
  });
  assert.match(insight.summary, /0 个已静默超 72 小时/);
  assert.match(insight.summary, /1 栋楼开始转冷/);
  assert.match(insight.summary, /今日暂无逾期或红线待处理/);
  assert.ok(!insight.risk.includes("96"));
  assert.ok(!insight.summary.includes("需要优先介入"));
  assert.match(insight.risk, /1 栋楼开始转冷/);
  assert.ok(!insight.risk.includes("已静默"));
});

test("议小伴代管：对话式更新只改明确说出的字段", () => {
  const base = {
    building: "",
    ownership: null as "owner" | "tenant" | "family" | null,
    concern_domains: ["公共维修"],
    expression_style: "facts_first",
  };
  const first = parseProxyUpdate("我住3号楼，我是租户", base);
  assert.equal(first.next.building, "3号楼");
  assert.equal(first.next.ownership, "tenant");
  assert.deepEqual(first.next.concern_domains, ["公共维修"], "没提关注领域就不动");
  assert.ok(first.changes.includes("楼栋 3号楼"));
  assert.ok(first.changes.includes("产权 租户"));

  const second = parseProxyUpdate("以后多关注停车和噪音，说话直接点", base);
  assert.equal(second.next.building, "", "没说楼栋就不改");
  assert.deepEqual(second.next.concern_domains, ["公共维修", "车位与资源", "养宠与噪音"]);
  assert.equal(second.next.expression_style, "direct");
  assert.ok(!second.changes.some((item) => item.startsWith("楼栋")));

  const none = parseProxyUpdate("今天天气不错", base);
  assert.deepEqual(none.changes, []);
  assert.deepEqual(none.next, base);
  assert.notEqual(none.next.concern_domains, base.concern_domains, "返回副本，避免污染原画像");
});
