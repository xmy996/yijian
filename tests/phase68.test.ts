import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMUNITY_JOINED_ACTION,
  COMMUNITY_JOIN_REQUEST_ACTION,
  COMMUNITY_LEFT_ACTION,
  communityRoleLabel,
  resolveCommunityMembership,
} from "../src/lib/community-membership.ts";
import {
  contextPrefix,
  crossTopicReply,
  detectCrossTopic,
  parseStoredContext,
  serializeContext,
  type CompanionContext,
  type ContextOption,
} from "../src/lib/companion-context.ts";
import { buildDirectAdvice, ownershipLabelOf } from "../src/lib/direct-advice.ts";
import { silentReminderText, summarizeSilentMembers } from "../src/lib/silent-members.ts";
import { communityColdStartActions, firstSentenceTemplates } from "../src/lib/cold-start.ts";

test("社区加入状态：自动加入/申请/审批/退出按最新事件解析", () => {
  const t1 = "2026-12-01T00:00:00.000Z";
  const t2 = "2026-12-02T00:00:00.000Z";
  assert.equal(resolveCommunityMembership([], false), "none");
  assert.equal(resolveCommunityMembership([], true), "joined", "老用户有社区足迹兼容为已加入");
  assert.equal(
    resolveCommunityMembership([{ action: COMMUNITY_JOINED_ACTION, created_at: t1 }], false),
    "joined"
  );
  assert.equal(
    resolveCommunityMembership([{ action: COMMUNITY_JOIN_REQUEST_ACTION, metadata: { status: "pending" }, created_at: t1 }], false),
    "pending"
  );
  assert.equal(
    resolveCommunityMembership(
      [
        { action: COMMUNITY_JOIN_REQUEST_ACTION, metadata: { status: "pending" }, created_at: t1 },
        { action: COMMUNITY_JOIN_REQUEST_ACTION, metadata: { status: "approved" }, created_at: t2 },
      ],
      false
    ),
    "joined"
  );
  assert.equal(
    resolveCommunityMembership(
      [
        { action: COMMUNITY_JOINED_ACTION, created_at: t1 },
        { action: COMMUNITY_LEFT_ACTION, created_at: t2 },
      ],
      true
    ),
    "none",
    "最新退出事件优先于旧加入记录"
  );
});

test("社区真实角色标签：主持人 / 物业 / 普通居民 / 租户", () => {
  assert.equal(communityRoleLabel("admin", "owner"), "主持人");
  assert.equal(communityRoleLabel("facilitator", "owner"), "物业");
  assert.equal(communityRoleLabel("resident", "tenant"), "租户");
  assert.equal(communityRoleLabel("resident", "owner"), "普通居民");
  assert.equal(communityRoleLabel(null, null), "普通居民");
});

test("议小伴上下文隔离：不同议题不混答，命中别的议题先询问是否切换", () => {
  const current: CompanionContext = { key: "issue:a", kind: "issue", id: "a", label: "关于 3 号楼加装电梯的费用分摊争议" };
  const options: ContextOption[] = [
    { key: "issue:a", kind: "issue", id: "a", label: current.label },
    { key: "issue:b", kind: "issue", id: "b", label: "关于小区停车位划分的争议" },
    { key: "community", kind: "community", id: "community", label: "社区大群" },
  ];
  assert.equal(detectCrossTopic("电梯费用怎么分摊？", current, options), null);
  const cross = detectCrossTopic("顺便问下停车位划分", current, options);
  assert.ok(cross);
  assert.equal(cross?.key, "issue:b");
  const reply = crossTopicReply(cross!, current);
  assert.match(reply, /我看到你还在讨论/);
  assert.match(reply, /要不要我先切过去/);
  assert.match(reply, /不会把两件事混在一起答/);
  // 社区大群上下文不触发跨议题拦截
  assert.equal(
    detectCrossTopic("停车位划分怎么看", { key: "community", kind: "community", id: "community", label: "社区大群" }, options),
    null
  );
});

test("议小伴上下文：序列化/恢复与回复前缀", () => {
  const ctx: CompanionContext = { key: "issue:a", kind: "issue", id: "a", label: "加装电梯" };
  assert.equal(parseStoredContext(serializeContext(ctx))?.key, "issue:a");
  assert.equal(parseStoredContext("not-json"), null);
  assert.equal(contextPrefix(ctx), "【当前上下文：加装电梯】");
  assert.equal(contextPrefix({ key: "none", kind: "none", label: "未绑定上下文" }), "【当前上下文：未绑定】");
});

test("私聊问小议：根据对方公开身份与问题给话术，不替用户发送", () => {
  const fee = buildDirectAdvice({
    peerName: "王阿姨",
    building: "3号楼",
    roleLabel: "租户",
    ownershipLabel: "租户",
    question: "怎么委婉提醒费用分摊？",
    contextLabel: "加装电梯",
  });
  assert.match(fee.text, /王阿姨/);
  assert.match(fee.text, /3号楼/);
  assert.match(fee.text, /租户/);
  assert.match(fee.text, /加装电梯/);
  assert.match(fee.text, /不急着让你表态/);
  const gentle = buildDirectAdvice({ peerName: "李先生", building: "", roleLabel: "普通居民", question: "宠物噪音" });
  assert.match(gentle.text, /不想在群里说得太硬/);
  assert.equal(ownershipLabelOf("tenant"), "租户");
  assert.equal(ownershipLabelOf(null), "");
});

test("沉默者代表：只输出人数与楼栋分布，绝不输出姓名", () => {
  const summary = summarizeSilentMembers(
    [
      { id: "u1", building: "3号楼", is_official: false },
      { id: "u2", building: "3号楼", is_official: false },
      { id: "u3", building: "5号楼", is_official: false },
      { id: "official", building: "1号楼", is_official: true },
      { id: "active", building: "3号楼", is_official: false },
    ],
    ["active"]
  );
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.buildings, [
    { building: "3号楼", count: 2 },
    { building: "5号楼", count: 1 },
  ]);
  assert.equal(summary.note, "仅统计人数，不公开点名");
  assert.ok(!JSON.stringify(summary).includes("u1"));
  assert.match(silentReminderText(3), /3 位未发声成员/);
  assert.match(silentReminderText(3), /不公开点名/);
});

test("冷启动助手：新议题给第一句模板，新社区空白给首句/公告/首议题引导", () => {
  const elevator = firstSentenceTemplates({ title: "加装电梯费用分摊", templateType: "elevator" });
  assert.equal(elevator.length, 3);
  assert.ok(elevator.every((line) => line.includes("加装电梯费用分摊")));
  assert.ok(elevator[0].includes("费用"));
  const general = firstSentenceTemplates({ title: "", templateType: null });
  assert.ok(general.length >= 3);
  assert.equal(communityColdStartActions(true, false).length, 0, "已有消息不再冷启动");
  const actions = communityColdStartActions(false, false);
  assert.equal(actions.length, 3);
  assert.ok(actions.some((item) => item.key === "first_line"));
  assert.ok(actions.some((item) => item.key === "first_issue"));
});
