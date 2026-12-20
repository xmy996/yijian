import test from "node:test";
import assert from "node:assert/strict";
import {
  BOTH_MODELS_FAILED_MESSAGE,
  BYOK_REQUIRED_MESSAGE,
  COMMUNITY_BYOK_FAILED_MESSAGE,
  failureNotice,
  fallbackPrefix,
  providerFromOutcome,
  providerLabel,
  sourceDescriptor,
  sourceLabel,
  strongIntentOf,
} from "../src/lib/agent-source.ts";
import { formatAgentContext, stageLabel } from "../src/lib/agent-context.ts";
import {
  DEFAULT_COMMUNITY_FALLBACK,
  explicitCommunityId,
  issueBelongsTo,
  issueCommunityOf,
  logBelongsToCommunity,
} from "../src/lib/community-isolation.ts";
import { fallbackRoadmap } from "../src/lib/icebreaker.ts";
import { communityColdStartActions, firstSentenceTemplates } from "../src/lib/cold-start.ts";

test("强意图白名单：只有查依据/看判例/我的履约可以直接跳过 LLM", () => {
  assert.equal(strongIntentOf("帮我查一下政策依据：加装电梯需要什么程序？"), "kb_query");
  assert.equal(strongIntentOf("看一个本小区的相似判例"), "precedent_lookup");
  assert.equal(strongIntentOf("我的承诺履约情况怎么样？"), "fidelity_check");
  // 自由输入不能被关键词路由提前截断
  assert.equal(strongIntentOf("邻居说装电梯挡光，他说话很难听，我该怎么回？"), null);
  assert.equal(strongIntentOf("为什么低层不同意，高层觉得他们自私，你怎么看？"), null);
  assert.equal(strongIntentOf("高层说政策不允许装电梯，我该怎么回？"), null);
  assert.equal(strongIntentOf("今天主任台最该先做什么？"), null);
  assert.equal(strongIntentOf("帮我把这件事发成议题"), null);
  assert.equal(strongIntentOf(""), null);
});

test("回复来源标记：AI 生成 / 规则版兜底 / 模板，以及本社区模型 / 平台默认模型", () => {
  assert.equal(sourceLabel("ai", "community"), "AI 生成 · 本社区模型");
  assert.equal(sourceLabel("ai", "platform"), "AI 生成 · 平台默认模型");
  assert.equal(sourceLabel("rule_fallback", "rule"), "规则版兜底 · 可能不够贴合");
  assert.equal(sourceLabel("template", "template"), "模板 · 确定性结构");
  assert.equal(providerLabel("community"), "本社区模型");
  assert.equal(providerLabel("platform"), "平台默认模型");
  assert.equal(providerLabel("rule"), "规则兜底");
  assert.equal(sourceDescriptor({ source: "llm", provider: "community" }), "AI 生成 · 本社区模型");
  assert.equal(sourceDescriptor({ source: "rule_fallback", provider: "rule" }), "规则版兜底 · 可能不够贴合");
  assert.equal(sourceDescriptor({ source: "community_memory", provider: "template" }), "模板 · 本社区真实归档");
  assert.equal(providerFromOutcome("community"), "community");
  assert.equal(providerFromOutcome("platform"), "platform");
  assert.equal(providerFromOutcome("unconfigured"), "rule");
});

test("模型失败提示：三分支归因——平台默认不可用 / BYOK 失败 / 两者都失败", () => {
  assert.equal(BYOK_REQUIRED_MESSAGE, "平台默认模型不可用，建议社区管理员在系统设置配置 BYOK。");
  assert.equal(failureNotice({ configured: false, errorCode: "AI_NOT_CONFIGURED" }), BYOK_REQUIRED_MESSAGE);
  assert.equal(failureNotice({ configured: true, errorCode: "AI_INSUFFICIENT_BALANCE" }), BYOK_REQUIRED_MESSAGE);
  assert.equal(failureNotice({ configured: true, errorCode: "AI_RATE_LIMITED" }), BYOK_REQUIRED_MESSAGE);
  assert.equal(failureNotice({ configured: true, errorCode: "AI_UNAUTHORIZED", source: "platform" }), BYOK_REQUIRED_MESSAGE);
  assert.equal(failureNotice({ configured: true, errorCode: "AI_UNAVAILABLE", source: "platform" }), BYOK_REQUIRED_MESSAGE);
  // 分支②：已配置 BYOK 且 BYOK 失败（401 / 超时 / 不可达）
  assert.equal(
    failureNotice({ configured: true, errorCode: "AI_UNAUTHORIZED", source: "community" }, { platformConfigured: true }),
    COMMUNITY_BYOK_FAILED_MESSAGE
  );
  assert.equal(
    failureNotice({ configured: true, errorCode: "AI_UNAVAILABLE", source: "community" }, { platformConfigured: true }),
    COMMUNITY_BYOK_FAILED_MESSAGE
  );
  assert.match(COMMUNITY_BYOK_FAILED_MESSAGE, /本社区配置的模型不可用，请检查 API Key \/ Base URL \/ 网络；可临时切回平台默认/);
  // 分支③：已配置 BYOK 且 BYOK 失败，同时平台默认也不可用
  assert.equal(
    failureNotice({ configured: true, errorCode: "AI_UNAVAILABLE", source: "community" }, { platformConfigured: false }),
    BOTH_MODELS_FAILED_MESSAGE
  );
  assert.match(BOTH_MODELS_FAILED_MESSAGE, /本社区配置的模型与平台默认模型均不可用/);
  // 内容类错误保留通用说明
  assert.equal(failureNotice({ configured: true, errorCode: null, error: "timeout" }), "AI 生成失败：timeout");
  const prefix = fallbackPrefix(BYOK_REQUIRED_MESSAGE);
  assert.match(prefix, /当前是规则版兜底，可能不够贴合/);
  assert.match(prefix, /配置 BYOK/);
});

