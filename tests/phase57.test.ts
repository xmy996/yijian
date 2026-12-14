import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILDING_LABELS,
  buildingFor,
  buildingIndex,
  buildBroadcastFallback,
  normalizeBroadcast,
} from "../src/lib/dashboard-visual.ts";
import { buildNotifications, isValidNotificationId } from "../src/lib/notifications.ts";

test("楼栋映射：同一议题永远落在同一栋楼，且不会越界", () => {
  const first = buildingFor("issue-3号楼-电梯");
  const second = buildingFor("issue-3号楼-电梯");
  assert.equal(first, second);
  assert.ok(BUILDING_LABELS.includes(first));
  assert.ok(buildingIndex(first) >= 0 && buildingIndex(first) < BUILDING_LABELS.length);
});

test("播报底稿：只陈述真实数字，不编造领导到场", () => {
  const text = buildBroadcastFallback({
    communityName: "阳光花园",
    activeIssues: 3,
    todayMeetings: 2,
    todayMessages: 18,
    todayConsensus: 1,
    warmMoments: 2,
    silentIssues: 1,
  });
  assert.match(text, /阳光花园/);
  assert.match(text, /2 场议事/);
  assert.match(text, /18 条/);
  assert.match(text, /1 个议题已静默/);
  assert.doesNotMatch(text, /领导|莅临|表彰/);
});

test("播报收敛：过短、过长或空内容一律回退到底稿", () => {
  const fallback = "今日阳光花园暂无新的议事开场，议事仍在继续。";
  assert.equal(normalizeBroadcast("太短", fallback), fallback);
  assert.equal(normalizeBroadcast("啊".repeat(300), fallback), fallback);
  const good = "各位邻居好，今日阳光花园有 2 场议事进行，居民发言 18 条，还有 1 件邻里互助刚刚完成。";
  assert.equal(normalizeBroadcast({ broadcast: `**${good}**` }, fallback), good);
});

test("微心愿通知：同楼栋求助会进入私信通知，且可标记已读", () => {
  const payload = buildNotifications({
    userId: "user-1",
    messages: [],
    tasks: [],
    reconsiderations: [],
    microWishes: [
      {
        id: "11111111-1111-1111-1111-111111111111",
        title: "谁能帮我搬一下重物",
        author_name: "张大爷",
        helper_name: null,
        created_at: "2026-12-14T03:00:00.000Z",
      },
    ],
    readIds: [],
  });
  assert.equal(payload.items.length, 1);
  assert.match(payload.items[0].title, /搭把手/);
  assert.match(payload.items[0].body, /张大爷/);
  assert.equal(payload.items[0].href, "/community#mutual-aid");
  assert.equal(payload.unread_count, 1);
  assert.ok(isValidNotificationId(payload.items[0].id));
});

test("微心愿通知：已完成的互助提醒求助者，不泄露原帖以外的信息", () => {
  const payload = buildNotifications({
    userId: "user-2",
    messages: [],
    tasks: [],
    reconsiderations: [],
    microWishes: [
      {
        id: "22222222-2222-2222-2222-222222222222",
        title: "借一把梯子",
        author_name: "李阿姨",
        helper_name: "小王",
        created_at: "2026-12-14T04:00:00.000Z",
      },
    ],
    readIds: [],
  });
  assert.match(payload.items[0].title, /小王/);
  assert.match(payload.items[0].body, /说声谢谢/);
});
