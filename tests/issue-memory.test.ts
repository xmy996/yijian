import test from "node:test";
import assert from "node:assert/strict";
import {
  extractTopics,
  findIssueMemories,
  monthLabel,
  type MemoryHistoryIssue,
} from "../src/lib/issue-memory.ts";

const history: MemoryHistoryIssue[] = [
  {
    id: "old-1",
    title: "一楼住户安装防盗窗是否影响外立面",
    description: "担心高空抛物，但楼上住户反对统一安装",
    current_stage: "CLOSED",
    closure_type: "closed_without_consensus",
    closed_at: "2025-03-18T02:00:00.000Z",
    blocked_point: "高空抛物责任划分",
  },
  {
    id: "old-2",
    title: "地面停车位固定还是轮换",
    description: "老住户与新车主的分歧",
    current_stage: "PAUSED_REPORT",
    updated_at: "2025-06-02T02:00:00.000Z",
    blocked_point: "月租车位优先权",
  },
  {
    id: "ongoing-1",
    title: "停车费调整讨论中",
    current_stage: "POSITIONING",
    updated_at: "2026-01-01T00:00:00.000Z",
  },
];

test("雷区预警：防盗窗新议题能对上历史高空抛物议题", () => {
  const hits = findIssueMemories(
    { title: "又有人提一楼装防盗窗", description: "说是为了防高空抛物" },
    history
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].issue_id, "old-1");
  assert.equal(hits[0].blocked_point, "高空抛物责任划分");
  assert.equal(hits[0].month_label, "2025 年 3 月");
  assert.ok(hits[0].matched_topics.includes("高空抛物"));
});

test("雷区预警：排除当前议题自身", () => {
  const hits = findIssueMemories(
    { title: "停车位轮换", issue_id: "old-2" },
    history
  );
  assert.equal(hits.length, 0);
});

test("雷区预警：只比已结案 / 已休会，不比在议议题", () => {
  const hits = findIssueMemories({ title: "停车费调整" }, history);
  assert.ok(hits.every((hit) => hit.issue_id !== "ongoing-1"));
  assert.equal(hits[0].issue_id, "old-2");
});

test("雷区预警：话题不相关时不打扰用户", () => {
  assert.equal(findIssueMemories({ title: "快递柜位置" }, history).length, 0);
  assert.equal(findIssueMemories({ title: "" }, history).length, 0);
});

test("雷区预警：没有书面卡点时给出稳妥的通用描述", () => {
  const hits = findIssueMemories(
    { title: "停车位轮换" },
    [{ ...history[1], blocked_point: null }]
  );
  assert.equal(hits[0].blocked_point, "当时休会搁置，问题没有解决");
});

test("雷区词典：同一话题的不同说法归一", () => {
  assert.deepEqual(extractTopics("一楼装防盗窗、封阳台"), ["高空抛物"]);
  assert.deepEqual(extractTopics("物业费涨价 缴费"), ["物业费"]);
  assert.equal(monthLabel("not-a-date"), "");
});
