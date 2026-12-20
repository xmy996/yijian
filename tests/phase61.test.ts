import test from "node:test";
import assert from "node:assert/strict";
import { clusterSignature, detectCoordinationClusters } from "../src/lib/cross-issue.ts";
import {
  buildPrecedent,
  normalizePrecedentRecord,
  precedentKey,
  precedentQuote,
  precedentScore,
  precedentTrustLabel,
} from "../src/lib/precedent.ts";
import {
  canConfirmFiling,
  isStreetTokenActive,
  streetExpiry,
  streetStats,
} from "../src/lib/street-access.ts";

const issues = [
  {
    id: "i1",
    title: "3号楼外墙维修",
    description: "外墙脱落，需搭脚手架",
    template_type: "public_repair",
    current_stage: "POSITIONING",
    budget: 50000,
  },
  {
    id: "i2",
    title: "5号楼外墙翻新",
    description: "外墙渗水",
    template_type: "public_repair",
    current_stage: "FRAMING",
    budget: 30000,
  },
  {
    id: "i3",
    title: "车位改造与充电桩",
    description: "中心广场旁空地",
    template_type: "parking",
    current_stage: "HYBRIDIZING",
    budget: 0,
  },
  {
    id: "i4",
    title: "充电桩选址",
    description: "广场东侧",
    template_type: "public_repair",
    current_stage: "POSITIONING",
    budget: 8000,
  },
  {
    id: "i5",
    title: "已结案的外墙议题",
    description: "外墙",
    template_type: "public_repair",
    current_stage: "CLOSED",
    budget: 20000,
  },
];

test("跨议题统筹：识别同一外立面与同一场地的撞车", () => {
  const clusters = detectCoordinationClusters(issues);
  const space = clusters.find((cluster) => cluster.kind === "space" && cluster.label === "楼栋外立面");
  assert.ok(space);
  assert.deepEqual([...space!.issue_ids].sort(), ["i1", "i2"]);
  assert.match(space!.suggestion, /合并一次议事|统一/);
  const plaza = clusters.find((cluster) => cluster.kind === "space" && cluster.label === "中心广场");
  assert.ok(plaza);
  assert.deepEqual([...plaza!.issue_ids].sort(), ["i3", "i4"]);
});

test("跨议题统筹：公共维修资金合并可估算节省，已结案议题不参与", () => {
  const clusters = detectCoordinationClusters(issues);
  const budget = clusters.find((cluster) => cluster.kind === "budget");
  assert.ok(budget);
  assert.equal(budget!.total_budget, 88000);
  assert.equal(budget!.estimated_saving, Math.round(88000 * 0.15));
  assert.ok(!budget!.issue_ids.includes("i5"));
  assert.match(budget!.suggestion, /15%/);
});

test("跨议题统筹：签名稳定，可用于审计去重", () => {
  const [first] = detectCoordinationClusters(issues);
  assert.equal(clusterSignature(first), clusterSignature({ ...first, issue_ids: [...first.issue_ids].reverse() }));
});

const consensusInput = {
  trigger: "consensus" as const,
  issue: { id: "i1", title: "3号楼加装电梯", description: "分摊比例争议" },
  consensus: {
    items: ["同意加装电梯", "一层不承担建设费"],
    conditions: ["先公示维修基金余额", "二层以上按楼层系数分摊"],
    minority: [{ opinion: "一层住户担心采光", reason: "给予一次性补偿" }],
  },
  pause: { reason: "分摊僵持", unresolved: ["一层补偿金额"] },
};

test("判例：共识结案自动提炼场景、卡点、妥协条件与程序要求", () => {
  const draft = buildPrecedent(consensusInput);
  assert.ok(draft);
  assert.equal(draft!.title, "判例：3号楼加装电梯");
  assert.ok(draft!.stuck_points.some((item) => item.includes("一层住户担心采光")));
  assert.ok(draft!.compromise.some((item) => item.includes("公示维修基金余额")));
  assert.ok(draft!.procedure.some((item) => item.includes("少数意见")));
  assert.match(draft!.content, /来源议题：3号楼加装电梯/);
});

