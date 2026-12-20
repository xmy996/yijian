import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  AGENT_ORDER,
  AGENT_PROFILES,
  makeActionCard,
  routeAgent,
  routeByText,
  sortActionCards,
  cardsForAgent,
  type ActionCard,
} from "../src/lib/agent-router.ts";
import {
  detectGroupSignals,
  detectPersonalStruggle,
  shouldThrottleIntervention,
  textSimilarity,
  type BehaviorTurn,
} from "../src/lib/behavior-intel.ts";
import {
  buildWechatManifest,
  buildWechatReply,
  parseWechatCommand,
  verifyWechatSignature,
  WECHAT_CHANNELS,
  WECHAT_COMMANDS,
} from "../src/lib/wechat-embed.ts";

/* -------------------- Agent Router -------------------- */

test("Agent Router：六个智能体职责齐全，禁止能力明确", () => {
  assert.equal(AGENT_ORDER.length, 6);
  for (const id of AGENT_ORDER) {
    const profile = AGENT_PROFILES[id];
    assert.equal(profile.id, id);
    assert.ok(profile.name.length > 0);
    assert.ok(profile.mission.length > 0);
    assert.ok(profile.capabilities.length > 0);
    assert.ok(profile.forbidden.length > 0);
  }
  assert.deepEqual(AGENT_ORDER, ["xiaoyi", "companion", "director", "knowledge", "compliance", "fidelity"]);
});

test("Agent Router：场景调度到正确智能体，写入类场景必须停在确认卡", () => {
  const overdue = routeAgent("console_overdue");
  assert.equal(overdue.agent, "fidelity");
  assert.equal(overdue.requires_confirmation, true);
  assert.ok(overdue.tools.includes("tasks"));
  assert.ok(overdue.tools.includes("fidelity_ledger"));

  const kb = routeAgent("kb_query");
  assert.equal(kb.agent, "knowledge");
  assert.equal(kb.requires_confirmation, false);
  assert.ok(kb.tools.includes("kb_entries"));

  const host = routeAgent("group_hosting");
  assert.equal(host.agent, "xiaoyi");
  assert.equal(host.requires_confirmation, true);

  assert.equal(routeAgent("wechat_group").agent, "xiaoyi");
  assert.equal(routeAgent("wechat_group").requires_confirmation, true);
  assert.equal(routeAgent("compliance_check").agent, "compliance");
  assert.equal(routeAgent("position_draft").agent, "companion");
});

test("Agent Router：居民端文本路由确定性分流", () => {
  assert.equal(routeByText("帮我查一下加装电梯的政策依据").agent, "knowledge");
  assert.equal(routeByText("帮我查一下加装电梯的政策依据").scene, "kb_query");
  assert.equal(routeByText("看一个本小区的相似判例").scene, "precedent_lookup");
  assert.equal(routeByText("我的承诺履约情况怎么样？").agent, "fidelity");
  assert.equal(routeByText("双过半和合规红线怎么算").agent, "compliance");
  assert.equal(routeByText("我不知道怎么开口跟邻居说").agent, "companion");
  assert.equal(routeByText("我不知道怎么开口跟邻居说").scene, "personal_template");
  assert.equal(routeByText("群里吵起来了，帮我给个台阶").agent, "xiaoyi");
  assert.equal(routeByText("今天天气不错").scene, "personal_whisper");
});

test("Agent Router：管理端文本路由分流到对应智能体", () => {
  assert.equal(routeByText("有哪些逾期没完成的承诺？", "management").agent, "fidelity");
  assert.equal(routeByText("哪些议题静默了？", "management").scene, "console_silent");
  assert.equal(routeByText("红线合规风险要看一下", "management").agent, "compliance");
  assert.equal(routeByText("待核实的判例有哪些", "management").agent, "knowledge");
  const triage = routeByText("今天有什么要处理的", "management");
  assert.equal(triage.agent, "director");
  assert.equal(triage.scene, "console_triage");
});

