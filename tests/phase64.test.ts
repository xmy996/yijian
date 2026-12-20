import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRouteLog,
  makeActionCard,
  pickNextStepCard,
  sanitizeCards,
  validateActionCard,
  type ActionCard,
} from "../src/lib/agent-router.ts";
import {
  dedupeMilestonesByKind,
  previewForRoomMessage,
  sortConversations,
  type ConversationLike,
} from "../src/lib/group-stream.ts";
import { buildWechatReply, draftIssueFromWechat } from "../src/lib/wechat-embed.ts";
import { isProtectedPath } from "../src/lib/auth-routes.ts";

/* -------------------- 统一 ActionCard schema 校验 -------------------- */

test("ActionCard schema：合法卡片通过，非法卡片被过滤，写入类必须需要确认", () => {
  const nudge = makeActionCard({
    id: "n-1",
    agent: "fidelity",
    kind: "nudge",
    tone: "urgent",
    title: "逾期督办",
    detail: "测试",
    basis: "履约台账：逾期 8 天",
  });
  assert.equal(validateActionCard(nudge), true);
  assert.equal(nudge.basis, "履约台账：逾期 8 天");

  const badAgent = { ...nudge, id: "bad-agent", agent: "unknown" };
  const badKind = { ...nudge, id: "bad-kind", kind: "mystery" };
  const noTitle = { ...nudge, id: "no-title", title: "" };
  const writeWithoutConfirm: ActionCard = { ...nudge, id: "no-confirm", requires_confirmation: false };
  const badEvidence = { ...nudge, id: "bad-evidence", evidence: [{ label: "x", layer: "unknown" }] };
  const noBasis = { ...nudge, id: "optional-basis", basis: undefined };

  assert.equal(validateActionCard(badAgent), false);
  assert.equal(validateActionCard(badKind), false);
  assert.equal(validateActionCard(noTitle), false);
  assert.equal(validateActionCard(writeWithoutConfirm), false);
  assert.equal(validateActionCard(badEvidence), false);
  assert.equal(validateActionCard(noBasis), true);

  const cards = sanitizeCards([nudge, badAgent, badKind, noTitle, writeWithoutConfirm, "not-a-card", null]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].id, "n-1");
  assert.deepEqual(sanitizeCards("not-array"), []);
});

test("打扰预算：主动介入只给一张下一步卡", () => {
  const urgent = makeActionCard({
    id: "urgent",
    agent: "fidelity",
    kind: "nudge",
    tone: "urgent",
    title: "逾期",
    detail: "x",
  });
  const review = makeActionCard({
    id: "review",
    agent: "director",
    kind: "review",
    tone: "review",
    title: "待核实",
    detail: "x",
  });
  const info = makeActionCard({
    id: "info",
    agent: "xiaoyi",
    kind: "status",
    tone: "info",
    title: "动态",
    detail: "x",
  });
  const next = pickNextStepCard([info, review, urgent]);
  assert.ok(next);
  assert.equal(next!.id, "urgent");
  assert.equal(pickNextStepCard([review, info])!.id, "review");
  assert.equal(pickNextStepCard([]), null);
});

test("路由日志：包含意图、智能体、耗时、是否降级、是否人工确认、是否采纳", () => {
  const entry = buildRouteLog({
    intent: "  帮我   查一下加装电梯的政策依据  ",
    surface: "resident",
    scene: "kb_query",
    agent: "knowledge",
    elapsed_ms: 42.6,
    degraded: false,
    source: "rule",
  });
  assert.equal(entry.intent, "帮我 查一下加装电梯的政策依据");
  assert.equal(entry.agent, "knowledge");
  assert.equal(entry.elapsed_ms, 43);
  assert.equal(entry.degraded, false);
  assert.equal(entry.confirmed, false);
  assert.equal(entry.adopted, false);
  assert.equal(entry.source, "rule");

  const confirmed = buildRouteLog({
    intent: "逾期督办",
    surface: "management",
    scene: "console_overdue",
    agent: "fidelity",
    elapsed_ms: 120,
    degraded: true,
    confirmed: true,
    adopted: true,
    source: "fallback",
  });
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.adopted, true);
  assert.equal(confirmed.degraded, true);
});

/* -------------------- 统一消息工作区纯函数 -------------------- */

test("会话排序：议小伴置顶私聊 → 社区大群 → 议题群按最后消息倒序", () => {
  const list: ConversationLike[] = [
    { id: "i-old", kind: "issue", last_at: "2026-12-10T08:00:00.000Z" },
    { id: "community", kind: "community", last_at: "2026-12-11T08:00:00.000Z" },
    { id: "i-new", kind: "issue", last_at: "2026-12-19T08:00:00.000Z" },
    { id: "companion", kind: "companion", last_at: null },
    { id: "i-mid", kind: "issue", last_at: "2026-12-15T08:00:00.000Z" },
  ];
  const sorted = sortConversations(list).map((item) => item.id);
  assert.deepEqual(sorted, ["companion", "community", "i-new", "i-mid", "i-old"]);
});

