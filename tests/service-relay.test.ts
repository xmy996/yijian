import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTRY_SOURCES,
  ENTRY_WAITERS,
  validateEntryRequest,
  type EntryRequest,
} from "../src/lib/agent-entry-types.ts";
import { handleAgentEntry, type EntryUser } from "../src/lib/server/agent-entry.ts";
import {
  buildRelaySummary,
  handoffTrail,
  relayForScene,
  relayMatter,
  restateHandoff,
} from "../src/lib/service-relay.ts";
import {
  NUDGE_COOLDOWN_MS,
  NUDGE_IDLE_MS,
  createNudgeState,
  markNudged,
  nudgeLine,
  shouldNudge,
} from "../src/lib/service-nudge.ts";
import { pickRevisit } from "../src/lib/service-revisit.ts";
import { VOICE_UNSUPPORTED_HINT, voiceInputHint } from "../src/lib/voice-fallback.ts";
import { callAgentEntry, parseEntryHandoff } from "../src/lib/agent-entry-client.ts";

type AdminArg = Parameters<typeof handleAgentEntry>[0];

const USER: EntryUser = {
  id: "11111111-1111-4111-8111-111111111111",
  communityId: "sunshine_garden",
  role: "resident",
  displayName: "测试居民",
};

/** 入口只读测试：记录 insert，agent_handoffs 的 maybeSingle 一律无记录 */
function createMockAdmin() {
  const calls: Array<{ table: string; action: string; payload: Record<string, unknown> }> = [];
  const make = (table: string) => {
    let pending: Record<string, unknown> | null = null;
    const api: Record<string, any> = {};
    api.select = () => api;
    api.eq = () => api;
    api.contains = () => api;
    api.gte = () => api;
    api.order = () => api;
    api.limit = () => api;
    api.insert = (payload: Record<string, unknown>) => {
      calls.push({ table, action: "insert", payload });
      pending = payload;
      return api;
    };
    api.maybeSingle = async () => ({ data: null, error: null });
    api.single = async () => {
      if (table === "agent_handoffs" && pending) {
        return { data: { ...pending, id: "handoff-1", seq: 1, status: "pending" }, error: null };
      }
      return { data: null, error: null };
    };
    return api;
  };
  return { admin: { from: (table: string) => make(table) } as unknown as AdminArg, calls };
}

// 确保模型不可用：接力断言只依赖确定性规则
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

/* ------------------------------- 接力映射 ------------------------------- */

test("事项 → 服务员：小议把查依据/判例交给知识判例", () => {
  const kb = relayForScene("kb_query", { from: "xiaoyi", matter: "电梯费能不能用维修基金" });
  assert.ok(kb);
  assert.equal(kb?.from, "xiaoyi");
  assert.equal(kb?.to, "knowledge");
  assert.equal(kb?.trigger, "kb_query_requested");
  assert.match(kb?.summary ?? "", /电梯费能不能用维修基金/);
  assert.match(kb?.summary ?? "", /下一步/);

  const precedent = relayForScene("precedent_lookup", { from: "xiaoyi", matter: "看看别的小区怎么谈拢" });
  assert.equal(precedent?.to, "knowledge");
  assert.equal(precedent?.trigger, "precedent_lookup_requested");
});

test("事项 → 服务员：红线给合规证据，履约给履约执行，私下起草给议小伴", () => {
  assert.equal(relayForScene("compliance_check", { from: "xiaoyi", matter: "双过半" })?.to, "compliance");
  assert.equal(relayForScene("fidelity_check", { from: "xiaoyi", matter: "承诺到期" })?.to, "fidelity");
  assert.equal(relayForScene("personal_whisper", { from: "xiaoyi", matter: "不知道怎么开口" })?.to, "companion");
  assert.equal(relayForScene("personal_template", { from: "xiaoyi", matter: "帮我写句话" })?.to, "companion");
  assert.equal(relayForScene("position_draft", { from: "xiaoyi", matter: "立场卡" })?.to, "companion");
});