test("统一行动卡片：需要确认的动作强制停在确认卡，排序按紧急程度", () => {
  const nudge = makeActionCard({
    id: "n1",
    agent: "fidelity",
    kind: "nudge",
    tone: "urgent",
    title: "逾期督办",
    detail: "测试",
  });
  assert.equal(nudge.requires_confirmation, true);
  assert.equal(nudge.confirm_label, "确认发送");

  const status = makeActionCard({
    id: "s1",
    agent: "xiaoyi",
    kind: "status",
    tone: "info",
    title: "动态",
    detail: "测试",
  });
  assert.equal(status.requires_confirmation, false);
  assert.equal(status.confirm_label, undefined);

  const explicit = makeActionCard({
    id: "c1",
    agent: "compliance",
    kind: "compliance",
    tone: "info",
    title: "只读自查",
    detail: "测试",
    requires_confirmation: false,
  });
  assert.equal(explicit.requires_confirmation, false);

  const sorted = sortActionCards([
    status,
    { ...nudge, id: "n2" },
    nudge,
    makeActionCard({ id: "r1", agent: "director", kind: "review", tone: "review", title: "待核实", detail: "x" }),
  ]);
  assert.equal(sorted[0].tone, "urgent");
  assert.equal(sorted.filter((card) => card.id === "n1").length, 1);
  assert.equal(cardsForAgent(sorted, "fidelity").length, 2);
});

/* -------------------- 行为智能 -------------------- */

const NOW = new Date("2026-12-19T12:00:00+08:00");

function turnAt(hoursAgo: number, body: string, sender = "u1", created = true): BehaviorTurn {
  return {
    sender_id: sender,
    body,
    created_at: created ? new Date(NOW.getTime() - hoursAgo * 3600000).toISOString() : null,
  };
}

test("行为智能：检测重复争论并给出小议台阶话术", () => {
  const turns: BehaviorTurn[] = [
    turnAt(5, "我觉得电梯费用不应该让一楼出，一楼又用不到", "u1"),
    turnAt(4.8, "我觉得电梯费用不应该让一楼出，一楼又用不到", "u2"),
    turnAt(4.6, "电梯费用不应该让一楼出，一楼根本用不到", "u1"),
    turnAt(4.4, "电梯费用不应该让一楼出，一楼根本用不到", "u3"),
  ];
  const result = detectGroupSignals(turns, { now: NOW, issueTitle: "加装电梯", templateType: "elevator" });
  const loop = result.nudges.find((nudge) => nudge.kind === "repeat_loop");
  assert.ok(loop, "应该检测到重复争论");
  assert.equal(loop!.agent, "xiaoyi");
  assert.equal(loop!.requires_confirmation, true);
  assert.ok(loop!.suggested_line.includes("条件"));
  assert.ok(loop!.evidence.length > 0);
  assert.ok(result.stats.repeat_pairs >= 2);
});

test("行为智能：检测情绪升级", () => {
  const turns: BehaviorTurn[] = [
    turnAt(1, "你们再这样我就闹到底，绝对不行", "u1"),
    turnAt(0.5, "少废话，没得谈", "u2"),
  ];
  const result = detectGroupSignals(turns, { now: NOW, issueTitle: "停车位分配", templateType: "parking" });
  const escalation = result.nudges.find((nudge) => nudge.kind === "emotion_escalation");
  assert.ok(escalation);
  assert.equal(escalation!.requires_confirmation, true);
  assert.match(escalation!.suggested_line, /缓一缓|别评价人/);
});

test("行为智能：检测偏题与沉默过久", () => {
  const offTopic: BehaviorTurn[] = [
    turnAt(1, "周末谁要一起团购水果，快递到门口", "u1"),
    turnAt(0.8, "最近天气不错，适合出去旅游", "u2"),
    turnAt(0.6, "大家拼单吗，外卖满减", "u3"),
  ];
  const off = detectGroupSignals(offTopic, { now: NOW, issueTitle: "加装电梯", templateType: "elevator" });
  assert.ok(off.nudges.some((nudge) => nudge.kind === "off_topic"));

  const silent: BehaviorTurn[] = [turnAt(160, "我先补充一条事实：3号楼外墙有裂缝", "u1")];
  const silence = detectGroupSignals(silent, { now: NOW, issueTitle: "外墙维修", templateType: "public_repair" });
  const longSilence = silence.nudges.find((nudge) => nudge.kind === "long_silence");
  assert.ok(longSilence);
  assert.equal(longSilence!.severity, "medium");
  assert.ok((silence.stats.hours_since_last ?? 0) >= 160);

  // 正常在讨论主题、时间也新鲜时，不应误报
  const healthy: BehaviorTurn[] = [
    turnAt(2, "电梯费用分摊比例能不能按楼层再算一下", "u1"),
    turnAt(1, "我同意，先看看其他小区的电梯案例", "u2"),
  ];
  const quiet = detectGroupSignals(healthy, { now: NOW, issueTitle: "加装电梯", templateType: "elevator" });
  assert.equal(quiet.nudges.length, 0);
});

