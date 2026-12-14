import test from "node:test";
import assert from "node:assert/strict";
import {
  buildComplianceReport,
  complianceDigestCore,
  formatChecksum,
  sha256Hex,
  type ComplianceSource,
} from "../src/lib/compliance-trace.ts";
import {
  buildCloneDescription,
  buildPracticePack,
  maskPracticeText,
  validatePracticePack,
} from "../src/lib/practice-library.ts";
import { computePointsBalance, remainingStock } from "../src/lib/points-mall.ts";
import { computeMilestones } from "../src/lib/community-milestones.ts";

const ISSUE_ID = "11111111-1111-1111-1111-111111111111";

function completeSource(): ComplianceSource {
  return {
    issue: {
      id: ISSUE_ID,
      title: "6号楼加装电梯费用分摊",
      template_type: "public_funds",
      description: "总预算 68 万元，按楼层系数分摊。",
      created_by: "user-1",
      created_by_name: "王主任",
      current_stage: "CLOSED",
      consensus_threshold: 0.75,
      positioning_round: 2,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-02-01T00:00:00.000Z",
      closed_at: "2026-02-01T00:00:00.000Z",
      closure_type: "closed_with_consensus",
    },
    members: [
      { user_id: "user-1", display_name: "王主任", stakeholder_type: "committee", joined_at: "2026-01-01T00:00:00.000Z" },
      { user_id: "user-2", display_name: "李阿姨", stakeholder_type: "resident", joined_at: "2026-01-01T00:00:00.000Z" },
    ],
    messages: [
      {
        id: "m-1",
        sender_id: "user-1",
        sender_name: "王主任",
        message_type: "system",
        body: "定于 1 月 5 日召开议事会，请相关住户参加。",
        payload: { kind: "announcement", official: true },
        created_at: "2026-01-02T00:00:00.000Z",
      },
      {
        id: "m-2",
        sender_id: "user-2",
        sender_name: "李阿姨",
        message_type: "position_card",
        body: "反对高空作业噪音",
        payload: { quick_stance: true, stance: "oppose" },
        created_at: "2026-01-03T00:00:00.000Z",
      },
    ],
    positionCards: [
      {
        user_id: "user-2",
        display_name: "李阿姨",
        position: "一层需要采光补偿",
        round_number: 1,
        status: "published",
        created_at: "2026-01-06T00:00:00.000Z",
      },
    ],
    pauses: [
      {
        trigger_reason: "连续三轮无新增有效信息",
        reached_consensus: [],
        unresolved: [],
        missing_info: "管线迁移报价",
        minority_opinions: [],
        created_at: "2026-01-10T00:00:00.000Z",
      },
    ],
    bundles: [
      {
        id: "b-1",
        bundle_label: "高层多摊 + 一层补偿方案",
        satisfies: [],
        unmet: [],
        created_at: "2026-01-15T00:00:00.000Z",
      },
    ],
    evaluations: [
      { bundle_id: "b-1", evaluation: "acceptable", created_at: "2026-01-20T00:00:00.000Z" },
      { bundle_id: "b-1", evaluation: "discussable", created_at: "2026-01-20T00:00:00.000Z" },
    ],
    consensus: {
      status: "confirmed",
      content: {
        consensus_items: ["按方案一执行"],
        conditions: ["一层补偿 2 万元"],
        minority_opinions: [
          {
            opinion: "一层住户认为补偿仍然偏低",
            held_by: "李阿姨",
            reason_not_adopted: "本次方案包未满足该条件，作为未采纳意见完整保留",
          },
        ],
      },
      confirmed_at: "2026-01-28T00:00:00.000Z",
      created_at: "2026-01-25T00:00:00.000Z",
    },
    tasks: [
      {
        description: "联系电梯公司出具施工降噪方案",
        assignee_type: "物业",
        due_date: "2026-02-10",
        status: "pending",
        created_at: "2026-01-29T00:00:00.000Z",
      },
    ],
    offline: [
      {
        id: "o-1",
        held_at: "2026-01-26T00:00:00.000Z",
        signed_count: 12,
        photos: ["p1.jpg"],
        notes: "在门厅召开线下说明会",
        recorder_name: "王主任",
        created_at: "2026-01-26T12:00:00.000Z",
        ai_scanned: true,
      },
    ],
    auditLogs: [
      {
        action: "stage_transition",
        actor_name: "王主任",
        metadata: { from: "DRAFT", to: "FRAMING" },
        created_at: "2026-01-01T01:00:00.000Z",
      },
      {
        action: "stage_transition",
        actor_name: "王主任",
        metadata: { from: "CONSOLIDATING", to: "CLOSED", closure_type: "closed_with_consensus" },
        created_at: "2026-02-01T00:00:00.000Z",
      },
    ],
    generated_at: "2026-02-02T00:00:00.000Z",
  };
}

