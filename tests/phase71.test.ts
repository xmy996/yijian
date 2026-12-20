import test from "node:test";
import assert from "node:assert/strict";
import {
  BOTH_MODELS_FAILED_MESSAGE,
  BYOK_REQUIRED_MESSAGE,
  COMMUNITY_BYOK_FAILED_MESSAGE,
  failureNotice,
  providerFromOutcome,
  sourceDescriptor,
  sourceLabel,
  strongIntentOf,
} from "../src/lib/agent-source.ts";
import { issueBelongsTo, logBelongsToCommunity } from "../src/lib/community-isolation.ts";
import { communityColdStartActions, firstSentenceTemplates } from "../src/lib/cold-start.ts";

test("BYOK 三分支提示：未配置 BYOK + 平台默认失败 → 建议配置 BYOK", () => {
  assert.equal(BYOK_REQUIRED_MESSAGE, "平台默认模型不可用，建议社区管理员在系统设置配置 BYOK。");
  assert.equal(failureNotice({ configured: false, errorCode: "AI_NOT_CONFIGURED", source: "unconfigured" }), BYOK_REQUIRED_MESSAGE);
  assert.equal(
    failureNotice({ configured: true, errorCode: "AI_UNAUTHORIZED", source: "platform" }, { platformConfigured: true }),
    BYOK_REQUIRED_MESSAGE
  );
  assert.equal(
    failureNotice({ configured: true, errorCode: "AI_RATE_LIMITED", source: "platform" }, { platformConfigured: false }),
    BYOK_REQUIRED_MESSAGE
  );
});

test("BYOK 三分支提示：已配置 BYOK + BYOK 失败（401/超时/不可达）→ 归因本社区模型", () => {
  assert.equal(
    COMMUNITY_BYOK_FAILED_MESSAGE,
    "本社区配置的模型不可用，请检查 API Key / Base URL / 网络；可临时切回平台默认。"
  );
  for (const code of ["AI_UNAUTHORIZED", "AI_UNAVAILABLE", "AI_RATE_LIMITED", "AI_INSUFFICIENT_BALANCE"]) {
    assert.equal(
      failureNotice({ configured: true, errorCode: code, source: "community" }, { platformConfigured: true }),
      COMMUNITY_BYOK_FAILED_MESSAGE
    );
    // 未显式传入 platformConfigured 时默认按平台仍可用处理，不能误报为“平台默认不可用”
    assert.equal(
      failureNotice({ configured: true, errorCode: code, source: "community" }),
      COMMUNITY_BYOK_FAILED_MESSAGE
    );
  }
  // 不再是旧的错误归因
  assert.notEqual(COMMUNITY_BYOK_FAILED_MESSAGE, BYOK_REQUIRED_MESSAGE);
});

test("BYOK 三分支提示：已配置 BYOK + 平台默认也不可用 → 明确列出两者都失败", () => {
  assert.equal(
    BOTH_MODELS_FAILED_MESSAGE,
    "本社区配置的模型与平台默认模型均不可用：请检查本社区 BYOK 的 API Key / Base URL / 网络，并联系平台管理员检查默认模型额度与配置。"
  );
  assert.equal(
    failureNotice(
      { configured: true, errorCode: "AI_UNAUTHORIZED", source: "community" },
      { platformConfigured: false }
    ),
    BOTH_MODELS_FAILED_MESSAGE
  );
  assert.equal(
    failureNotice(
      { configured: true, errorCode: "AI_UNAVAILABLE", source: "community" },
      { platformConfigured: false }
    ),
    BOTH_MODELS_FAILED_MESSAGE
  );
  assert.match(BOTH_MODELS_FAILED_MESSAGE, /本社区配置的模型/);
  assert.match(BOTH_MODELS_FAILED_MESSAGE, /平台默认模型/);
});