test("行为智能：文本相似度与节流", () => {
  assert.equal(textSimilarity("费用怎么分摊", "费用怎么分摊"), 1);
  assert.ok(textSimilarity("费用怎么分摊才公平", "费用怎么分摊") > 0.5);
  assert.ok(textSimilarity("今天吃什么", "电梯费用分摊") < 0.3);
  assert.equal(shouldThrottleIntervention(0, 1000), false);
  assert.equal(shouldThrottleIntervention(1000, 2000, 5000), true);
  assert.equal(shouldThrottleIntervention(1000, 9000, 5000), false);
});

test("行为智能：议小伴私下识别犹豫 / 被怼 / 不会写，并给模板且不自动发送", () => {
  const attacked = detectPersonalStruggle("", ["你懂什么，别乱说"]);
  assert.ok(attacked);
  assert.equal(attacked!.kind, "attacked");
  assert.equal(attacked!.agent, "companion");
  assert.equal(attacked!.requires_confirmation, true);
  assert.ok(attacked!.templates.length >= 2);

  const stuck = detectPersonalStruggle("我不知道怎么写，帮我想一下");
  assert.ok(stuck);
  assert.equal(stuck!.kind, "stuck");

  const hesitating = detectPersonalStruggle("我有点犹豫，拿不准要不要表态");
  assert.ok(hesitating);
  assert.equal(hesitating!.kind, "hesitating");
  assert.ok(hesitating!.templates[0].includes("____"));

  assert.equal(detectPersonalStruggle(""), null);
  assert.equal(detectPersonalStruggle("我同意按楼层分摊费用"), null);
});

/* -------------------- 微信生态群聊嵌入协议 -------------------- */

test("微信嵌入协议：解析群内唤起命令", () => {
  assert.equal(parseWechatCommand("@小议 帮我把加装电梯发成议题"), "suggest_issue");
  assert.equal(parseWechatCommand("@小议 抽一下大家在群里吵的分歧"), "extract_divergence");
  assert.equal(parseWechatCommand("@小议 请大家亮一下底线"), "pull_positions");
  assert.equal(parseWechatCommand("@小议 推一下共识"), "push_consensus");
  assert.equal(parseWechatCommand("@小议"), "summon");
  assert.equal(parseWechatCommand(""), null);
  assert.equal(parseWechatCommand("今天楼下挺热闹"), null);
});

test("微信嵌入协议：写入动作停在确认卡，返回可跳转 deep_link", () => {
  const suggest = buildWechatReply(
    { channel: "group_bot", sender_name: "3号楼张阿姨", text: "@小议 帮我把加装电梯发成议题" },
    { origin: "https://yijian.example" }
  );
  assert.equal(suggest.command, "suggest_issue");
  assert.ok(suggest.card);
  assert.equal(suggest.card!.requires_confirmation, true);
  assert.equal(suggest.card!.kind, "wechat_handoff");
  assert.ok(suggest.deep_link?.startsWith("https://yijian.example/messages?new=1"));
  assert.equal(suggest.next_step, "await_confirmation");

  const positions = buildWechatReply({ channel: "wecom_sidebar", text: "@小议 拉一下立场" });
  assert.equal(positions.command, "pull_positions");
  assert.equal(positions.card!.requires_confirmation, true);

  const consensus = buildWechatReply({ channel: "miniprogram", text: "@小议 推一下共识" });
  assert.equal(consensus.command, "push_consensus");
  assert.equal(consensus.card!.requires_confirmation, true);
  assert.match(consensus.reply, /不会替大家宣布|不会自动生效/);

  const summon = buildWechatReply({ channel: "group_bot", text: "@小议" });
  assert.equal(summon.command, "summon");
  assert.equal(summon.card!.requires_confirmation, false);
});

test("微信嵌入协议：签名校验与协议清单", () => {
  const token = "yijian-test-token";
  const timestamp = "1797650400";
  const nonce = "nonce-123";
  const signature = createHash("sha1").update([token, timestamp, nonce].sort().join("")).digest("hex");
  assert.equal(verifyWechatSignature(token, timestamp, nonce, signature), true);
  assert.equal(verifyWechatSignature(token, timestamp, nonce, "bad-signature"), false);
  assert.equal(verifyWechatSignature(token, timestamp, "other-nonce", signature), false);

  const manifest = buildWechatManifest("https://yijian.example/");
  assert.equal(manifest.protocol, "yijian-wechat-embed");
  assert.equal(manifest.endpoint, "https://yijian.example/api/integrations/wechat");
  assert.equal(manifest.channels.length, 3);
  assert.equal(manifest.commands.length, 6);
  assert.equal(manifest.channels.length, WECHAT_CHANNELS.length);
  assert.equal(manifest.commands.length, WECHAT_COMMANDS.length);
  assert.equal(manifest.outbound_example.protocol_version.length > 0, true);
});
