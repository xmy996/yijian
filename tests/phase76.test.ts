import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_BIG_GROUP_POSTS,
  DEMO_CHECKLIST,
  DEMO_COMMUNITY_ID,
  DEMO_ISSUES,
  DEMO_MEMBERS,
  DEMO_ROLES,
  DEMO_TRACE_CHAINS,
  applyDemoEvents,
  buildDemoXiaoyiReply,
  maskByokKey,
  sanitizeDemoEvent,
  validateByokKey,
  type DemoEvent,
} from "../src/lib/demo-sandbox.ts";

test("演示社区独立且不混入真实社区：5 个进行中议题覆盖不同阶段 + 1 个已结案", () => {
  assert.ok(DEMO_COMMUNITY_ID.startsWith("demo:"));
  assert.equal(DEMO_COMMUNITY_ID, "demo:cuifang");
  assert.ok(DEMO_MEMBERS.length >= 12 && DEMO_MEMBERS.length <= 15);
  for (const name of ["张大爷", "李阿姨", "小陈", "王主任", "物业王师傅", "租户小刘"]) {
    assert.ok(DEMO_MEMBERS.some((member) => member.name === name), `缺少成员 ${name}`);
  }
  assert.equal(DEMO_ISSUES.length, 6);
  const activeStages = new Set(DEMO_ISSUES.filter((issue) => issue.stage !== "CLOSED").map((issue) => issue.stage));
  assert.ok(activeStages.has("POSITIONING"));
  assert.ok(activeStages.has("HYBRIDIZING"));
  assert.ok(activeStages.has("CONSOLIDATING"));
  assert.ok(activeStages.has("EMERGENCY"));
  const closed = DEMO_ISSUES.find((issue) => issue.stage === "CLOSED");
  assert.ok(closed?.consensus_card);
  assert.ok((closed?.consensus_card?.minority.length ?? 0) > 0);
  assert.ok(closed?.consensus_card?.tasks.some((task) => task.status === "逾期"));
  assert.equal(closed?.tags.includes("履约凭证"), true);
  const elevator = DEMO_ISSUES.find((issue) => issue.title.includes("电梯"));
  assert.ok(elevator?.pause_report);
  assert.ok((elevator?.proposals?.length ?? 0) >= 2);
  assert.ok((elevator?.minority_opinions?.length ?? 0) > 0);
  const wall = DEMO_ISSUES.find((issue) => issue.title.includes("外墙"));
  assert.ok(wall?.compliance?.risk.includes("双过半"));
  const pipe = DEMO_ISSUES.find((issue) => issue.title.includes("热水"));
  assert.ok(pipe?.emergency?.filing.includes("街道备案"));
});

test("演示大群只含日常 + 公告/互助/金点子/发起议题，不出现抽分歧/拉立场/推共识", () => {
  const allowed = new Set(["公告", "邻里互助", "金点子", "内容安全提醒", "审批提醒", "议题发起"]);
  for (const post of DEMO_BIG_GROUP_POSTS) {
    assert.ok(allowed.has(post.kind), `不应出现 ${post.kind}`);
    assert.equal(post.tag, "演示");
  }
  assert.ok(DEMO_BIG_GROUP_POSTS.some((post) => post.kind === "公告"));
  assert.ok(DEMO_BIG_GROUP_POSTS.some((post) => post.kind === "邻里互助"));
  assert.ok(DEMO_BIG_GROUP_POSTS.some((post) => post.kind === "金点子"));
  assert.ok(DEMO_BIG_GROUP_POSTS.some((post) => post.body.includes("@小议")));
});

test("预置 3 条协同轨迹链路，字段齐全且标注演示记录", () => {
  assert.equal(DEMO_TRACE_CHAINS.length, 3);
  const agents = new Set<string>();
  for (const chain of DEMO_TRACE_CHAINS) {
    assert.ok(chain.steps.length >= 3);
    for (const step of chain.steps) {
      assert.equal(step.source, "演示记录");
      assert.ok(step.input && step.output && step.title);
      agents.add(step.agent);
    }
  }
  for (const agent of ["小议", "合规", "主任", "知识判例", "履约", "议小伴"]) {
    assert.ok(agents.has(agent), `缺少智能体 ${agent}`);
  }
  assert.ok(
    DEMO_TRACE_CHAINS.some((chain) => chain.title.includes("@小议发起议题") && chain.title.includes("确认卡") && chain.title.includes("知识判例"))
  );
  assert.ok(DEMO_TRACE_CHAINS.some((chain) => chain.title.includes("立场卡") && chain.title.includes("逾期催办")));
  assert.ok(DEMO_TRACE_CHAINS.some((chain) => chain.title.includes("紧急直通车") && chain.title.includes("街道备案")));
});

