import test from "node:test";
import assert from "node:assert/strict";
import type { RoomMessage } from "../src/lib/types/db.ts";
import {
  buildOptimisticMessage,
  rollbackOptimistic,
  settleOptimistic,
  tempMessageId,
} from "../src/lib/optimistic.ts";

function makeMessage(id: string, createdAt: string, body = "hi"): RoomMessage {
  return {
    id,
    issue_id: "issue-1",
    sender_id: "user-1",
    message_type: "text",
    body,
    payload: {},
    round_number: 0,
    created_at: createdAt,
  };
}

test("乐观更新：临时消息 id 带 temp- 前缀且不重复", () => {
  const first = tempMessageId();
  const second = tempMessageId();
  assert.ok(first.startsWith("temp-"));
  assert.notEqual(first, second);
});

test("乐观更新：临时消息先上屏并标记 optimistic", () => {
  const optimistic = buildOptimisticMessage({
    issueId: "issue-1",
    userId: "user-1",
    body: "我支持先补偿低层",
    messageType: "text",
  });
  assert.equal(optimistic.issue_id, "issue-1");
  assert.equal(optimistic.sender_id, "user-1");
  assert.equal(optimistic.payload.optimistic, true);
  assert.equal(optimistic.body, "我支持先补偿低层");
});

test("乐观更新：成功后原位替换为真实消息并按时间排序", () => {
  const list = [
    makeMessage("a", "2026-12-08T10:00:00.000Z"),
    makeMessage("temp-1", "2026-12-08T10:00:02.000Z"),
  ];
  const real = makeMessage("server-1", "2026-12-08T10:00:02.000Z", "我支持先补偿低层");
  const settled = settleOptimistic(list, "temp-1", real);
  assert.equal(settled.length, 2);
  assert.equal(settled.some((item) => item.id === "temp-1"), false);
  assert.equal(settled[1].id, "server-1");
});

test("乐观更新：Realtime 已先插入真实消息时不重复", () => {
  const real = makeMessage("server-1", "2026-12-08T10:00:02.000Z");
  const list = [makeMessage("temp-1", "2026-12-08T10:00:02.000Z"), real];
  const settled = settleOptimistic(list, "temp-1", real);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].id, "server-1");
});

test("乐观更新：发送失败可回滚临时消息", () => {
  const list = [makeMessage("a", "2026-12-08T10:00:00.000Z"), makeMessage("temp-1", "2026-12-08T10:00:02.000Z")];
  const rolled = rollbackOptimistic(list, "temp-1");
  assert.equal(rolled.length, 1);
  assert.equal(rolled[0].id, "a");
});