test("合规报告时间线按时间排序，并完整保留全部程序节点", () => {
  const report = buildComplianceReport(completeSource());
  const times = report.events.map((event) => event.at);
  assert.deepEqual(times, [...times].sort());
  for (const kind of ["issue_created", "announcement", "position", "quick_stance", "pause", "bundle", "evaluation", "consensus", "task", "offline", "closed"]) {
    assert.ok(report.events.some((event) => event.kind === kind), `缺少事件类型 ${kind}`);
  }
  assert.equal(report.consensus?.minority_opinions.length, 1);
  assert.equal(report.stats.member_count, 2);
  assert.equal(report.stats.offline_signed_count, 12);
});

test("完整留痕的结案议题，全部合规检查通过", () => {
  const report = buildComplianceReport(completeSource());
  const failed = report.checks.filter((check) => check.status !== "pass");
  assert.deepEqual(failed.map((check) => check.key), []);
});

test("摘要只依赖客观事实：生成时间变化不影响校验码", async () => {
  const first = buildComplianceReport(completeSource());
  const second = buildComplianceReport({ ...completeSource(), generated_at: "2026-03-01T00:00:00.000Z" });
  const digestA = await sha256Hex(complianceDigestCore(first));
  const digestB = await sha256Hex(complianceDigestCore(second));
  assert.equal(digestA, digestB);
  assert.match(formatChecksum(digestA), /^YJ(-[0-9A-F]{4}){4}$/);

  const tampered = completeSource();
  tampered.positionCards[0].position = "一层不需要补偿";
  const digestC = await sha256Hex(complianceDigestCore(buildComplianceReport(tampered)));
  assert.notEqual(digestA, digestC);

  const withIssuance = completeSource();
  withIssuance.auditLogs.push({
    action: "compliance_report_issued",
    actor_name: "王主任",
    metadata: { digest: digestA },
    created_at: "2026-02-03T00:00:00.000Z",
  });
  const digestD = await sha256Hex(complianceDigestCore(buildComplianceReport(withIssuance)));
  assert.equal(digestD, digestA);
});

test("案例脱敏会去掉小区名、楼栋号、门牌号与手机号", () => {
  const masked = maskPracticeText(
    "阳光花园小区6号楼3单元502室，联系人电话13812345678，拟加装电梯。",
    "阳光花园小区"
  );
  assert.match(masked, /某社区/);
  assert.match(masked, /X号楼/);
  assert.match(masked, /X单元/);
  assert.match(masked, /X室/);
  assert.doesNotMatch(masked, /13812345678/);
  assert.doesNotMatch(masked, /6号楼/);
});

test("公开实践包只包含结构，结构校验会拒绝立场与投票字段", () => {
  const source = completeSource();
  const pack = buildPracticePack({
    issue: {
      id: source.issue.id,
      title: source.issue.title,
      description: source.issue.description,
      template_type: source.issue.template_type,
      consensus_threshold: source.issue.consensus_threshold,
      positioning_round: source.issue.positioning_round,
      created_at: source.issue.created_at,
      closed_at: source.issue.closed_at,
    },
    communityName: "阳光花园小区",
    metrics: [
      { id: "high_share", label: "高层分摊上限", unit: "元", min: 0, max: 200000, step: 5000, default_value: 60000, description: "六楼可承受上限" },
    ],
    pauses: [{ trigger_reason: "连续三轮无新增信息" }],
    tasks: [{ description: "联系电梯公司" }],
    consensus: { content: source.consensus!.content },
    stageTransitions: [
      { from: "DRAFT", to: "FRAMING" },
      { from: "PAUSED", to: "POSITIONING" },
      { from: "CONSOLIDATING", to: "CLOSED" },
    ],
    memberCount: 12,
  });

  const serialized = JSON.stringify(pack);
  assert.doesNotMatch(serialized, /position_cards|agreeing_parties|意见仍然偏低/);
  assert.equal(validatePracticePack(pack).ok, true);

  const invalid = validatePracticePack({ ...pack, position_cards: [{ position: "同意" }] });
  assert.equal(invalid.ok, false);

  const description = buildCloneDescription(pack, pack.community_label);
  assert.match(description, /跨社区复刻/);
  assert.match(description, /不包含原案例的立场卡、投票结果或共识结论/);
  assert.match(description, /必须按本小区实际重新谈/);
});

