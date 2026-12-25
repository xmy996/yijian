import test from "node:test";
import assert from "node:assert/strict";
import {
  HANDOFF_AGENTS,
  TRIGGER_LABELS,
  listHandoffs,
  recordHandoff,
  recordHandoffOnce,
  setHandoffStatus,
  type Handoff,
  type HandoffInput,
  type HandoffStatus,
} from "../src/lib/agent-handoff.ts";

type AdminArg = Parameters<typeof recordHandoff>[0];

interface HandoffRow extends Handoff {
  community_id: string;
}

function createMockAdmin() {
  const handoffs: HandoffRow[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  class HandoffQuery {
    private mode: "select" | "insert" | "update" = "select";
    private insertRow: Record<string, unknown> | null = null;
    private patch: Record<string, unknown> | null = null;
    private filters: Array<{ kind: "eq" | "gte" | "contains"; col: string; value: unknown }> = [];
    private orderBy: { col: string; ascending: boolean } | null = null;
    private limitN: number | null = null;

    insert(row: Record<string, unknown>) {
      this.mode = "insert";
      this.insertRow = row;
      return this;
    }
    update(patch: Record<string, unknown>) {
      this.mode = "update";
      this.patch = patch;
      return this;
    }
    select() {
      return this;
    }
    eq(col: string, value: unknown) {
      this.filters.push({ kind: "eq", col, value });
      return this;
    }
    gte(col: string, value: unknown) {
      this.filters.push({ kind: "gte", col, value });
      return this;
    }
    contains(col: string, value: unknown) {
      this.filters.push({ kind: "contains", col, value });
      return this;
    }
    order(col: string, opts?: { ascending?: boolean }) {
      this.orderBy = { col, ascending: opts?.ascending !== false };
      return this;
    }
    limit(n: number) {
      this.limitN = n;
      return this;
    }

    private matches(row: HandoffRow): boolean {
      return this.filters.every((filter) => {
        const value = (row as unknown as Record<string, unknown>)[filter.col];
        if (filter.kind === "eq") return value === filter.value;
        if (filter.kind === "gte") return String(value ?? "") >= String(filter.value ?? "");
        if (filter.kind === "contains") {
          const needle = (filter.value ?? {}) as Record<string, unknown>;
          const hay = (value ?? {}) as Record<string, unknown>;
          return Object.entries(needle).every(([key, expected]) => hay[key] === expected);
        }
        return false;
      });
    }

    private run(): { data: unknown; error: null } {
      if (this.mode === "insert" && this.insertRow) {
        const row: HandoffRow = {
          id: String(this.insertRow.id ?? crypto.randomUUID()),
          community_id: String(this.insertRow.community_id),
          issue_id: (this.insertRow.issue_id as string | null) ?? null,
          run_id: (this.insertRow.run_id as string | null) ?? null,
          seq: Number(this.insertRow.seq),
          from_agent: this.insertRow.from_agent as Handoff["from_agent"],
          to_agent: this.insertRow.to_agent as Handoff["to_agent"],
          trigger_event: String(this.insertRow.trigger_event),
          reason: String(this.insertRow.reason),
          payload: (this.insertRow.payload as Record<string, unknown>) ?? {},
          requires_confirm: Boolean(this.insertRow.requires_confirm),
          status: this.insertRow.status as HandoffStatus,
          created_at: new Date().toISOString(),
          confirmed_at: null,
          executed_at: null,
        };
        handoffs.push(row);
        return { data: row, error: null };
      }
      if (this.mode === "update" && this.patch) {
        const targets = handoffs.filter((row) => this.matches(row));
        for (const row of targets) Object.assign(row, this.patch);
        return { data: targets[0] ?? null, error: null };
      }
      let rows = handoffs.filter((row) => this.matches(row));
      if (this.orderBy) {
        const { col, ascending } = this.orderBy;
        rows = rows.slice().sort((a, b) => {
          const av = (a as unknown as Record<string, unknown>)[col];
          const bv = (b as unknown as Record<string, unknown>)[col];
          return ascending ? Number(av) - Number(bv) : Number(bv) - Number(av);
        });
      }
      if (this.limitN !== null) rows = rows.slice(0, this.limitN);
      return { data: rows, error: null };
    }

    maybeSingle() {
      const result = this.run();
      const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data;
      return Promise.resolve({ data, error: null });
    }
    single() {
      const result = this.run();
      const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data;
      return Promise.resolve({ data, error: null });
    }
    then(resolve: (value: { data: unknown; error: null }) => unknown) {
      return Promise.resolve(this.run()).then(resolve);
    }
  }

  const admin = {
    from(table: string) {
      if (table === "agent_handoffs") return new HandoffQuery();
      if (table === "audit_logs") {
        return {
          insert: async (row: Record<string, unknown> | Array<Record<string, unknown>>) => {
            if (Array.isArray(row)) auditLogs.push(...row);
            else auditLogs.push(row);
            return { error: null };
          },
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  };
  return { admin: admin as unknown as AdminArg, handoffs, auditLogs };
}

function input(overrides: Partial<HandoffInput> = {}): HandoffInput {
  return {
    communityId: "sunshine_garden",
    issueId: "issue-1",
    fromAgent: "human",
    toAgent: "xiaoyi",
    triggerEvent: "issue_launch_requested",
    reason: "居民提出议题线索，交给小议整理",
    ...overrides,
  };
}

test("常量：7 个交接角色与触发事件中文标签齐全（含服务窗接力）", () => {
  assert.deepEqual(HANDOFF_AGENTS, ["xiaoyi", "companion", "director", "knowledge", "compliance", "fidelity", "human"]);
  for (const trigger of [
    "issue_launch_requested",
    "precedent_lookup_done",
    "issue_create_confirm",
    "redline_blocked_before_close",
    "task_overdue_detected",
    "kb_query_requested",
    "compliance_check_requested",
    "fidelity_check_requested",
    "companion_draft_requested",
  ]) {
    assert.ok(TRIGGER_LABELS[trigger], `${trigger} 缺中文标签`);
  }
  for (const label of Object.values(TRIGGER_LABELS)) assert.ok(label.length > 0);
});

test("recordHandoff：同一议题 seq 自增", async () => {
  const { admin, handoffs } = createMockAdmin();
  const first = await recordHandoff(admin, input());
  const second = await recordHandoff(admin, input({ triggerEvent: "issue_create_confirm" }));
  assert.equal(first?.seq, 1);
  assert.equal(second?.seq, 2);
  assert.equal(handoffs.length, 2);
});

test("recordHandoff：不同议题 seq 各自从 1 开始", async () => {
  const { admin } = createMockAdmin();
  const a = await recordHandoff(admin, input({ issueId: "issue-a" }));
  const b = await recordHandoff(admin, input({ issueId: "issue-b" }));
  assert.equal(a?.seq, 1);
  assert.equal(b?.seq, 1);
});

test("recordHandoff：第 7 步被拒、返回 null，并向 audit_logs 写入 handoff_chain_limit", async () => {
  const { admin, handoffs, auditLogs } = createMockAdmin();
  for (let i = 0; i < 6; i += 1) {
    const row = await recordHandoff(admin, input());
    assert.ok(row);
  }
  const seventh = await recordHandoff(admin, input({ triggerEvent: "task_overdue_detected" }));
  assert.equal(seventh, null);
  assert.equal(handoffs.length, 6);
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, "handoff_chain_limit");
  assert.equal((auditLogs[0].metadata as Record<string, unknown>).issue_id, "issue-1");
  assert.equal((auditLogs[0].metadata as Record<string, unknown>).trigger_event, "task_overdue_detected");
});

test("recordHandoff：to_agent=human 强制 requires_confirm=true", async () => {
  const { admin } = createMockAdmin();
  const row = await recordHandoff(admin, input({ fromAgent: "xiaoyi", toAgent: "human", requiresConfirm: false }));
  assert.equal(row?.requires_confirm, true);
  const nonHuman = await recordHandoff(admin, input({ fromAgent: "human", toAgent: "xiaoyi", requiresConfirm: false }));
  assert.equal(nonHuman?.requires_confirm, false);
});

test("recordHandoff：payload 序列化超过 2048 字节直接拒绝（不截断）", async () => {
  const { admin, handoffs } = createMockAdmin();
  await assert.rejects(
    () => recordHandoff(admin, input({ payload: { big: "x".repeat(2100) } })),
    /HANDOFF_PAYLOAD_TOO_LARGE/
  );
  assert.equal(handoffs.length, 0);
});

test("recordHandoff：payload 未超过 2048 字节允许写入并保留原值", async () => {
  const { admin } = createMockAdmin();
  const row = await recordHandoff(admin, input({ payload: { note: "ok", nested: { n: 1 } } }));
  assert.deepEqual(row?.payload, { note: "ok", nested: { n: 1 } });
});

test("recordHandoff：非法 from_agent / to_agent 拒绝", async () => {
  const { admin, handoffs } = createMockAdmin();
  await assert.rejects(
    () => recordHandoff(admin, input({ fromAgent: "unknown" as never })),
    /INVALID_HANDOFF_AGENT/
  );
  await assert.rejects(
    () => recordHandoff(admin, input({ toAgent: "nobody" as never })),
    /INVALID_HANDOFF_AGENT/
  );
  assert.equal(handoffs.length, 0);
});

test("setHandoffStatus：pending→confirmed→executed 合法并写入时间戳", async () => {
  const { admin } = createMockAdmin();
  const row = await recordHandoff(admin, input({ fromAgent: "xiaoyi", toAgent: "human" }));
  assert.ok(row);
  const confirmed = await setHandoffStatus(admin, row.id, "confirmed");
  assert.equal(confirmed.status, "confirmed");
  assert.ok(confirmed.confirmed_at);
  assert.equal(confirmed.executed_at, null);
  const executed = await setHandoffStatus(admin, row.id, "executed");
  assert.equal(executed.status, "executed");
  assert.ok(executed.executed_at);
});

test("setHandoffStatus：pending→rejected / pending→skipped / confirmed→rejected 合法", async () => {
  const { admin } = createMockAdmin();
  const a = await recordHandoff(admin, input());
  assert.ok(a);
  assert.equal((await setHandoffStatus(admin, a.id, "rejected")).status, "rejected");

  const b = await recordHandoff(admin, input());
  assert.ok(b);
  assert.equal((await setHandoffStatus(admin, b.id, "skipped")).status, "skipped");

  const c = await recordHandoff(admin, input());
  assert.ok(c);
  await setHandoffStatus(admin, c.id, "confirmed");
  const rejected = await setHandoffStatus(admin, c.id, "rejected");
  assert.equal(rejected.status, "rejected");
  assert.ok(rejected.confirmed_at);
});

test("setHandoffStatus：非法流转抛错（pending→executed / confirmed→skipped / 终态再流转）", async () => {
  const { admin } = createMockAdmin();
  const a = await recordHandoff(admin, input());
  assert.ok(a);
  await assert.rejects(() => setHandoffStatus(admin, a.id, "executed"), /INVALID_HANDOFF_TRANSITION/);

  await setHandoffStatus(admin, a.id, "confirmed");
  await assert.rejects(() => setHandoffStatus(admin, a.id, "skipped"), /INVALID_HANDOFF_TRANSITION/);
  await setHandoffStatus(admin, a.id, "executed");
  await assert.rejects(() => setHandoffStatus(admin, a.id, "rejected"), /INVALID_HANDOFF_TRANSITION/);
});

test("setHandoffStatus：记录不存在抛 HANDOFF_NOT_FOUND", async () => {
  const { admin } = createMockAdmin();
  await assert.rejects(() => setHandoffStatus(admin, "missing-id", "confirmed"), /HANDOFF_NOT_FOUND/);
});

test("recordHandoffOnce：同 issue + trigger + dedupe_key 12 小时内不重复写", async () => {
  const { admin, handoffs } = createMockAdmin();
  const first = await recordHandoffOnce(admin, input({ triggerEvent: "task_overdue_detected" }), "dedupe-key-1");
  const second = await recordHandoffOnce(admin, input({ triggerEvent: "task_overdue_detected" }), "dedupe-key-1");
  assert.ok(first);
  assert.equal(second?.id, first.id);
  assert.equal(handoffs.length, 1);
  assert.equal(first?.payload.dedupe_key, "dedupe-key-1");
});

test("recordHandoffOnce：不同 dedupe_key 或不同 trigger 会分别写入", async () => {
  const { admin, handoffs } = createMockAdmin();
  await recordHandoffOnce(admin, input({ triggerEvent: "task_overdue_detected" }), "key-a");
  await recordHandoffOnce(admin, input({ triggerEvent: "task_overdue_detected" }), "key-b");
  await recordHandoffOnce(admin, input({ triggerEvent: "issue_create_confirm" }), "key-a");
  assert.equal(handoffs.length, 3);
});

test("recordHandoffOnce：12 小时窗口外同 key 会重新写入", async () => {
  const { admin, handoffs } = createMockAdmin();
  const first = await recordHandoffOnce(admin, input({ triggerEvent: "task_overdue_detected" }), "old-key");
  assert.ok(first);
  handoffs[0].created_at = new Date(Date.now() - 13 * 3600 * 1000).toISOString();
  const second = await recordHandoffOnce(admin, input({ triggerEvent: "task_overdue_detected" }), "old-key");
  assert.notEqual(second?.id, first.id);
  assert.equal(handoffs.length, 2);
});

test("listHandoffs：按 seq 升序返回", async () => {
  const { admin } = createMockAdmin();
  await recordHandoff(admin, input());
  await recordHandoff(admin, input({ triggerEvent: "precedent_lookup_done" }));
  await recordHandoff(admin, input({ triggerEvent: "issue_create_confirm" }));
  const rows = await listHandoffs(admin, "issue-1");
  assert.deepEqual(rows.map((row) => row.seq), [1, 2, 3]);
  assert.deepEqual(rows.map((row) => row.trigger_event), [
    "issue_launch_requested",
    "precedent_lookup_done",
    "issue_create_confirm",
  ]);
});

test("listHandoffs：只返回指定议题的交接记录", async () => {
  const { admin } = createMockAdmin();
  await recordHandoff(admin, input({ issueId: "issue-1" }));
  await recordHandoff(admin, input({ issueId: "issue-2" }));
  const rows = await listHandoffs(admin, "issue-1");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].issue_id, "issue-1");
});