test("智能体上下文注入：社区、身份/楼栋/产权、议题与阶段缺一不可", () => {
  assert.equal(stageLabel("POSITIONING"), "POSITIONING（提出主张）");
  assert.equal(stageLabel(null), "未绑定阶段");
  const block = formatAgentContext({
    communityName: "桂花苑",
    userName: "王阿姨",
    roleLabel: "普通居民",
    building: "3号楼",
    ownershipLabel: "业主",
    issueTitle: "加装电梯",
    stage: "POSITIONING",
    surfaceLabel: "议题群问小议",
  });
  assert.match(block, /当前社区：桂花苑/);
  assert.match(block, /当前用户：王阿姨（身份：普通居民；楼栋：3号楼；产权：业主）/);
  assert.match(block, /当前议题：加装电梯（当前阶段：POSITIONING（提出主张））/);
  assert.match(block, /当前入口：议题群问小议/);

  const empty = formatAgentContext({});
  assert.match(empty, /当前社区：未命名社区/);
  assert.match(empty, /当前议题：暂无绑定/);
  assert.match(empty, /楼栋：未填写/);
});

test("社区隔离判定：显式社区精确匹配，历史遗留只归默认社区", () => {
  assert.equal(DEFAULT_COMMUNITY_FALLBACK, "sunshine_garden");
  assert.equal(explicitCommunityId({ community_id: "custom:abc" }), "custom:abc");
  assert.equal(explicitCommunityId({}), null);
  assert.equal(explicitCommunityId(null), null);
  assert.equal(logBelongsToCommunity({ community_id: "custom:abc" }, "custom:abc"), true);
  assert.equal(logBelongsToCommunity({ community_id: "custom:abc" }, "custom:xyz"), false);
  // 历史遗留无 community_id，只允许默认社区看到
  assert.equal(logBelongsToCommunity({}, "sunshine_garden"), true);
  assert.equal(logBelongsToCommunity({}, "custom:new"), false);
  // 议题归属：缺失时归默认社区，不能泄漏给新小区
  const map = new Map<string, string>([["i1", "custom:a"], ["i2", "custom:b"]]);
  assert.equal(issueCommunityOf("legacy", map), "sunshine_garden");
  assert.equal(issueBelongsTo("i1", map, "custom:a"), true);
  assert.equal(issueBelongsTo("i1", map, "custom:b"), false);
  assert.equal(issueBelongsTo("legacy", map, "custom:new"), false);
  assert.equal(issueBelongsTo("legacy", map, "sunshine_garden"), true);
});

test("冷启动与破冰兜底不含其它小区演示人名/议题名", () => {
  const elevator = fallbackRoadmap("elevator", "加装电梯");
  assert.doesNotMatch(elevator.headline, /A 小区/);
  assert.match(elevator.headline, /相似社区/);
  const parking = fallbackRoadmap("parking", "停车位分配");
  assert.doesNotMatch(parking.headline, /B 小区/);
  assert.doesNotMatch(JSON.stringify(elevator), /张阿姨|李阿姨|王大爷|阳光花园/);
  assert.doesNotMatch(JSON.stringify(parking), /张阿姨|李阿姨|王大爷|阳光花园/);

  const lines = firstSentenceTemplates({ title: "咱们楼加装电梯", templateType: "elevator" });
  assert.ok(lines.length >= 3);
  for (const line of lines) {
    assert.doesNotMatch(line, /阳光花园|A 小区|B 小区|张阿姨|李阿姨|王大爷/);
  }
  const actions = communityColdStartActions(false, false);
  assert.deepEqual(
    actions.map((action) => action.key),
    ["first_line", "first_announcement", "first_issue"]
  );
  for (const action of actions) {
    assert.doesNotMatch(`${action.label}${action.hint}`, /阳光花园|A 小区|B 小区|张阿姨/);
  }
});