test("同一岗位不自己交接：小议的议题塑形、主任的统筹都返回 null", () => {
  assert.equal(relayForScene("issue_framing", { from: "xiaoyi", matter: "加装电梯" }), null);
  assert.equal(relayForScene("group_hosting", { from: "xiaoyi", matter: "劝一下" }), null);
  assert.equal(relayForScene("consensus_draft", { from: "xiaoyi", matter: "谈拢卡" }), null);
  assert.equal(relayForScene("console_triage", { from: "director", matter: "今天先处理哪件" }), null);
  // 已经在资料室问依据，也不用再交接给资料员
  assert.equal(relayForScene("kb_query", { from: "knowledge", matter: "再查一条" }), null);
});

test("主任值班：主任台把红线/待核实/逾期交给对应岗位", () => {
  assert.equal(relayForScene("console_redline", { from: "director", matter: "程序风险" })?.to, "compliance");
  assert.equal(relayForScene("console_verify", { from: "director", matter: "判例核实" })?.to, "knowledge");
  assert.equal(relayForScene("console_overdue", { from: "director", matter: "催办" })?.to, "fidelity");
});

test("交接摘要：40 字截断但保留事由与下一步，复述以新岗位开口", () => {
  const long = "电梯".repeat(60);
  const matter = relayMatter(long);
  assert.equal(Array.from(matter).length, 41);
  assert.ok(matter.endsWith("…"));

  const summary = buildRelaySummary({
    fromName: "小议",
    toName: "知识判例智能体",
    matter: "电梯费分摊",
    task: "查可溯源依据",
    nextLabel: "去资料室看依据",
  });
  assert.match(summary, /小议把你在办的「电梯费分摊」交给知识判例智能体查可溯源依据/);
  assert.match(summary, /下一步：去资料室看依据。/);

  const handoff = relayForScene("kb_query", { from: "xiaoyi", matter: "电梯费分摊" });
  assert.ok(handoff);
  const restate = restateHandoff(handoff!);
  assert.match(restate, /^我是知识判例智能体。/);
  assert.ok(restate.includes(handoff!.summary), "复述必须带完整交接摘要");
});

test("交接轨迹：按 from→to 串起来，不重复同一岗位", () => {
  const first = relayForScene("kb_query", { from: "concierge", matter: "电梯费" });
  const second = relayForScene("compliance_check", { from: "knowledge", matter: "电梯费" });
  assert.ok(first && second);
  assert.deepEqual(handoffTrail([first!, second!]), ["议管家", "知识判例智能体", "合规证据智能体"]);
});

/* ------------------------------ 入口契约 ------------------------------- */

test('source 增加 "service"，其余五个来源保持可用', () => {
  assert.ok((ENTRY_SOURCES as readonly string[]).includes("service"));
  for (const source of ["group", "companion", "room", "console", "demo", "service"]) {
    const result = validateEntryRequest({ surface: "resident", source, text: "查依据" });
    assert.equal(result.ok, true, source);
  }
});

test("waiter_id：七个前台岗位可传，未知值被忽略而不是报错", () => {
  assert.deepEqual(ENTRY_WAITERS, [
    "concierge",
    "xiaoyi",
    "companion",
    "knowledge",
    "compliance",
    "fidelity",
    "director",
  ]);
  const ok = validateEntryRequest({
    surface: "resident",
    source: "service",
    text: "查依据",
    waiter_id: "concierge",
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.waiter_id, "concierge");

  const unknown = validateEntryRequest({
    surface: "resident",
    source: "service",
    text: "查依据",
    waiter_id: "butler",
  });
  assert.equal(unknown.ok, true);
  if (unknown.ok) assert.equal(unknown.value.waiter_id, undefined);
});

function makeRequest(text: string, extra: Partial<EntryRequest> = {}): EntryRequest {
  return { surface: "resident", source: "service", text, community_id: "sunshine_garden", ...extra };
}

test("服务窗问依据：响应带真实交接票（小议 → 知识判例），且不写业务表", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("帮我查一下加装电梯的政策依据"));
  assert.equal(res.scene, "kb_query");
  assert.equal(res.handoff?.from, "xiaoyi");
  assert.equal(res.handoff?.to, "knowledge");
  assert.equal(res.handoff?.trigger, "kb_query_requested");
  assert.match(res.handoff?.summary ?? "", /加装电梯的政策依据/);
  assert.equal(res.handoff?.handoff_id, null, "没有 issue_id 时不落库");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "agent_runs");
  assert.equal(calls[0].payload.source, "service");
});

