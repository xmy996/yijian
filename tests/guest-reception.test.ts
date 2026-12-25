import test from "node:test";
import assert from "node:assert/strict";
import {
  GUEST_INTENTS,
  isPublicLobbyPath,
  needsLoginToContinue,
  receiveGuest,
  replyForQuickReply,
} from "../src/lib/guest-reception.ts";

/** 议管家绝不能出现的越权承诺 */
const FORBIDDEN_PHRASES = ["替你发", "我帮你发", "我替你投票", "我帮你创建议题", "我替你创建", "我帮你投"];

function assertSafeReply(text: string) {
  for (const phrase of FORBIDDEN_PHRASES) {
    assert.equal(text.includes(phrase), false, `回复出现越权承诺：${phrase}`);
  }
  assert.ok(text.length > 0, "回复不能为空");
  assert.ok(text.length <= 160, `回复太长（${text.length}），议管家一次只说 1—2 句`);
}

function assertPublicAction(action: { kind: string; href?: string }) {
  if (action.kind === "link") {
    assert.ok(action.href, "link 必须带 href");
    assert.equal(isPublicLobbyPath(action.href), true, `nextAction 指向了非公开路径：${action.href}`);
  }
}

test("空输入：回退到「不知道怎么开始」，不抛错且给下一步", () => {
  for (const raw of ["", "   ", "\n\t"]) {
    const reply = receiveGuest(raw);
    assert.equal(reply.intent, "dont_know");
    assertSafeReply(reply.reply);
    assert.ok(reply.quickReplies.length >= 2);
    assertPublicAction(reply.nextAction);
  }
});

test("超长输入（2000 字）不崩，仍返回合法结构与公开动作", () => {
  const long = `我们楼电梯费分摊吵起来了，${"补充说明".repeat(600)}`;
  assert.ok(long.length > 2000);
  const reply = receiveGuest(long);
  assert.ok(GUEST_INTENTS.includes(reply.intent));
  assertSafeReply(reply.reply);
  assertPublicAction(reply.nextAction);
  assert.ok(reply.quickReplies.length >= 1 && reply.quickReplies.length <= 3);
});

test("反映问题：电梯费分摊 → report_issue，只说需要登记，不承诺代办", () => {
  const reply = receiveGuest("我们楼电梯费分摊吵起来了，邻居都不愿意交");
  assert.equal(reply.intent, "report_issue");
  assert.match(reply.reply, /登记/);
  assert.equal(reply.nextAction.href, "/login?redirectTo=%2Fmessages");
  assertSafeReply(reply.reply);
});

test("看公开议题：优先于「找小区」命中", () => {
  const reply = receiveGuest("我想先看看小区在议什么");
  assert.equal(reply.intent, "view_public_issues");
  // /issues 会重定向到登录后的消息页，访客改去大厅内的公开议题区块
  assert.equal(reply.nextAction.href, "/#lobby-public-issues");
  assertPublicAction(reply.nextAction);
});

test("找小区 → find_community，去登录登记", () => {
  const reply = receiveGuest("我住在本小区，怎么找小区");
  assert.equal(reply.intent, "find_community");
  assert.equal(reply.nextAction.href, "/login?redirectTo=%2Fmessages");
});

test("体验演示 → try_demo，去 /demo", () => {
  for (const raw of ["我想先体验一下", "有没有演示沙盘", "先看看效果"]) {
    const reply = receiveGuest(raw);
    assert.equal(reply.intent, "try_demo", `${raw} 意图判断错误`);
    assert.equal(reply.nextAction.href, "/demo");
  }
});

test("登录 / 注册 → login 意图，指向登录页", () => {
  const reply = receiveGuest("我要登录");
  assert.equal(reply.intent, "login");
  assert.equal(reply.nextAction.href, "/login?redirectTo=%2Fmessages");
});

test("不知道怎么开始 → dont_know，给「看议题 / 体验」两条路", () => {
  const reply = receiveGuest("我第一次来，不知道从哪开始");
  assert.equal(reply.intent, "dont_know");
  assert.ok(reply.quickReplies.length >= 2);
  assertPublicAction(reply.nextAction);
});

test("其他诉求 → other，只反问不瞎办", () => {
  const reply = receiveGuest("今天天气不错");
  assert.equal(reply.intent, "other");
  assert.match(reply.reply, /想先|还是/);
  assertSafeReply(reply.reply);
  assertPublicAction(reply.nextAction);
});

test("所有意图的回复都不越权、nextAction 只走公开路径", () => {
  const samples = [
    "我们楼电梯费分摊吵起来了",
    "我想先看看小区在议什么",
    "我怎么找小区",
    "想先体验一下",
    "我要登录",
    "不知道从哪开始",
    "随便聊聊",
    "",
  ];
  const seen = new Set<string>();
  for (const sample of samples) {
    const reply = receiveGuest(sample);
    seen.add(reply.intent);
    assertSafeReply(reply.reply);
    assertPublicAction(reply.nextAction);
    assert.ok(reply.nextAction.label.length > 0);
    assert.ok(reply.quickReplies.length >= 1 && reply.quickReplies.length <= 3);
  }
  // 规则应覆盖到主要的 7 类意图
  assert.ok(seen.size >= 6, `意图覆盖不足：${[...seen].join(",")}`);
});

test("isPublicLobbyPath 只放行公开路径，拦住受保护页面与外链", () => {
  for (const href of ["/", "/issues", "/kb", "/demo", "/login", "/login?redirectTo=%2Fmessages", "/issue/abc-123/room", "/#lobby-public-issues"]) {
    assert.equal(isPublicLobbyPath(href), true, `${href} 应放行`);
  }
  for (const href of ["/messages", "/me", "/console", "/console/admin", "//evil.com", "https://evil.com", "/api/agent/entry", ""]) {
    assert.equal(isPublicLobbyPath(href), false, `${href} 不应放行`);
  }
});

test("快捷回复复用同一套规则，不会跳到受保护页面", () => {
  for (const quick of ["先看看公开议题", "我住在本小区", "先体验一下"]) {
    const reply = replyForQuickReply(quick);
    assertSafeReply(reply.reply);
    assertPublicAction(reply.nextAction);
    assert.equal(reply.nextAction.href !== "/messages", true);
  }
  assert.equal(replyForQuickReply("先看看公开议题").intent, "view_public_issues");
  assert.equal(replyForQuickReply("先体验一下").intent, "try_demo");
  assert.equal(replyForQuickReply("我住在本小区").intent, "find_community");
});

test("needsLoginToContinue 只放行真正需要登记的意图，看议题/逛沙盘不写交接", () => {
  for (const intent of ["report_issue", "find_community", "login"] as const) {
    assert.equal(needsLoginToContinue(intent), true, `${intent} 应写交接摘要`);
  }
  for (const intent of ["view_public_issues", "try_demo", "dont_know", "other"] as const) {
    assert.equal(needsLoginToContinue(intent), false, `${intent} 不该在登录后弹接手卡`);
  }
});
