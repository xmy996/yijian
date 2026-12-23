import test from "node:test";
import assert from "node:assert/strict";
import {
  agentEntryEnabled,
  callAgentEntry,
  toLegacyReply,
} from "../src/lib/agent-entry-client.ts";
import type { EntryResponse } from "../src/lib/agent-entry-types.ts";
import type { ActionCard } from "../src/lib/agent-router.ts";

const sampleCard: ActionCard = {
  id: "entry-kb_query-1234",
  agent: "knowledge",
  kind: "kb_answer",
  tone: "info",
  title: "查依据（只读检索）",
  detail: "检索规范层、案例层、程序层依据。",
  requires_confirmation: false,
};

const baseResponse: EntryResponse = {
  run_id: "run-1111-2222-3333",
  scene: "kb_query",
  agent: "knowledge",
  confidence: 1,
  reply: "我来帮你查可溯源的依据。",
  cards: [sampleCard],
  steps: [{ agent: "knowledge", summary: "规则意图命中：查依据" }],
  clarify: null,
};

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

test("开关：未设置 NEXT_PUBLIC_AGENT_ENTRY 时默认开启", () => {
  const previous = process.env.NEXT_PUBLIC_AGENT_ENTRY;
  delete process.env.NEXT_PUBLIC_AGENT_ENTRY;
  try {
    assert.equal(agentEntryEnabled(), true);
  } finally {
    if (previous !== undefined) process.env.NEXT_PUBLIC_AGENT_ENTRY = previous;
  }
});

test("开关：NEXT_PUBLIC_AGENT_ENTRY=off 时返回禁用", async () => {
  await withEnvAsync("off", () => {
    assert.equal(agentEntryEnabled(), false);
    return Promise.resolve();
  });
});

test("开关关闭时 callAgentEntry 返回 null，不发起请求", async () => {
  let called = 0;
  await withEnvAsync("off", async () => {
    await withFetch(
      (async () => {
        called += 1;
        return new Response(JSON.stringify(baseResponse), { status: 200 });
      }) as typeof fetch,
      async () => {
        const res = await callAgentEntry({ surface: "resident", source: "companion", text: "帮我查依据" });
        assert.equal(res, null);
      }
    );
  });
  assert.equal(called, 0);
});

test("callAgentEntry 成功：POST /api/agent/entry，返回解析结果", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedInit = init;
        return new Response(JSON.stringify(baseResponse), { status: 200 });
      }) as typeof fetch,
      async () => {
        const res = await callAgentEntry({
          surface: "resident",
          source: "companion",
          text: "帮我查一下政策依据",
          context: { kind: "community", id: "sunshine_garden", label: "阳光花园" },
        });
        assert.deepEqual(res, baseResponse);
      }
    );
  });
  assert.equal(capturedUrl, "/api/agent/entry");
  assert.equal(capturedInit?.method, "POST");
  assert.ok(capturedInit?.signal instanceof AbortSignal);
  const body = JSON.parse(String(capturedInit?.body));
  assert.equal(body.surface, "resident");
  assert.equal(body.source, "companion");
  assert.equal(body.text, "帮我查一下政策依据");
  assert.deepEqual(body.context, { kind: "community", id: "sunshine_garden", label: "阳光花园" });
});

test("callAgentEntry：非 2xx 返回 null，不抛错", async () => {
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async () => new Response(JSON.stringify({ error: "FORBIDDEN" }), { status: 403 })) as typeof fetch,
      async () => {
        const res = await callAgentEntry({ surface: "management", source: "console", text: "今天有哪些逾期" });
        assert.equal(res, null);
      }
    );
  });
});

test("callAgentEntry：网络异常返回 null，不抛错", async () => {
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async () => {
        throw new Error("network down");
      }) as typeof fetch,
      async () => {
        const res = await callAgentEntry({ surface: "resident", source: "companion", text: "在吗" });
        assert.equal(res, null);
      }
    );
  });
});

test("callAgentEntry：请求超时中止返回 null，不抛错", async () => {
  await withEnvAsync(undefined, async () => {
    await withFetch(
      ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error("missing abort signal"));
            return;
          }
          if (signal.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        })) as typeof fetch,
      async () => {
        const res = await callAgentEntry(
          { surface: "resident", source: "companion", text: "在吗" },
          { timeoutMs: 20 }
        );
        assert.equal(res, null);
      }
    );
  });
});

test("callAgentEntry：响应不是合法 JSON 返回 null，不抛错", async () => {
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async () => new Response("not-json", { status: 200 })) as typeof fetch,
      async () => {
        const res = await callAgentEntry({ surface: "resident", source: "companion", text: "在吗" });
        assert.equal(res, null);
      }
    );
  });
});

test("callAgentEntry：响应缺少必要字段时返回 null", async () => {
  await withEnvAsync(undefined, async () => {
    await withFetch(
      (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch,
      async () => {
        const res = await callAgentEntry({ surface: "resident", source: "companion", text: "在吗" });
        assert.equal(res, null);
      }
    );
  });
});

test("toLegacyReply：规则命中的字段映射完整", () => {
  const legacy = toLegacyReply(baseResponse);
  assert.equal(legacy.agent, "knowledge");
  assert.equal(legacy.text, "我来帮你查可溯源的依据。");
  assert.deepEqual(legacy.cards, [sampleCard]);
  assert.deepEqual(legacy.suggestions, []);
  assert.equal(legacy.source, "rule");
  assert.equal(legacy.notice, null);
  assert.deepEqual(legacy.meta, {
    runId: "run-1111-2222-3333",
    scene: "kb_query",
    confidence: 1,
    steps: [{ agent: "knowledge", summary: "规则意图命中：查依据" }],
  });
});

test("toLegacyReply：模型分类命中映射为 source=ai", () => {
  const legacy = toLegacyReply({
    ...baseResponse,
    scene: "position_draft",
    agent: "companion",
    confidence: 0.86,
    steps: [{ agent: "companion", summary: "模型意图分类：position_draft（置信度 0.86）" }],
  });
  assert.equal(legacy.source, "ai");
  assert.equal(legacy.meta.confidence, 0.86);
  assert.equal(legacy.meta.scene, "position_draft");
});

test("toLegacyReply：clarify 非空时不带空行动卡，suggestions 保留澄清对象", () => {
  const clarify = { question: "你希望我帮你做哪件事？", options: ["发起议题", "查依据", "找议小伴私聊"] };
  const legacy = toLegacyReply({
    ...baseResponse,
    scene: "personal_whisper",
    agent: "companion",
    confidence: 0.4,
    cards: [sampleCard],
    steps: [{ agent: "companion", summary: "规则未命中且模型置信度不足或不可用，返回澄清卡" }],
    clarify,
  });
  assert.deepEqual(legacy.cards, []);
  assert.deepEqual(legacy.suggestions, [clarify]);
  assert.equal(legacy.source, "rule");
  assert.equal(legacy.notice, null);
});

test("toLegacyReply：允许 clarify 的 options 直接转成可点击 suggestion 文本", () => {
  const clarify = { question: "你想做什么？", options: ["查依据", "发起议题"] };
  const legacy = toLegacyReply({ ...baseResponse, clarify, cards: [] });
  const labels = legacy.suggestions.flatMap((item) => (typeof item === "string" ? [item] : item.options));
  assert.deepEqual(labels, ["查依据", "发起议题"]);
});