test("验收原话“维修基金能不能用”也会交给知识判例查依据", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("维修基金能不能用"));
  assert.equal(res.scene, "kb_query");
  assert.equal(res.handoff?.to, "knowledge");
  assert.equal(res.cards[0]?.requires_confirmation, false, "查依据只读，不要求确认");
});

test("验收原话“上次的承诺到期了吗”交给履约执行登记承诺", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("上次的承诺到期了吗"));
  assert.equal(res.scene, "fidelity_check");
  assert.equal(res.handoff?.to, "fidelity");
  assert.equal(res.handoff?.trigger, "fidelity_check_requested");
});

test("source 不是 service 时不返回交接票（旧调用完全不受影响）", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, { ...makeRequest("帮我查一下政策依据"), source: "group" });
  assert.equal(res.handoff, undefined);
});

test("写操作仍是确认卡：发起议题不交接、卡片 requires_confirmation=true", async () => {
  const { admin } = createMockAdmin();
  const res = await handleAgentEntry(admin, USER, makeRequest("我要发起议题：加装电梯费用分摊"));
  assert.equal(res.scene, "issue_framing");
  assert.equal(res.handoff, undefined, "小议自己的事项不交接");
  assert.ok(res.cards.length > 0);
  for (const card of res.cards) assert.equal(card.requires_confirmation, true);
});

test("已有 issue_id 且岗位都在既有交接协议内：写入 agent_handoffs 并回填 handoff_id", async () => {
  const { admin, calls } = createMockAdmin();
  const issueId = "da105357-d9bd-4b1b-ad8f-c9fe376e88c1";
  const res = await handleAgentEntry(admin, USER, makeRequest("帮我查一下加装电梯的政策依据", { issue_id: issueId }));
  assert.equal(res.handoff?.to, "knowledge");
  assert.equal(res.handoff?.handoff_id, "handoff-1");
  const handoffCall = calls.find((call) => call.table === "agent_handoffs" && call.action === "insert");
  assert.ok(handoffCall, "应写入交接记录");
  assert.equal(handoffCall?.payload.from_agent, "xiaoyi");
  assert.equal(handoffCall?.payload.to_agent, "knowledge");
  assert.equal(handoffCall?.payload.trigger_event, "kb_query_requested");
  assert.equal(handoffCall?.payload.issue_id, issueId);
  const payload = handoffCall?.payload.payload as Record<string, unknown>;
  assert.match(String(payload.summary), /加装电梯的政策依据/);
});

test("议管家没有议题交接权限：即使有 issue_id 也不伪造 agent_handoffs 记录", async () => {
  const { admin, calls } = createMockAdmin();
  const res = await handleAgentEntry(
    admin,
    USER,
    makeRequest("帮我查一下政策依据", {
      issue_id: "da105357-d9bd-4b1b-ad8f-c9fe376e88c1",
      waiter_id: "concierge",
    })
  );
  assert.equal(res.handoff?.from, "concierge");
  assert.equal(res.handoff?.handoff_id, null);
  assert.equal(calls.some((call) => call.table === "agent_handoffs"), false);
});

