import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ENTRY_TEXT_LENGTH,
  normalizeEntryText,
  validateEntryRequest,
  type EntryRequest,
} from "../src/lib/agent-entry-types.ts";
import { handleAgentEntry, type EntryUser } from "../src/lib/server/agent-entry.ts";
import {
  CONFIRM_REQUIRED_KINDS,
  routeAgent,
  validateActionCard,
  type ActionCard,
  type AgentId,
  type AgentScene,
  type AgentSurface,
} from "../src/lib/agent-router.ts";

type AdminArg = Parameters<typeof handleAgentEntry>[0];

const USER: EntryUser = {
  id: "11111111-1111-4111-8111-111111111111",
  communityId: "sunshine_garden",
  role: "resident",
  displayName: "测试居民",
};

function createMockAdmin() {
  const calls: Array<{ table: string; action: string; payload: Record<string, unknown> }> = [];
  const admin = {
    from(table: string) {
      // 交接单链路由 tests/agent-handoff.test.ts 单独覆盖；入口核心测试只关心 agent_runs 写入
      if (table === "agent_handoffs") throw new Error("handoff table not mocked in entry core test");
      return {
        insert: async (payload: Record<string, unknown>) => {
          calls.push({ table, action: "insert", payload });
          return { error: null };
        },
      };
    },
  };
  return { admin: admin as unknown as AdminArg, calls };
}

function makeRequest(text: string, surface: AgentSurface = "resident", source: EntryRequest["source"] = "group"): EntryRequest {
  return { surface, source, text, community_id: "sunshine_garden" };
}

// 测试环境确保模型不可用（不读 .env.local；清掉 shell 里可能存在的模型与 Supabase 配置）
const ENV_KEYS = [
  "LLM_API_BASE_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ENCRYPTION_KEY",
];
const savedEnv = new Map<string, string | undefined>();
for (const key of ENV_KEYS) {
  savedEnv.set(key, process.env[key]);
  delete process.env[key];
}
process.on("exit", () => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function withFakeModel<T>(content: string, run: () => Promise<T>): Promise<T> {
  const saved = new Map<string, string | undefined>();
  const patch: Record<string, string> = {
    LLM_API_BASE_URL: "https://fake-llm.local/v1",
    LLM_API_KEY: "test-key",
    LLM_MODEL: "test-model",
  };
  for (const [key, value] of Object.entries(patch)) {
    saved.set(key, process.env[key]);
    process.env[key] = value;
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    }) as Response) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** 20 条固定句子：18 条规则命中（断言 scene + agent），2 条模糊句（断言澄清卡） */
const SENTENCE_CASES: Array<{
  text: string;
  surface: AgentSurface;
  scene: AgentScene | null;
  agent?: AgentId;
}> = [
  { text: "我要发起议题：加装电梯费用分摊", surface: "resident", scene: "issue_framing", agent: "xiaoyi" },
  { text: "帮我查一下加装电梯的政策依据", surface: "resident", scene: "kb_query", agent: "knowledge" },
  { text: "加装电梯有哪些规定", surface: "resident", scene: "kb_query", agent: "knowledge" },
  { text: "看看本小区有没有相似判例", surface: "resident", scene: "precedent_lookup", agent: "knowledge" },
  { text: "我的履约情况怎么样", surface: "resident", scene: "fidelity_check", agent: "fidelity" },
  { text: "帮我催办一下物业的维修任务", surface: "resident", scene: "fidelity_check", agent: "fidelity" },
  { text: "帮我写一句调解话术", surface: "resident", scene: "group_hosting", agent: "xiaoyi" },
  { text: "楼里沉默者需要关怀一下", surface: "resident", scene: "personal_whisper", agent: "companion" },
  { text: "这个方案有没有触碰合规红线", surface: "resident", scene: "compliance_check", agent: "compliance" },
  { text: "我要切换小区", surface: "resident", scene: "personal_template", agent: "companion" },
  { text: "我想搬离这个小区", surface: "resident", scene: "personal_template", agent: "companion" },
  { text: "帮我催办一下逾期的承诺", surface: "management", scene: "console_overdue", agent: "fidelity" },
  { text: "帮我关怀一下长期未发声的居民", surface: "management", scene: "console_silent", agent: "director" },
  { text: "检查一下程序合规红线", surface: "management", scene: "console_redline", agent: "compliance" },
  { text: "帮我发起议题：停车位分配", surface: "management", scene: "issue_framing", agent: "xiaoyi" },
  { text: "给我写一段调解话术", surface: "management", scene: "console_silent", agent: "director" },
  { text: "查一下适用政策", surface: "resident", scene: "kb_query", agent: "knowledge" },
  { text: "我要查履约台账", surface: "resident", scene: "fidelity_check", agent: "fidelity" },
  { text: "今天天气不错，大家吃了吗", surface: "resident", scene: null },
  { text: "我有点纠结，不知道该怎么办", surface: "resident", scene: null },
];

