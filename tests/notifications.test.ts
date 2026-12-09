import test from "node:test";
import assert from "node:assert/strict";
import { buildNotifications, isValidNotificationId } from "../src/lib/notifications.ts";

const base = {
  userId: "user-1",
  readIds: [] as string[],
  tasks: [] as Array<never>,
  reconsiderations: [] as Array<never>,
  messages: [] as Array<never>,
};

function message(id: string, kind: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    issue_id: "issue-1",
    sender_id: "user-2",
    body: "原始消息",
    payload: { kind },
    created_at: "2026-12-08T10:00:00.000Z",
    ...overrides,
  };
}

test("通知中心：方案包 / 休会 / 表决 / 公告 / 催办 都能聚合成通知", () => {
  const result = buildNotifications({
    ...base,
    messages: [
      message("m1", "proposal_bundle", { payload: { kind: "proposal_bundle", bundle_label: "方案 A" } }),
      message("m2", "pause_report", { payload: { kind: "pause_report", trigger_reason: "连续三轮无新信息" } }),
      message("m3", "poll_definition", { payload: { kind: "poll_definition", question: "是否加装电梯" } }),
      message("m4", "announcement"),
      message("m5", "nudge"),
    ] as never,
  });
  assert.equal(result.items.length, 5);
  const vote = result.items.find((item) => item.id === "msg:m3");
  assert.equal(vote?.type, "vote");
  assert.match(vote?.title ?? "", /表决/);
  const bundle = result.items.find((item) => item.id === "msg:m1");
  assert.equal(bundle?.body, "方案 A");
  assert.equal(result.unread_count, 5);
});

test("通知中心：自己发的消息不提醒自己", () => {
  const result = buildNotifications({
    ...base,
    messages: [message("m1", "proposal_bundle", { sender_id: "user-1" })] as never,
  });
  assert.equal(result.items.length, 0);
});

test("通知中心：已读集合会清掉红点，任务与复议同样聚合", () => {
  const result = buildNotifications({
    ...base,
    readIds: ["msg:m1"],
    messages: [message("m1", "proposal_bundle")] as never,
    tasks: [
      {
        id: "t1",
        issue_id: "issue-1",
        description: "公示补偿方案",
        due_date: "2026-12-20",
        status: "pending",
        created_at: "2026-12-07T10:00:00.000Z",
      },
    ] as never,
    reconsiderations: [
      { id: "r1", issue_id: "issue-1", created_at: "2026-12-06T10:00:00.000Z" },
    ] as never,
  });
  assert.equal(result.items.length, 3);
  assert.equal(result.unread_count, 2);
  assert.equal(result.items.find((item) => item.id === "msg:m1")?.unread, false);
  assert.match(result.items.find((item) => item.id === "task:t1")?.body ?? "", /公示补偿方案/);
  assert.match(result.items.find((item) => item.id === "reco:r1")?.title ?? "", /复议/);
});

test("通知中心：按时间倒序并限制条数", () => {
  const messages = Array.from({ length: 40 }, (_, index) =>
    message(`m${index}`, "announcement", {
      created_at: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
    })
  );
  const result = buildNotifications({ ...base, messages: messages as never });
  assert.equal(result.items.length, 30);
  assert.ok(result.items[0].created_at > result.items[1].created_at);
});

test("通知 id 白名单：拒绝任意字符串写入审计", () => {
  assert.equal(isValidNotificationId("msg:0f1e2d3c-4b5a-6789-abcd-ef0123456789"), true);
  assert.equal(isValidNotificationId("task:0f1e2d3c-4b5a-6789-abcd-ef0123456789"), true);
  assert.equal(isValidNotificationId("reco:0f1e2d3c-4b5a-6789-abcd-ef0123456789"), true);
  assert.equal(isValidNotificationId("drop table"), false);
  assert.equal(isValidNotificationId("msg:<script>"), false);
});