test("非传输类错误不做 BYOK 归因，保留通用失败说明", () => {
  assert.equal(failureNotice({ configured: true, errorCode: null, error: "timeout" }), "AI 生成失败：timeout");
  assert.equal(failureNotice({ configured: true, errorCode: "CONTENT_REJECTED", error: "bad output" }), "AI 生成失败：bad output");
});

test("回复来源标记区分：本社区模型 / 平台默认模型 / 规则版兜底 / 模板", () => {
  assert.equal(sourceLabel("ai", "community"), "AI 生成 · 本社区模型");
  assert.equal(sourceLabel("ai", "platform"), "AI 生成 · 平台默认模型");
  assert.equal(sourceLabel("rule_fallback", "rule"), "规则版兜底 · 可能不够贴合");
  assert.equal(sourceLabel("template", "template"), "模板 · 确定性结构");
  assert.equal(providerFromOutcome("community"), "community");
  assert.equal(providerFromOutcome("platform"), "platform");
  assert.equal(providerFromOutcome(null), "rule");
});

test("sourceDescriptor 兼容 llm / ai / community_memory / rule_fallback", () => {
  assert.equal(sourceDescriptor({ source: "llm", provider: "community" }), "AI 生成 · 本社区模型");
  assert.equal(sourceDescriptor({ source: "ai", provider: "platform" }), "AI 生成 · 平台默认模型");
  assert.equal(sourceDescriptor({ source: "rule_fallback" }), "规则版兜底 · 可能不够贴合");
  assert.equal(sourceDescriptor({ source: "community_memory" }), "模板 · 本社区真实归档");
  assert.equal(sourceDescriptor(null), "模板 · 确定性结构");
});

test("强意图白名单不会截断普通自由提问", () => {
  assert.equal(strongIntentOf("我想查一下电梯分摊怎么算"), null);
  assert.equal(strongIntentOf("大家觉得停车位怎么分"), null);
  assert.equal(strongIntentOf("帮我看判例"), "precedent_lookup");
  assert.equal(strongIntentOf("查政策依据"), "kb_query");
  assert.equal(strongIntentOf("我的履约进度"), "fidelity_check");
});

test("旧数据仅归默认演示社区：无显式归属的历史日志/议题不会泄漏到新建小区", () => {
  const DEFAULT = "sunshine_garden";
  const CUSTOM = "custom:test:桂花苑";
  // 历史数据无 community_id
  assert.equal(logBelongsToCommunity({}, DEFAULT, DEFAULT), true);
  assert.equal(logBelongsToCommunity({}, CUSTOM, DEFAULT), false);
  assert.equal(logBelongsToCommunity({ community_id: CUSTOM }, CUSTOM, DEFAULT), true);
  assert.equal(logBelongsToCommunity({ community_id: DEFAULT }, CUSTOM, DEFAULT), false);
  // 议题无映射时固定归默认社区
  const emptyMap = new Map<string, string>();
  assert.equal(issueBelongsTo("issue-1", emptyMap, DEFAULT, DEFAULT), true);
  assert.equal(issueBelongsTo("issue-1", emptyMap, CUSTOM, DEFAULT), false);
  const mapped = new Map([["issue-2", CUSTOM]]);
  assert.equal(issueBelongsTo("issue-2", mapped, CUSTOM, DEFAULT), true);
  assert.equal(issueBelongsTo("issue-2", mapped, DEFAULT, DEFAULT), false);
});

test("空社区冷启动动作：首条发言 / 第一议题可点击入口，模板不含默认演示小区名称", () => {
  const actions = communityColdStartActions(false, false);
  const keys = actions.map((action) => action.key);
  assert.ok(keys.includes("first_line"));
  assert.ok(keys.includes("first_issue"));
  const templates = [
    ...firstSentenceTemplates({ title: "加装电梯", templateType: "elevator" }),
    ...firstSentenceTemplates({ title: "停车位", templateType: "parking" }),
    ...firstSentenceTemplates({}),
  ];
  assert.equal(templates.length > 0, true);
  assert.equal(templates.some((line) => line.includes("阳光花园")), false);
});