for (const [index, item] of SENTENCE_CASES.entries()) {
  test(`固定句子 ${index + 1}/20：${item.text}`, async () => {
    const { admin, calls } = createMockAdmin();
    const expectedAgent = item.scene ? routeAgent(item.scene).agent : routeAgent("personal_whisper").agent;
    const res = await handleAgentEntry(admin, USER, makeRequest(item.text, item.surface));

    if (item.scene) {
      assert.equal(res.scene, item.scene);
      assert.equal(res.agent, item.agent);
      assert.equal(res.agent, expectedAgent);
      assert.equal(res.clarify, null);
      assert.ok(res.confidence >= 0.65);
      assert.ok(res.cards.length > 0);
    } else {
      assert.ok(res.clarify, "模糊句必须返回澄清卡");
      assert.ok(res.clarify?.options.length && res.clarify.options.length >= 2);
      assert.deepEqual(res.cards, [], "clarify 非空时 cards 必须为空");
      assert.equal(res.agent, expectedAgent);
    }
    assert.equal(calls.length, 1);
    assert.equal(calls[0].table, "agent_runs");
  });
}

test("20 条句子中 18 条命中规则、2 条为模糊澄清", () => {
  assert.equal(SENTENCE_CASES.length, 20);
  assert.equal(SENTENCE_CASES.filter((item) => item.scene !== null).length, 18);
  assert.equal(SENTENCE_CASES.filter((item) => item.scene === null).length, 2);
});

test("写操作 100% 返回确认卡（kind 属于 CONFIRM_REQUIRED_KINDS，requires_confirmation=true）", async () => {
  const writeTexts: Array<[string, AgentSurface]> = [
    ["我要发起议题：加装电梯费用分摊", "resident"],
    ["帮我催办一下逾期的承诺", "management"],
    ["帮我写一句调解话术", "resident"],
    ["检查一下程序合规红线", "management"],
    ["帮我关怀一下长期未发声的居民", "management"],
    ["我想搬离这个小区", "resident"],
  ];
  for (const [text, surface] of writeTexts) {
    const { admin } = createMockAdmin();
    const res = await handleAgentEntry(admin, USER, makeRequest(text, surface));
    const route = routeAgent(res.scene);
    assert.equal(route.requires_confirmation, true, `${text} 应路由到需确认场景`);
    assert.ok(res.cards.length > 0, `${text} 必须带确认卡`);
    for (const card of res.cards) {
      assert.equal(card.requires_confirmation, true);
      assert.ok(CONFIRM_REQUIRED_KINDS.includes(card.kind), `${card.kind} 必须属于 CONFIRM_REQUIRED_KINDS`);
      assert.equal(validateActionCard(card), true);
    }
  }
});

test("只读场景不要求确认，卡片通过 validateActionCard 校验", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("帮我查一下加装电梯的政策依据"));
  assert.equal(res.scene, "kb_query");
  assert.equal(res.cards.length, 1);
  assert.equal(res.cards[0].requires_confirmation, false);
  assert.equal(validateActionCard(res.cards[0]), true);
  assert.ok(!CONFIRM_REQUIRED_KINDS.includes(res.cards[0].kind));
});