test("大事记去重：同类模板只保留最新一条，其余折叠", () => {
  const items = [
    { kind: "consensus", threshold: 10, label: "十次共识" },
    { kind: "consensus", threshold: 50, label: "五十次共识" },
    { kind: "consensus", threshold: 100, label: "百次共识" },
    { kind: "task", threshold: 100, label: "百件实事" },
    { kind: "task", threshold: 500, label: "五百件实事" },
    { kind: "member", threshold: 100, label: "百人参与" },
  ];
  const result = dedupeMilestonesByKind(items);
  assert.equal(result.visible.length, 3);
  assert.deepEqual(
    result.visible.map((item) => `${item.kind}:${item.threshold}`).sort(),
    ["consensus:100", "member:100", "task:500"]
  );
  assert.equal(result.folded.length, 3);
  assert.deepEqual(
    result.folded.map((item) => `${item.kind}:${item.threshold}`).sort(),
    ["consensus:10", "consensus:50", "task:100"]
  );
  // 无重复时不应折叠任何内容
  const single = dedupeMilestonesByKind([{ kind: "consensus", threshold: 10 }]);
  assert.equal(single.visible.length, 1);
  assert.equal(single.folded.length, 0);
});

test("议题群最后一条消息摘要：特殊消息类型带可读前缀", () => {
  assert.equal(previewForRoomMessage("position_card", "我主张按楼层分摊"), "[立场卡] 我主张按楼层分摊");
  assert.equal(previewForRoomMessage("proposal_bundle", null), "[方案包] 新方案包待盲评");
  assert.equal(previewForRoomMessage("consensus_card", null), "[谈拢卡] 待逐项确认");
  assert.equal(previewForRoomMessage("text", "  大家好   我是新来的 "), "大家好 我是新来的");
  assert.equal(previewForRoomMessage("voice", null), "[语音] 语音消息");
});

/* -------------------- 社区大群内联确认卡 / 微信协议 -------------------- */

test("微信协议：@小议 发起议题推断标题与模板，确认卡走 create_issue_from_wechat", () => {
  const elevator = draftIssueFromWechat("@小议 帮我把加装电梯发成议题");
  assert.equal(elevator.template_type, "elevator");
  assert.ok(elevator.title.includes("加装电梯"));
  assert.ok(elevator.description.includes("加装电梯"));

  const parking = draftIssueFromWechat("@小议 3号楼楼下停车位总被占，发起议题");
  assert.equal(parking.template_type, "parking");

  const pet = draftIssueFromWechat("@小议 小区遛狗不牵绳，想议一议");
  assert.equal(pet.template_type, "pet");

  const unknown = draftIssueFromWechat("@小议 这件事想和大家商量一下");
  assert.equal(unknown.template_type, "behavior_norms");
  assert.ok(unknown.title.length > 0);
  assert.ok(unknown.title.length <= 40);

  assert.equal(draftIssueFromWechat("").title.length > 0, true);

  const reply = buildWechatReply(
    { channel: "group_bot", sender_name: "张阿姨", text: "@小议 帮我把加装电梯发成议题" },
    { origin: "https://yijian.example" }
  );
  assert.equal(reply.command, "suggest_issue");
  assert.ok(reply.card);
  assert.equal(reply.card!.requires_confirmation, true);
  assert.equal(reply.card!.primary?.action, "create_issue_from_wechat");
  assert.equal(reply.card!.primary?.payload?.template_type, "elevator");
  assert.ok(String(reply.card!.primary?.payload?.title ?? "").includes("加装电梯"));
  assert.ok(reply.deep_link?.startsWith("https://yijian.example/messages?new=1"));
  assert.equal(reply.next_step, "await_confirmation");

  // 抽分歧 / 拉立场 / 推共识同样停在确认卡，并指向统一消息工作区
  for (const text of ["@小议 抽一下分歧", "@小议 拉一下立场", "@小议 推一下共识"]) {
    const item = buildWechatReply({ channel: "miniprogram", text }, { origin: "https://yijian.example" });
    assert.equal(item.card!.requires_confirmation, true);
    assert.ok(item.deep_link?.startsWith("https://yijian.example/messages?"));
    assert.equal(item.next_step, "await_confirmation");
  }
});

/* -------------------- 路由守卫 -------------------- */

test("路由守卫：统一消息工作区 /messages 需要登录", () => {
  assert.equal(isProtectedPath("/messages"), true);
  assert.equal(isProtectedPath("/messages/abc"), true);
  assert.equal(isProtectedPath("/me"), true);
  assert.equal(isProtectedPath("/console"), true);
  assert.equal(isProtectedPath("/issues"), false);
});
