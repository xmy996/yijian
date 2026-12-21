import test from "node:test";
import assert from "node:assert/strict";
import {
  detectCrossCommunityRequest,
  detectMasterIntent,
  isAssistantDirected,
  routeMasterIntent,
} from "../src/lib/intent-router.ts";
import { sourceLabel } from "../src/lib/agent-source.ts";
import {
  buildCrossIssueReminderText,
  findRealRecordOverlap,
  realRecordExcerpt,
} from "../src/lib/memory-reminder.ts";

test("总管家新增切换小区意图，并走确认卡与官方切换流程", () => {
  assert.equal(detectMasterIntent("切换小区"), "switch_community");
  assert.equal(detectMasterIntent("帮我切换到别的社区"), "switch_community");
  const route = routeMasterIntent({ text: "我想切换小区", side: "resident" });
  assert.equal(route.intent, "switch_community");
  assert.equal(route.requires_confirmation, true);
  assert.equal(route.deterministic, true);
  assert.equal(isAssistantDirected("切换小区"), true);
  const managementRoute = routeMasterIntent({ text: "切换小区", side: "management" });
  assert.equal(managementRoute.intent, "switch_community");
  assert.equal(managementRoute.requires_confirmation, true);
});

test("跨社区查看仍被拒绝：切换意图不放开读取别的小区", () => {
  const hit = detectCrossCommunityRequest("帮我看看幸福里社区的议题", "custom:mxu6i0s8:桂花苑测试小区", "桂花苑测试小区");
  assert.ok(hit);
  assert.equal(hit?.communityId, "xingfu_li");
  const generic = detectCrossCommunityRequest("看看我们小区的情况", "custom:mxu6i0s8:桂花苑测试小区", "桂花苑测试小区");
  assert.equal(generic, null);
});

test("回复来源四类标记完整：AI 本社区模型 / AI 平台默认模型 / 规则版兜底 / 模板", () => {
  assert.match(sourceLabel("ai", "community"), /^AI 生成 · 本社区模型$/);
  assert.match(sourceLabel("ai", "platform"), /^AI 生成 · 平台默认模型$/);
  assert.match(sourceLabel("rule_fallback", "rule"), /^规则版兜底/);
  assert.match(sourceLabel("template", "template"), /^模板/);
});

test("议小伴跨议题提醒必须引用真实立场记录，不编造未发生内容", () => {
  const prior =
    "我之前在电梯议题里提过：电梯井离我家窗户太近，可能会影响采光和通风，希望把采光补偿写进方案。";
  const issue = "外墙维修与窗户采光改善";
  const overlap = findRealRecordOverlap(prior, issue);
  assert.equal(overlap, "采光");
  const text = buildCrossIssueReminderText({
    priorIssueTitle: "加装电梯",
    recordText: prior,
    issueTitle: issue,
    overlap: overlap!,
  });
  assert.match(text, /你之前在《加装电梯》里提到/);
  assert.match(text, /采光/);
  assert.match(text, /《外墙维修与窗户采光改善》/);
  assert.match(text, /立场卡草稿/);
  assert.equal(realRecordExcerpt(prior, overlap).length > 0, true);

  // 没有共同事实片段时不能硬凑出“上次提过”
  assert.equal(findRealRecordOverlap("我喜欢傍晚散步", "地下车库照明改造"), null);
  assert.equal(findRealRecordOverlap("", "外墙维修"), null);
});

test("概念相近但无真实字面记录时仍不编造引用", () => {
  assert.equal(findRealRecordOverlap("我担心施工噪音", "社区绿化补种"), null);
  const overlap = findRealRecordOverlap("我担心施工噪音会影响休息", "夜间施工噪音扰民");
  assert.ok(overlap);
  const text = buildCrossIssueReminderText({
    priorIssueTitle: "旧议题",
    recordText: "我担心施工噪音会影响休息",
    issueTitle: "夜间施工噪音扰民",
    overlap: overlap!,
  });
  assert.match(text, /我担心施工噪音会影响休息/);
});