test("合法请求校验：归一化文本、保留 source 与可选字段", () => {
  const result = validateEntryRequest({
    surface: "resident",
    source: "group",
    text: "  帮我查依据  ",
    issue_id: "da105357-d9bd-4b1b-ad8f-c9fe376e88c1",
    client_msg_id: "msg-1",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.text, "帮我查依据");
    assert.equal(result.value.surface, "resident");
    assert.equal(result.value.source, "group");
    assert.equal(result.value.issue_id, "da105357-d9bd-4b1b-ad8f-c9fe376e88c1");
    assert.equal(result.value.client_msg_id, "msg-1");
  }
});

test("非法请求：空文本 / 纯空白文本被拒绝（接口将返回 400）", () => {
  for (const text of ["", "   ", "\n\t "]) {
    const result = validateEntryRequest({ surface: "resident", source: "group", text });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "EMPTY_TEXT");
  }
});

test("非法请求：超过 500 字被拒绝（接口将返回 400）", () => {
  const text = "字".repeat(MAX_ENTRY_TEXT_LENGTH + 1);
  const result = validateEntryRequest({ surface: "resident", source: "group", text });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "TEXT_TOO_LONG");
  const max = validateEntryRequest({
    surface: "resident",
    source: "group",
    text: "字".repeat(MAX_ENTRY_TEXT_LENGTH),
  });
  assert.equal(max.ok, true);
});

test("非法请求：非法 surface / 非法 source / 非对象请求体被拒绝（接口将返回 400）", () => {
  const badSurface = validateEntryRequest({ surface: "admin", source: "group", text: "查依据" });
  assert.equal(badSurface.ok, false);
  if (!badSurface.ok) assert.equal(badSurface.code, "INVALID_SURFACE");

  const missingSurface = validateEntryRequest({ source: "group", text: "查依据" });
  assert.equal(missingSurface.ok, false);
  if (!missingSurface.ok) assert.equal(missingSurface.code, "INVALID_SURFACE");

  const badSource = validateEntryRequest({ surface: "resident", source: "wechat", text: "查依据" });
  assert.equal(badSource.ok, false);
  if (!badSource.ok) assert.equal(badSource.code, "INVALID_SOURCE");

  const badBody = validateEntryRequest("not-an-object");
  assert.equal(badBody.ok, false);
  if (!badBody.ok) assert.equal(badBody.code, "INVALID_BODY");
});

test("source 仅允许 group / companion / room / console / demo", () => {
  for (const source of ["group", "companion", "room", "console", "demo"]) {
    const result = validateEntryRequest({ surface: "resident", source, text: "查依据" });
    assert.equal(result.ok, true, source);
  }
});

test("文本归一化：合并连续空白并截断至 500 字", () => {
  assert.equal(normalizeEntryText("  帮我   查一下\n\t政策依据  "), "帮我 查一下 政策依据");
  const long = "字".repeat(MAX_ENTRY_TEXT_LENGTH + 30);
  assert.equal(normalizeEntryText(long).length, MAX_ENTRY_TEXT_LENGTH);
});

test("模型不可用时降级为澄清卡，不抛错", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("我有点纠结，不知道该怎么办"));
  assert.ok(res.clarify);
  assert.deepEqual(res.cards, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "agent_runs");
  assert.equal(calls[0].payload.fallback, true);
});

test("管理端模糊句返回管理端澄清选项，且 cards 为空", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(
    admin,
    { ...USER, role: "admin" },
    makeRequest("今天天气不错，大家吃了吗", "management")
  );
  assert.ok(res.clarify);
  assert.deepEqual(res.cards, []);
  assert.deepEqual(res.clarify?.options, ["查看今日行动卡", "督办逾期履约", "检查合规红线"]);
});

test("模型高置信度输出：按模型 scene 路由并生成确认卡（写入场景）", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await withFakeModel('{"intent":"position_draft","confidence":0.88,"slots":{"issue_ref":"加装电梯"}}', () =>
    handleAgentEntry(admin, USER, makeRequest("我有点纠结，不知道该怎么办"))
  );
  assert.equal(res.scene, "position_draft");
  assert.equal(res.agent, "companion");
  assert.equal(res.clarify, null);
  assert.ok(res.confidence >= 0.65);
  assert.ok(res.cards.length > 0);
  for (const card of res.cards) {
    assert.ok(CONFIRM_REQUIRED_KINDS.includes(card.kind));
    assert.equal(card.requires_confirmation, true);
  }
  const row = calls[0].payload;
  assert.equal(row.intent, "position_draft");
  assert.equal(row.scene, "position_draft");
  assert.equal(row.fallback, false);
});