test("没有逐阶段审计记录时，复刻包仍提供标准四阶玩法", () => {
  const source = completeSource();
  const pack = buildPracticePack({
    issue: {
      id: source.issue.id,
      title: source.issue.title,
      description: source.issue.description,
      template_type: source.issue.template_type,
      consensus_threshold: source.issue.consensus_threshold,
      positioning_round: source.issue.positioning_round,
      created_at: source.issue.created_at,
      closed_at: source.issue.closed_at,
    },
    communityName: "阳光花园小区",
    metrics: [],
    pauses: [],
    tasks: [],
    consensus: null,
    stageTransitions: [],
    memberCount: 8,
  });
  assert.deepEqual(
    pack.stage_playbook.map((item) => item.stage),
    ["FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING"]
  );
  assert.ok(pack.stage_playbook.every((item) => item.tip.length > 0));
});

test("极简表决结案时，以完整票型替代立场卡与盲评检查", () => {
  const source: ComplianceSource = {
    ...completeSource(),
    issue: { ...completeSource().issue, template_type: "quick_poll" },
    positionCards: [],
    pauses: [],
    bundles: [],
    evaluations: [],
    consensus: null,
    tasks: [],
    offline: [],
    messages: [
      {
        id: "m-1",
        sender_id: "user-1",
        sender_name: "王主任",
        message_type: "system",
        body: "关于充电桩选址的表决",
        payload: { kind: "announcement", official: true },
        created_at: "2026-01-02T00:00:00.000Z",
      },
      {
        id: "m-2",
        sender_id: "user-1",
        sender_name: "王主任",
        message_type: "text",
        body: "东门车棚",
        payload: { kind: "poll_vote", option_index: 0 },
        created_at: "2026-01-03T00:00:00.000Z",
      },
      {
        id: "m-3",
        sender_id: "user-2",
        sender_name: "李阿姨",
        message_type: "text",
        body: "西门空地",
        payload: { kind: "poll_vote", option_index: 1 },
        created_at: "2026-01-03T01:00:00.000Z",
      },
    ],
  };
  const report = buildComplianceReport(source);
  const status = new Map(report.checks.map((check) => [check.key, check.status]));
  assert.equal(status.get("stance"), "pass");
  assert.equal(status.get("bundle"), "pass");
  assert.equal(status.get("minority"), "pass");
  assert.equal(status.get("confirmation"), "pass");
  assert.equal(report.stats.poll_vote_count, 2);
  assert.ok(report.events.some((event) => event.label === "表决票型汇总"));
  assert.ok(report.evidence.some((item) => item.key === "poll"));
});

test("积分余额扣减有效兑换，取消的兑换自动退回", () => {
  assert.equal(
    computePointsBalance(100, [
      { cost: 30, status: "pending" },
      { cost: 20, status: "verified" },
      { cost: 40, status: "cancelled" },
    ]),
    50
  );
  assert.equal(computePointsBalance(10, [{ cost: 50, status: "pending" }]), 0);
  assert.equal(
    remainingStock(
      5,
      [
        { reward_id: "r-1", status: "pending" },
        { reward_id: "r-1", status: "cancelled" },
        { reward_id: "r-2", status: "verified" },
      ],
      "r-1"
    ),
    4
  );
});

test("里程碑只按真实数字触发，未达标时不生成叙事诗", () => {
  const empty = computeMilestones({
    community_name: "阳光花园小区",
    consensus_closed: 3,
    disputes_resolved: 1,
    tasks_completed: 5,
    active_members: 8,
  });
  assert.equal(empty.reached.length, 0);
  assert.equal(empty.poem, null);
  assert.equal(empty.next?.threshold, 10);

  const reached = computeMilestones({
    community_name: "阳光花园小区",
    consensus_closed: 100,
    disputes_resolved: 12,
    tasks_completed: 130,
    active_members: 120,
  });
  assert.ok(reached.reached.some((item) => item.threshold === 100));
  assert.ok(reached.poem);
  assert.match(reached.poem!.body, /100 件事/);
  assert.match(reached.poem!.body, /130 件/);
  assert.doesNotMatch(reached.poem!.body, /电梯|停车位/);
});
