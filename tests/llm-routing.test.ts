import test from "node:test";
import assert from "node:assert/strict";
import {
  selectLlmConfig,
  selectEmbeddingConfig,
  isAiUnavailable,
  errorCodeForStatus,
  platformChatConfigured,
  AI_UNAVAILABLE_MESSAGE,
} from "../src/lib/llm-routing.ts";

const PLATFORM_ENV = [
  "LLM_API_BASE_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "EMBEDDING_API_BASE_URL",
  "EMBEDDING_API_KEY",
  "EMBEDDING_MODEL",
];
const saved: Record<string, string | undefined> = {};

test.beforeEach(() => {
  for (const k of PLATFORM_ENV) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
test.afterEach(() => {
  for (const k of PLATFORM_ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const emptyCommunity = {
  llm_base_url: null,
  llm_api_key: null,
  llm_model: null,
  embedding_base_url: null,
  embedding_api_key: null,
  embedding_model: null,
};

test("selectLlmConfig: 社区三项齐全 → 用社区自带（source=community）", () => {
  const cfg = selectLlmConfig({
    ...emptyCommunity,
    llm_base_url: "https://c.example/v1",
    llm_api_key: "sk-c",
    llm_model: "chat-c",
  });
  assert.equal(cfg?.source, "community");
  assert.equal(cfg?.base, "https://c.example/v1");
  assert.equal(cfg?.key, "sk-c");
  assert.equal(cfg?.model, "chat-c");
});

test("selectLlmConfig: 社区缺字段 → 降级平台默认", () => {
  process.env.LLM_API_BASE_URL = "https://p/v1";
  process.env.LLM_API_KEY = "sk-p";
  process.env.LLM_MODEL = "chat-p";
  const cfg = selectLlmConfig({
    ...emptyCommunity,
    llm_base_url: "https://c/v1",
    llm_api_key: "",
    llm_model: "chat-c",
  });
  assert.equal(cfg?.source, "platform");
  assert.equal(cfg?.key, "sk-p");
});

test("selectLlmConfig: 无社区配置 + 平台 env 齐全 → platform", () => {
  process.env.LLM_API_BASE_URL = "https://p/v1";
  process.env.LLM_API_KEY = "sk-p";
  process.env.LLM_MODEL = "chat-p";
  assert.equal(selectLlmConfig(null)?.source, "platform");
});

test("selectLlmConfig: 两边都没有 → null", () => {
  assert.equal(selectLlmConfig(null), null);
  assert.equal(selectLlmConfig(emptyCommunity), null);
});

test("selectLlmConfig: 社区齐全时优先社区，即使平台也有配置", () => {
  process.env.LLM_API_BASE_URL = "https://p/v1";
  process.env.LLM_API_KEY = "sk-p";
  process.env.LLM_MODEL = "chat-p";
  const cfg = selectLlmConfig({
    ...emptyCommunity,
    llm_base_url: "https://c/v1",
    llm_api_key: "sk-c",
    llm_model: "chat-c",
  });
  assert.equal(cfg?.source, "community");
});

test("selectEmbeddingConfig: 社区 embedding 三项齐全 → community", () => {
  const cfg = selectEmbeddingConfig({
    ...emptyCommunity,
    embedding_base_url: "https://c/v1",
    embedding_api_key: "sk-e",
    embedding_model: "bge-c",
  });
  assert.equal(cfg?.source, "community");
  assert.equal(cfg?.key, "sk-e");
});

test("selectEmbeddingConfig: 无任何配置 → null", () => {
  assert.equal(selectEmbeddingConfig(null), null);
  assert.equal(selectEmbeddingConfig(emptyCommunity), null);
});

test("errorCodeForStatus: 401/402/429 映射为对应错误码", () => {
  assert.equal(errorCodeForStatus(401), "AI_UNAUTHORIZED");
  assert.equal(errorCodeForStatus(402), "AI_INSUFFICIENT_BALANCE");
  assert.equal(errorCodeForStatus(429), "AI_RATE_LIMITED");
  assert.equal(errorCodeForStatus(500), "AI_UNAVAILABLE");
  assert.equal(errorCodeForStatus(0), "AI_UNAVAILABLE");
});

test("isAiUnavailable: 未配置/鉴权/额度/限流 → true（前端应展示引导配置横幅）", () => {
  assert.equal(isAiUnavailable({ configured: false, errorCode: "AI_NOT_CONFIGURED" }), true);
  assert.equal(isAiUnavailable({ configured: true, errorCode: "AI_UNAUTHORIZED" }), true);
  assert.equal(isAiUnavailable({ configured: true, errorCode: "AI_INSUFFICIENT_BALANCE" }), true);
  assert.equal(isAiUnavailable({ configured: true, errorCode: "AI_RATE_LIMITED" }), true);
});

test("isAiUnavailable: 内容类错误（JSON 解析/裁决措辞）不算不可用", () => {
  assert.equal(isAiUnavailable({ configured: true, errorCode: null }), false);
  // 已配置但网络异常：不应误导用户去“重新配置”，走通用错误提示即可
  assert.equal(isAiUnavailable({ configured: true, errorCode: "AI_UNAVAILABLE" }), false);
});

test("AI_UNAVAILABLE_MESSAGE 是用户指定的引导文案", () => {
  assert.ok(AI_UNAVAILABLE_MESSAGE.includes("请主持人前往治理台配置自带的 API Key"));
});

test("platformChatConfigured: 三项齐全才为 true", () => {
  assert.equal(platformChatConfigured(), false);
  process.env.LLM_API_BASE_URL = "x";
  process.env.LLM_API_KEY = "y";
  assert.equal(platformChatConfigured(), false); // 缺 model
  process.env.LLM_MODEL = "z";
  assert.equal(platformChatConfigured(), true);
});
