import test from "node:test";
import assert from "node:assert/strict";
import { checkMessagePolicy } from "../src/lib/message-policy.ts";

const base = { stage: "POSITIONING" as const, role: "resident" as const };

test("成员在 POSITIONING 阶段可发送文本消息", () => {
  const result = checkMessagePolicy({ ...base, messageType: "text", isMember: true, isHost: false });
  assert.deepEqual(result, { ok: true });
});

test("非成员发送消息被拒绝", () => {
  const result = checkMessagePolicy({ ...base, messageType: "text", isMember: false, isHost: false });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "NOT_ISSUE_MEMBER");
    assert.equal(result.status, 403);
  }
});

test("非主持人发送 system 消息被拒绝", () => {
  const result = checkMessagePolicy({ ...base, messageType: "system", isMember: true, isHost: false });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "FORBIDDEN_SYSTEM_MESSAGE");
    assert.match(result.message, /主持人/);
  }
});

test("主持人发送 system 消息成功，包括 PAUSED 冻结期", () => {
  const result = checkMessagePolicy({
    stage: "PAUSED",
    role: "facilitator",
    messageType: "system",
    isMember: true,
    isHost: true,
  });
  assert.deepEqual(result, { ok: true });
});

test("PAUSED 冻结期普通成员发文本被拒并给出可读提示", () => {
  const result = checkMessagePolicy({
    stage: "PAUSED",
    role: "resident",
    messageType: "text",
    isMember: true,
    isHost: false,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "ISSUE_FROZEN");
    assert.match(result.message, /冻结/);
  }
});