/* ------------------------------ 客户端解析 ------------------------------ */

const sampleHandoff = {
  from: "xiaoyi",
  to: "knowledge",
  trigger: "kb_query_requested",
  reason: "需要查可溯源依据",
  summary: "小议把你在办的「电梯费」交给知识判例查可溯源依据。下一步：去资料室看依据。",
  next_action: { label: "去资料室看依据", href: "/kb" },
  matter: "电梯费",
  handoff_id: null,
};

test("交接票解析：字段完整才接收，岗位不认识或摘要缺失一律返回 null", () => {
  const parsed = parseEntryHandoff(sampleHandoff);
  assert.ok(parsed);
  assert.equal(parsed?.to, "knowledge");
  assert.equal(parsed?.next_action.href, "/kb");
  assert.equal(parseEntryHandoff({ ...sampleHandoff, to: "butler" }), null);
  assert.equal(parseEntryHandoff({ ...sampleHandoff, summary: "" }), null);
  assert.equal(parseEntryHandoff({ ...sampleHandoff, next_action: {} }), null);
  assert.equal(parseEntryHandoff(null), null);
});

async function withEnvAsync<T>(value: string | undefined, run: () => Promise<T>): Promise<T> {
  const previous = process.env.NEXT_PUBLIC_AGENT_ENTRY;
  if (value === undefined) delete process.env.NEXT_PUBLIC_AGENT_ENTRY;
  else process.env.NEXT_PUBLIC_AGENT_ENTRY = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_AGENT_ENTRY;
    else process.env.NEXT_PUBLIC_AGENT_ENTRY = previous;
  }
}

async function withFetch<T>(fake: typeof fetch, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test('callAgentEntry：source="service" 时带上 waiter_id，并原样接收交接票', async () => {
  let body: Record<string, unknown> = {};
  const payload = {
    run_id: "run-1",
    scene: "kb_query",
    agent: "knowledge",
    confidence: 1,
    reply: "我来帮你查可溯源依据。",
    cards: [],
    steps: [],
    clarify: null,
    handoff: sampleHandoff,
  };
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async (_input: RequestInfo | URL, init?: RequestInit) => {
        body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify(payload), { status: 200 });
      }) as typeof fetch,
      async () => {
        const res = await callAgentEntry({
          surface: "resident",
          source: "service",
          text: "帮我查依据",
          waiter_id: "concierge",
        });
        assert.ok(res);
        assert.equal(res?.handoff?.to, "knowledge");
        assert.equal(res?.handoff?.summary, sampleHandoff.summary);
      }
    );
  });
  assert.equal(body.source, "service");
  assert.equal(body.waiter_id, "concierge");
});

test("callAgentEntry：响应没有 handoff 时不凭空造交接票", async () => {
  const payload = {
    run_id: "run-2",
    scene: "personal_whisper",
    agent: "companion",
    confidence: 1,
    reply: "我在。",
    cards: [],
    steps: [],
    clarify: null,
  };
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async () => new Response(JSON.stringify(payload), { status: 200 })) as typeof fetch,
      async () => {
        const res = await callAgentEntry({ surface: "resident", source: "service", text: "在吗" });
        assert.ok(res);
        assert.equal("handoff" in (res as object), false);
      }
    );
  });
});

/* ------------------------------ 主动提示 ------------------------------- */

test("主动提示：15 秒才算停留，同类只出现一次，两次之间至少隔 45 秒", () => {
  assert.equal(NUDGE_IDLE_MS, 15000);
  assert.equal(NUDGE_COOLDOWN_MS, 45000);
  let state = createNudgeState();
  const start = 1_000_000;
  assert.equal(shouldNudge(state, "idle", start), true);
  state = markNudged(state, "idle", start);
  assert.equal(shouldNudge(state, "idle", start + 60_000), false, "同类不重复");
  assert.equal(shouldNudge(state, "form_error", start + 10_000), false, "冷却期内不再打扰");
  assert.equal(shouldNudge(state, "form_error", start + NUDGE_COOLDOWN_MS), true);
});

