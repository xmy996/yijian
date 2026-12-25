import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_EXTERNAL_HOSTS,
  isSafeTarget,
  runUiAction,
  selectorForTarget,
  validateUiAction,
} from "../src/lib/ui-actions.ts";

test("navigate：站内路径放行，带查询串与锚点也可以", () => {
  for (const href of ["/", "/messages", "/messages?c=community", "/issues#lobby-public-issues", "/issue/abc-123/room"]) {
    const result = validateUiAction({ kind: "navigate", href });
    assert.equal(result.ok, true, `${href} 应放行`);
  }
});

test("navigate：外链、伪协议、换行全部拒绝", () => {
  for (const href of [
    "javascript:alert(1)",
    "//evil.com",
    "https://evil.com",
    "data:text/html,hi",
    "",
    "/messages\nnext",
    "/" + "a".repeat(400),
  ]) {
    const result = validateUiAction({ kind: "navigate", href });
    assert.equal(result.ok, false, `${href} 不应放行`);
  }
});

test("open_url：只允许白名单 https 域名", () => {
  const allowed = validateUiAction({ kind: "open_url", href: `https://${ALLOWED_EXTERNAL_HOSTS[0]}/help` });
  assert.equal(allowed.ok, true);
  for (const href of [
    "http://www.yijian.com/help",
    "https://evil.com/help",
    "https://user:pass@www.yijian.com/help",
    "javascript:alert(1)",
    "//www.yijian.com/help",
  ]) {
    assert.equal(validateUiAction({ kind: "open_url", href }).ok, false, `${href} 不应放行`);
  }
});

test("scroll_to / highlight：只接受 data-agent-target 的安全值", () => {
  for (const target of ["new-issue", "lobby-public-issues", "room-tasks", "a1"]) {
    assert.equal(isSafeTarget(target), true, `${target} 应放行`);
    assert.equal(validateUiAction({ kind: "scroll_to", target }).ok, true);
    assert.equal(validateUiAction({ kind: "highlight", target }).ok, true);
  }
  for (const target of ["", "New Issue", "new_issue", 'x"]', "a".repeat(60), "中文"]) {
    assert.equal(isSafeTarget(target), false, `${target} 不应放行`);
    assert.equal(validateUiAction({ kind: "highlight", target }).ok, false);
  }
});

test("prefill：值必填且有长度上限，target 可选但必须安全", () => {
  assert.equal(validateUiAction({ kind: "prefill", value: "电梯费怎么分摊" }).ok, true);
  assert.equal(validateUiAction({ kind: "prefill", target: "lobby-input", value: "电梯费" }).ok, true);
  assert.equal(validateUiAction({ kind: "prefill", value: "x".repeat(201) }).ok, false);
  assert.equal(validateUiAction({ kind: "prefill", value: 42 }).ok, false);
  assert.equal(validateUiAction({ kind: "prefill", target: "bad target", value: "x" }).ok, false);
});

test("未知动作与空值一律拒绝", () => {
  for (const input of [null, undefined, {}, { kind: "eval", code: "alert(1)" }, { kind: "script" }, "navigate"]) {
    assert.equal(validateUiAction(input).ok, false, `${String(input)} 不应放行`);
  }
});

test("runUiAction 按白名单派发，校验失败不触发任何执行器", () => {
  const calls: string[] = [];
  const env = {
    navigate: (href: string) => calls.push(`nav:${href}`),
    openExternal: (href: string) => calls.push(`open:${href}`),
    scrollTo: (target: string) => calls.push(`scroll:${target}`),
    highlight: (target: string) => calls.push(`hl:${target}`),
    prefill: (target: string | undefined, value: string) => calls.push(`prefill:${target}:${value}`),
  };
  assert.equal(runUiAction({ kind: "navigate", href: "/demo" }, env), true);
  assert.equal(runUiAction({ kind: "scroll_to", target: "new-issue" }, env), true);
  assert.equal(runUiAction({ kind: "highlight", target: "new-issue" }, env), true);
  assert.equal(runUiAction({ kind: "prefill", target: "lobby-input", value: "电梯费" }, env), true);
  assert.equal(runUiAction({ kind: "open_url", href: `https://${ALLOWED_EXTERNAL_HOSTS[0]}/` }, env), true);

  const before = calls.length;
  assert.equal(runUiAction({ kind: "navigate", href: "javascript:alert(1)" }, env), false);
  assert.equal(runUiAction({ kind: "eval", code: "1" }, env), false);
  assert.equal(calls.length, before, "非法动作不应触发任何执行器");

  assert.deepEqual(calls, [
    "nav:/demo",
    "scroll:new-issue",
    "hl:new-issue",
    "prefill:lobby-input:电梯费",
    `open:https://${ALLOWED_EXTERNAL_HOSTS[0]}/`,
  ]);
});

test("执行器抛错时 runUiAction 返回 false，不把异常抛给页面", () => {
  const env = {
    navigate: () => {
      throw new Error("boom");
    },
  };
  assert.equal(runUiAction({ kind: "navigate", href: "/messages" }, env), false);
});

/**
 * prefill 的浏览器执行器说明：
 * `browserUiActionEnv().prefill` 需要真实 DOM（HTMLInputElement + React onChange），
 * 本仓库的测试运行在 node:test 下、没有 jsdom，因此这里只覆盖动作校验与派发契约；
 * 执行器内部改用原生 value setter（HTMLInputElement.prototype / HTMLTextAreaElement.prototype），
 * 再派发 `input` 事件，保证受控 React 输入框能感知并更新 state。
 */
test("prefill 契约：合法值可派发，空值与非字符串被拒绝", () => {
  const calls: Array<[string | undefined, string]> = [];
  assert.equal(runUiAction({ kind: "prefill", target: "lobby-input", value: "电梯费" }, { prefill: (t, v) => calls.push([t, v]) }), true);
  assert.deepEqual(calls, [["lobby-input", "电梯费"]]);
  assert.equal(runUiAction({ kind: "prefill", target: "lobby-input", value: null }, { prefill: () => {} }), false);
});

test("selectorForTarget 只生成 data-agent-target 选择器", () => {
  assert.equal(selectorForTarget("new-issue"), '[data-agent-target="new-issue"]');
  assert.equal(selectorForTarget("lobby-public-issues"), '[data-agent-target="lobby-public-issues"]');
});

test("open_confirm：只接受安全 target，派发到独立执行器（不点确认按钮）", () => {
  const calls: string[] = [];
  const env = { openConfirm: (target: string) => calls.push(`confirm:${target}`) };
  assert.equal(validateUiAction({ kind: "open_confirm", target: "service-confirm-card" }).ok, true);
  assert.equal(validateUiAction({ kind: "open_confirm", target: "" }).ok, false);
  assert.equal(validateUiAction({ kind: "open_confirm", target: "bad target" }).ok, false);
  assert.equal(runUiAction({ kind: "open_confirm", target: "service-confirm-card" }, env), true);
  assert.equal(runUiAction({ kind: "open_confirm", target: "bad target" }, env), false);
  assert.deepEqual(calls, ["confirm:service-confirm-card"]);
});