test("模型 confidence < 0.65：返回澄清卡，cards 为空，fallback=true", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await withFakeModel('{"intent":"kb_query","confidence":0.4,"slots":{}}', () =>
    handleAgentEntry(admin, USER, makeRequest("我有点纠结，不知道该怎么办"))
  );
  assert.ok(res.clarify);
  assert.deepEqual(res.cards, []);
  assert.equal(res.confidence, 0.4);
  assert.equal(calls[0].payload.fallback, true);
  assert.equal(calls[0].payload.scene, "personal_whisper");
});

test("模型输出不合法（非 JSON / 非法 intent）：返回澄清卡，不抛错", async () => {
  for (const content of ["not json", '{"intent":"not_a_scene","confidence":0.99,"slots":{}}']) {
    const { admin, calls } = createMockAdmin();
    const res = await withFakeModel(content, () =>
      handleAgentEntry(admin, USER, makeRequest("我有点纠结，不知道该怎么办"))
    );
    assert.ok(res.clarify);
    assert.deepEqual(res.cards, []);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].table, "agent_runs");
  }
});

test("handleAgentEntry 只写 agent_runs，不写任何业务表", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("我要发起议题：加装电梯费用分摊"));
  assert.ok(res.cards.length > 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "agent_runs");
  assert.equal(calls[0].action, "insert");
  const forbidden = ["issues", "room_messages", "tasks", "position_cards", "audit_logs"];
  for (const table of forbidden) {
    assert.equal(calls.some((call) => call.table === table), false, `不应写 ${table}`);
  }
});

test("agent_runs 行字段齐全：intent/scene/agent/confidence/steps/card_kinds/needs_confirm/latency_ms/fallback", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, {
    ...makeRequest("帮我催办一下逾期的承诺", "management"),
    source: "console",
    issue_id: "da105357-d9bd-4b1b-ad8f-c9fe376e88c1",
  });
  assert.equal(calls.length, 1);
  const row = calls[0].payload;
  assert.equal(typeof row.id, "string");
  assert.equal(row.id, res.run_id);
  assert.equal(row.community_id, "sunshine_garden");
  assert.equal(row.issue_id, "da105357-d9bd-4b1b-ad8f-c9fe376e88c1");
  assert.equal(row.user_id, USER.id);
  assert.equal(row.surface, "management");
  assert.equal(row.source, "console");
  assert.equal(row.intent, "fidelity_nudge");
  assert.equal(row.scene, "console_overdue");
  assert.equal(row.agent, "fidelity");
  assert.equal(row.confidence, 1);
  assert.ok(Array.isArray(row.steps) && row.steps.length > 0);
  assert.deepEqual(row.card_kinds, res.cards.map((card: ActionCard) => card.kind));
  assert.equal(row.needs_confirm, true);
  assert.equal(typeof row.latency_ms, "number");
  assert.equal(row.fallback, false);
  assert.equal(typeof row.text_excerpt, "string");
  assert.equal("slots" in row, false);
  assert.equal("model_output" in row, false);
});

test("非法 issue_id 不写入 agent_runs.issue_id（置空避免外键失败）", async () => {
  const { admin, calls } = createMockAdmin();
  await handleAgentEntry(admin, USER, { ...makeRequest("帮我查一下政策依据"), issue_id: "not-a-uuid" });
  assert.equal(calls[0].payload.issue_id, null);
});

test("响应结构完整：run_id/scene/agent/confidence/reply/cards/steps/clarify", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("看看本小区有没有相似判例"));
  for (const key of ["run_id", "scene", "agent", "confidence", "reply", "cards", "steps", "clarify"]) {
    assert.ok(key in res, `缺少字段 ${key}`);
  }
  assert.equal(typeof res.reply, "string");
  assert.ok(res.reply.length > 0);
  assert.ok(Array.isArray(res.steps));
  assert.equal(res.steps.length > 0, true);
  for (const card of res.cards) assert.equal(validateActionCard(card), true);
});