test("主动提示话术：只提示不决定，确认卡提示明确“没确认前不动手”", () => {
  const line = nudgeLine("idle", { name: "小议" });
  assert.match(line, /小议还在/);
  const confirmLine = nudgeLine("pending_confirm", { name: "小议" });
  assert.match(confirmLine, /确认卡/);
  assert.match(confirmLine, /没确认前我不会替你动手/);
  assert.match(nudgeLine("form_error", { name: "小议" }), /没成功/);
  assert.match(nudgeLine("empty", { name: "小议" }), /还空着/);
});

/* ------------------------------ 回访提示 ------------------------------- */

test("回访：没有任何真实记录就不显示", () => {
  assert.equal(pickRevisit({ archive: null, tasks: null }), null);
  assert.equal(pickRevisit({ archive: { consensus: [], paused: [], watching: [] }, tasks: [] }), null);
});

test("回访：优先报已达成共识，其次进行中，并跳回真实议题", () => {
  const hint = pickRevisit({
    archive: {
      consensus: [{ id: "i-1", title: "加装电梯", current_stage: "CLOSED", updated_at: "2026-12-20T10:00:00Z" }],
      watching: [{ id: "i-2", title: "停车位", current_stage: "POSITIONING", updated_at: "2026-12-24T10:00:00Z" }],
    },
  });
  assert.ok(hint);
  assert.equal(hint?.kind, "consensus");
  assert.match(hint?.line ?? "", /办成了/);
  assert.equal(hint?.href, "/issue/i-1/room");
});

test("回访：进行中按阶段说人话，休会显示阶段报告", () => {
  const watching = pickRevisit({
    archive: { watching: [{ id: "i-2", title: "停车位", current_stage: "POSITIONING", updated_at: "2026-12-24T10:00:00Z" }] },
  });
  assert.equal(watching?.kind, "watching");
  assert.match(watching?.line ?? "", /提出主张/);
  assert.equal(watching?.href, "/issue/i-2/room");

  const paused = pickRevisit({
    archive: { paused: [{ id: "i-3", title: "宠物公约", current_stage: "PAUSED_REPORT" }] },
  });
  assert.equal(paused?.kind, "paused");
  assert.match(paused?.line ?? "", /休会/);
});

test("回访：没有议题时回落到真实履约任务，已完成优先于待办", () => {
  const done = pickRevisit({
    tasks: [
      { id: "t-1", issue_id: "i-9", issue_title: "电梯维保", description: "补齐比价单", status: "pending" },
      { id: "t-2", issue_id: "i-9", issue_title: "电梯维保", description: "公示报价", status: "done" },
    ],
  });
  assert.equal(done?.kind, "task");
  assert.match(done?.line ?? "", /已完成/);
  assert.equal(done?.href, "/me");

  const pending = pickRevisit({
    tasks: [
      {
        id: "t-3",
        issue_id: "i-9",
        issue_title: "电梯维保",
        description: "补齐比价单",
        status: "pending",
        due_date: "2026-12-30T00:00:00Z",
      },
    ],
  });
  assert.match(pending?.line ?? "", /还没完成/);
  assert.match(pending?.line ?? "", /2026-12-30/);
});

/* ------------------------------ 语音降级 ------------------------------- */

test("语音降级：不支持识别时明确提示并保留文字输入，权限错误优先展示", () => {
  assert.equal(voiceInputHint({ supported: true }), null);
  assert.equal(voiceInputHint({ supported: false }), VOICE_UNSUPPORTED_HINT);
  assert.match(VOICE_UNSUPPORTED_HINT, /打字/);
  assert.equal(
    voiceInputHint({ supported: true, notice: "麦克风权限未开启" }),
    "麦克风权限未开启"
  );
});