test("判例：有暂停记录时标记为复会谈拢", () => {
  const draft = buildPrecedent({ ...consensusInput, trigger: "resume" });
  assert.ok(draft);
  assert.equal(draft!.trigger, "resume");
  assert.ok(draft!.procedure.some((item) => item.includes("暂停不等于失败")));
});

test("判例：红线拦截也能沉淀，并给出程序底线", () => {
  const draft = buildPrecedent({
    trigger: "redline",
    issue: { id: "i9", title: "维修基金修入户门" },
    redline: { codes: ["FUND_PRIVATE_AREA", "DOUBLE_MAJORITY"], titles: ["维修基金疑似用于非公共区域", "参与业主未达到双过半"] },
  });
  assert.ok(draft);
  assert.match(draft!.title, /红线拦截/);
  assert.ok(draft!.procedure.some((item) => item.includes("双过半")));
  assert.ok(draft!.procedure.some((item) => item.includes("2 家书面报价")));
});

test("判例：无共识也无红线时不硬造判例", () => {
  assert.equal(
    buildPrecedent({ trigger: "consensus", issue: { id: "x", title: "空议题" } }),
    null
  );
  assert.equal(
    buildPrecedent({ trigger: "redline", issue: { id: "x", title: "空议题" }, redline: { codes: [], titles: [] } }),
    null
  );
});

test("判例：小议引用必须带年份、来源与真实性状态", () => {
  const draft = buildPrecedent(consensusInput)!;
  const record = normalizePrecedentRecord(
    "p1",
    {
      ...draft,
      community_id: "sunshine_garden",
      title: draft.title,
      content: draft.content,
    },
    "2026-03-01T00:00:00.000Z",
    null
  );
  assert.ok(record);
  assert.equal(record!.status, "pending");
  const quote = precedentQuote(record!);
  assert.match(quote, /2026 年/);
  assert.match(quote, /3号楼加装电梯/);
  assert.match(quote, /要不要沿用/);
  assert.equal(precedentTrustLabel("pending"), "待核实 · 仅作参考");
  assert.equal(precedentTrustLabel("verified"), "居委会已核实");
  assert.equal(precedentScore(record!, { templateLabel: "加装电梯", text: "电梯分摊" }) > 0, true);
  assert.equal(precedentKey("consensus", "i1"), "consensus:i1");
});

test("街道办：只读令牌 72 小时过期", () => {
  const created = "2026-12-01T00:00:00.000Z";
  assert.equal(streetExpiry(created), "2026-12-04T00:00:00.000Z");
  assert.equal(isStreetTokenActive(created, new Date("2026-12-03T00:00:00.000Z").getTime()), true);
  assert.equal(isStreetTokenActive(created, new Date("2026-12-05T00:00:00.000Z").getTime()), false);
});

test("街道办：宏观统计只聚合不评价，备案只针对未备案的归档", () => {
  const stats = streetStats(
    [
      { id: "a", title: "A", current_stage: "POSITIONING" },
      { id: "b", title: "B", current_stage: "CLOSED", closure_type: "closed_with_consensus", closed_at: "2026-12-10T00:00:00.000Z" },
      { id: "c", title: "C", current_stage: "CLOSED", closure_type: "closed_without_consensus", closed_at: "2026-12-11T00:00:00.000Z" },
    ],
    [{ issue_id: "a", issue_title: "A", codes: ["DOUBLE_MAJORITY"], at: "2026-12-12T00:00:00.000Z" }],
    [
      { issue_id: "b", issue_title: "B", at: "2026-12-10T00:00:00.000Z", agrees: 30, required: 30, filed: false, filed_at: null },
      { issue_id: "c", issue_title: "C", at: "2026-12-11T00:00:00.000Z", agrees: 31, required: 30, filed: true, filed_at: "2026-12-12T00:00:00.000Z" },
    ],
    new Date("2026-12-15T00:00:00.000Z")
  );
  assert.equal(stats.active_issues, 1);
  assert.equal(stats.closed_this_month, 2);
  assert.equal(stats.consensus_rate, 50);
  assert.equal(stats.redline_blocks, 1);
  assert.equal(stats.emergency_archived, 2);
  assert.equal(stats.filings_confirmed, 1);
  assert.equal(canConfirmFiling({ filed: false }), true);
  assert.equal(canConfirmFiling({ filed: true }), false);
  assert.equal(canConfirmFiling(null), false);
});