test("BYOK 只保留掩码，永远不回显真实密钥", () => {
  const raw = "sk-live-secret-12345678";
  const masked = maskByokKey(raw);
  assert.equal(masked, "sk-****5678");
  assert.equal(masked.includes("secret"), false);
  assert.equal(validateByokKey("short").ok, false);
  assert.equal(validateByokKey("sk-valid-key-0001").ok, true);
  assert.equal(maskByokKey(""), "");
});

test("沙箱事件清洗拒绝原始密钥字段与非法事件", () => {
  assert.equal(sanitizeDemoEvent({ kind: "hack" }), null);
  const cleaned = sanitizeDemoEvent({
    kind: "byok",
    author: "王主任",
    data: { provider: "deepseek", masked: "sk-l****5678", api_key: "sk-live-secret-12345678", password: "x" },
  });
  assert.ok(cleaned);
  assert.equal(JSON.stringify(cleaned).includes("secret"), false);
  assert.equal(JSON.stringify(cleaned).includes("api_key"), false);
  assert.equal(cleaned?.data?.masked, "sk-l****5678");
  // 没有掩码的 BYOK 事件被拒绝
  assert.equal(sanitizeDemoEvent({ kind: "byok", data: { provider: "x", masked: "raw-key" } }), null);
});

test("事件叠加：消息、@小议确认卡、创建议题、审批催办、BYOK 失败提示区分本社区/平台默认", () => {
  const events: DemoEvent[] = [
    { id: "e1", at: "t1", kind: "message", channel: "community", author: "张大爷", author_role: "居民", body: "楼道灯坏了，今晚有人一起看看吗" },
    { id: "e2", at: "t2", kind: "xiaoyi_reply", channel: "community", author: "小议", body: "收到，演示回应", action: "create_issue" },
    { id: "e3", at: "t3", kind: "confirm_card", body: "待确认" },
    { id: "e4", at: "t4", kind: "issue_created", issue_id: "demo-issue-live-1", issue_title: "楼道灯维修" },
    { id: "e5", at: "t5", kind: "approval", action: "approve", author: "王主任", body: "通过" },
    { id: "e6", at: "t6", kind: "remind", author: "王主任", body: "催办物业" },
    { id: "e7", at: "t7", kind: "byok", author: "王主任", data: { provider: "deepseek", masked: "deeps****5678" } },
    { id: "e8", at: "t8", kind: "byok_test", action: "fail" },
  ];
  const state = applyDemoEvents(events);
  assert.ok(state.big_posts.length > DEMO_BIG_GROUP_POSTS.length);
  assert.ok(state.big_posts.some((post) => post.realtime && post.body.includes("楼道灯坏了")));
  assert.ok(state.big_posts.some((post) => post.author === "小议"));
  assert.equal(state.created_issues.length, 1);
  assert.equal(state.created_issues[0].title, "楼道灯维修");
  assert.ok((state.issue_messages["demo-issue-live-1"] ?? []).length >= 1);
  assert.equal(state.approved_joins, 1);
  assert.equal(state.reminders.length, 1);
  assert.equal(state.byok.status, "本社区配置测试失败");
  assert.ok(state.byok.last_test_message.includes("本社区"));
  assert.ok(state.byok.last_test_message.includes("平台默认"));
  // 动态轨迹标明实时交互，且确认卡步骤未执行
  const confirmStep = state.traces.find((step) => step.title.includes("确认卡"));
  assert.equal(confirmStep?.needs_confirm, true);
  assert.equal(confirmStep?.executed, false);
  assert.ok(state.traces.every((step) => step.source === "实时交互 · 沙箱"));
});

test("@小议演示回应：发起议题给确认卡，查依据标明演示锚点", () => {
  const reply = buildDemoXiaoyiReply("@小议 帮我把“3号楼加装电梯费用怎么分摊”发成议题", "community");
  assert.ok(reply.confirm_issue_title?.includes("加装电梯"));
  assert.match(reply.reply, /演示沙箱/);
  const policy = buildDemoXiaoyiReply("@小议 查政策依据", "community");
  assert.match(policy.reply, /demo:\/\//);
  assert.match(policy.reply, /演示/);
});

test("导演模式跳转与预期效果清单完整", () => {
  assert.ok(DEMO_CHECKLIST.length >= 7);
  const ids = DEMO_CHECKLIST.map((item) => item.id);
  assert.ok(ids.includes("big-group-clean"));
  assert.ok(ids.includes("director-one-card"));
  assert.ok(ids.includes("xiaoyi-same-face"));
  assert.ok(ids.includes("duty-vs-report"));
  assert.ok(ids.includes("byok-failure"));
  assert.equal(DEMO_ROLES.length, 5);
  assert.deepEqual(DEMO_ROLES.map((role) => role.id), ["resident", "tenant", "property", "director", "visitor"]);
});
