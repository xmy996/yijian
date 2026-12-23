import test from "node:test";
import assert from "node:assert/strict";
import { makeActionCard, type ActionCard } from "../src/lib/agent-router.ts";
import {
  authorizePatrolActor,
  buildPatrolResponse,
  buildPatrolSummary,
  getTodayPatrol,
  patrolDateInShanghai,
  runDailyPatrol,
  type AgentJob,
  type PatrolSummary,
} from "../src/lib/server/agent-patrol.ts";

type AdminArg = Parameters<typeof runDailyPatrol>[0];

interface JobRow {
  id: string;
  community_id: string;
  job_type: string;
  job_date: string;
  status: "queued" | "running" | "done" | "failed";
  result: unknown;
  created_at: string;
  finished_at: string | null;
}

function makeCards(): ActionCard[] {
  return [
    makeActionCard({
      id: "overdue-task-1",
      agent: "fidelity",
      kind: "nudge",
      tone: "urgent",
      title: "逾期 11 天 · 公示维修基金余额",
      detail: "催办话术已起草",
      requires_confirmation: true,
    }),
    makeActionCard({
      id: "precedents-pending",
      agent: "knowledge",
      kind: "review",
      tone: "review",
      title: "有 1 条新判例待人工核实",
      detail: "待核实",
      requires_confirmation: true,
    }),
    makeActionCard({
      id: "kb-auto",
      agent: "knowledge",
      kind: "kb_answer",
      tone: "action",
      title: "可直接查看的知识条目",
      detail: "只读",
      requires_confirmation: false,
    }),
  ];
}

function createMockAdmin(options: { raceOnInsert?: (rows: JobRow[]) => void } = {}) {
  const rows: JobRow[] = [];
  const audits: Array<Record<string, unknown>> = [];
  let racePending = options.raceOnInsert;

  function jobsQuery() {
    let mode: "select" | "insert" | "update" = "select";
    let insertRow: Record<string, unknown> | null = null;
    let patch: Record<string, unknown> | null = null;
    const filters: Array<[string, unknown]> = [];

    const matches = (row: JobRow) =>
      filters.every(([col, value]) => (row as unknown as Record<string, unknown>)[col] === value);

    const executeSingle = (single: boolean) => {
      if (mode === "insert" && insertRow) {
        if (racePending) {
          racePending(rows);
          racePending = undefined;
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        }
        const same = rows.find(
          (row) =>
            row.community_id === insertRow?.community_id &&
            row.job_type === insertRow?.job_type &&
            row.job_date === insertRow?.job_date
        );
        if (same) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        }
        const now = new Date().toISOString();
        const row: JobRow = {
          id: String(insertRow.id ?? crypto.randomUUID()),
          community_id: String(insertRow.community_id),
          job_type: String(insertRow.job_type),
          job_date: String(insertRow.job_date),
          status: insertRow.status as JobRow["status"],
          result: insertRow.result ?? null,
          created_at: now,
          finished_at: (insertRow.finished_at as string | null) ?? null,
        };
        rows.push(row);
        return { data: row, error: null };
      }
      if (mode === "update" && patch) {
        const target = rows.find((row) => matches(row));
        if (!target) return { data: null, error: { message: "not found" } };
        Object.assign(target, patch);
        return { data: target, error: null };
      }
      const list = rows.filter((row) => matches(row));
      if (single) {
        return list.length === 1
          ? { data: list[0], error: null }
          : { data: null, error: { message: "not single" } };
      }
      return { data: list[0] ?? null, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(row: Record<string, unknown>) {
        mode = "insert";
        insertRow = row;
        return builder;
      },
      update(p: Record<string, unknown>) {
        mode = "update";
        patch = p;
        return builder;
      },
      eq(col: string, value: unknown) {
        filters.push([col, value]);
        return builder;
      },
      single() {
        return Promise.resolve(executeSingle(true));
      },
      maybeSingle() {
        return Promise.resolve(executeSingle(false));
      },
    };
    return builder;
  }

  const admin = {
    from(table: string) {
      if (table === "agent_jobs") return jobsQuery();
      if (table === "audit_logs") {
        return {
          insert: async (payload: Record<string, unknown>) => {
            audits.push(payload);
            return { error: null };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
  return { admin: admin as unknown as AdminArg, rows, audits };
}

const DAY1 = new Date("2026-12-22T23:30:00Z"); // Asia/Shanghai 2026-12-23 07:30
const DAY2 = new Date("2026-12-23T16:00:00Z"); // Asia/Shanghai 2026-12-24 00:00

test("patrolDateInShanghai 按 Asia/Shanghai 计算日期（跨 UTC 日界）", () => {
  assert.equal(patrolDateInShanghai(new Date("2026-12-22T15:59:59Z")), "2026-12-22");
  assert.equal(patrolDateInShanghai(new Date("2026-12-22T16:00:00Z")), "2026-12-23");
  assert.equal(patrolDateInShanghai(DAY1), "2026-12-23");
});

test("buildPatrolSummary 摘要结构稳定：total / top_card / counts", () => {
  const summary = buildPatrolSummary(makeCards());
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.top_card, {
    id: "overdue-task-1",
    kind: "nudge",
    title: "逾期 11 天 · 公示维修基金余额",
    priority: 0,
  });
  assert.deepEqual(summary.counts, {
    overdue: 1,
    pending_confirm: 2,
    active: 1,
    total: 3,
  });
});

test("buildPatrolSummary 空卡片时 top_card 为 null 且计数归零", () => {
  const summary = buildPatrolSummary([]);
  assert.equal(summary.total, 0);
  assert.equal(summary.top_card, null);
  assert.deepEqual(summary.counts, { overdue: 0, pending_confirm: 0, active: 0, total: 0 });
});

test("首次运行：规则计算并写入 done 任务", async () => {
  const { admin, rows } = createMockAdmin();
  let calls = 0;
  const run = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => {
      calls += 1;
      return makeCards();
    },
  });
  assert.equal(calls, 1);
  assert.equal(run.reused, false);
  assert.equal(run.job.status, "done");
  assert.equal(run.job.job_type, "daily_director_patrol");
  assert.equal(run.job.job_date, "2026-12-23");
  assert.ok(run.job.finished_at);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "done");
  assert.equal((run.job.result as PatrolSummary).total, 3);
});

test("同日第二次调用：reused=true、同一个 job_id、只保留 1 行且不再计算", async () => {
  const { admin, rows } = createMockAdmin();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    return makeCards();
  };
  const first = await runDailyPatrol(admin, "sunshine_garden", { now: DAY1, loadCards: loader });
  const second = await runDailyPatrol(admin, "sunshine_garden", {
    now: new Date("2026-12-23T02:00:00Z"), // 同日 Asia/Shanghai 10:00
    loadCards: loader,
  });
  assert.equal(first.reused, false);
  assert.equal(second.reused, true);
  assert.equal(second.job.id, first.job.id);
  assert.equal(rows.length, 1);
  assert.equal(calls, 1);
});

test("跨天重新计算：新的一天生成新记录", async () => {
  const { admin, rows } = createMockAdmin();
  const first = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => makeCards(),
  });
  const next = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY2,
    loadCards: async () => makeCards().slice(0, 1),
  });
  assert.equal(next.reused, false);
  assert.equal(next.job.job_date, "2026-12-24");
  assert.notEqual(next.job.id, first.job.id);
  assert.equal(rows.length, 2);
  assert.equal((next.job.result as PatrolSummary).total, 1);
});

test("audit_logs 只写一次，且包含摘要与 job_id", async () => {
  const { admin, audits } = createMockAdmin();
  const loader = async () => makeCards();
  const first = await runDailyPatrol(admin, "sunshine_garden", { now: DAY1, loadCards: loader });
  await runDailyPatrol(admin, "sunshine_garden", { now: DAY1, loadCards: loader });
  assert.equal(audits.length, 1);
  const log = audits[0];
  assert.equal(log.action, "director_patrol");
  assert.equal(log.target_type, "community");
  const meta = log.metadata as Record<string, unknown>;
  assert.equal(meta.community_id, "sunshine_garden");
  assert.equal(meta.job_id, first.job.id);
  assert.equal(meta.total, 3);
  assert.deepEqual(meta.counts, { overdue: 1, pending_confirm: 2, active: 1, total: 3 });
});

test("loadDirectorCards 失败：记录 failed 与错误摘要，不抛到页面", async () => {
  const { admin, rows, audits } = createMockAdmin();
  const run = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => {
      throw new Error("director cards unavailable");
    },
  });
  assert.equal(run.job.status, "failed");
  assert.equal(run.reused, false);
  assert.match(String((run.job.result as { error?: string }).error), /director cards unavailable/);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "failed");
  assert.equal(audits.length, 0);
});

test("失败后同日重试成功：复用同一行更新为 done 并写审计", async () => {
  const { admin, rows, audits } = createMockAdmin();
  const failed = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => {
      throw new Error("temporary failure");
    },
  });
  assert.equal(failed.job.status, "failed");
  const ok = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => makeCards(),
  });
  assert.equal(ok.job.status, "done");
  assert.equal(ok.job.id, failed.job.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "done");
  assert.equal(audits.length, 1);
});

test("并发唯一冲突：回读已有 done 记录，不报错不重复插入", async () => {
  const { admin, rows, audits } = createMockAdmin({
    raceOnInsert: (list) => {
      list.push({
        id: "job-concurrent",
        community_id: "sunshine_garden",
        job_type: "daily_director_patrol",
        job_date: "2026-12-23",
        status: "done",
        result: { total: 0, top_card: null, counts: { overdue: 0, pending_confirm: 0, active: 0, total: 0 } },
        created_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
      });
    },
  });
  const run = await runDailyPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => makeCards(),
  });
  assert.equal(run.reused, true);
  assert.equal(run.job.id, "job-concurrent");
  assert.equal(rows.length, 1);
  assert.equal(audits.length, 0);
});

test("getTodayPatrol：已有当天记录直接返回，不再触发计算", async () => {
  const { admin, rows } = createMockAdmin();
  await runDailyPatrol(admin, "sunshine_garden", { now: DAY1, loadCards: async () => makeCards() });
  let calls = 0;
  const today = await getTodayPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => {
      calls += 1;
      return makeCards();
    },
  });
  assert.equal(today.reused, true);
  assert.equal(today.job.job_date, "2026-12-23");
  assert.equal(rows.length, 1);
  assert.equal(calls, 0);
});

test("getTodayPatrol：不存在当天记录时触发一次并写入", async () => {
  const { admin, rows, audits } = createMockAdmin();
  let calls = 0;
  const today = await getTodayPatrol(admin, "sunshine_garden", {
    now: DAY1,
    loadCards: async () => {
      calls += 1;
      return makeCards();
    },
  });
  assert.equal(calls, 1);
  assert.equal(today.reused, false);
  assert.equal(today.job.status, "done");
  assert.equal(rows.length, 1);
  assert.equal(audits.length, 1);
});

test("权限校验：未登录返回 401，非管理员 / 未选社区 / 跨社区返回 403", () => {
  assert.deepEqual(authorizePatrolActor({ userId: null, role: "admin", access: { communityId: "sunshine_garden" } }), {
    ok: false,
    status: 401,
    error: "UNAUTHORIZED",
    message: "请先登录",
  });
  const nonAdmin = authorizePatrolActor({
    userId: "u1",
    role: "resident",
    access: { communityId: "sunshine_garden", needsCommunity: false },
  });
  assert.equal(nonAdmin.ok, false);
  if (!nonAdmin.ok) {
    assert.equal(nonAdmin.status, 403);
    assert.equal(nonAdmin.error, "FORBIDDEN");
  }
  const noCommunity = authorizePatrolActor({
    userId: "u1",
    role: "admin",
    access: { communityId: null, needsCommunity: true },
  });
  assert.equal(noCommunity.ok, false);
  if (!noCommunity.ok) assert.equal(noCommunity.status, 403);
  const cross = authorizePatrolActor({
    userId: "u1",
    role: "admin",
    access: { communityId: "sunshine_garden" },
    requestedCommunityId: "xingfu_li",
  });
  assert.equal(cross.ok, false);
  if (!cross.ok) {
    assert.equal(cross.status, 403);
    assert.equal(cross.error, "CROSS_COMMUNITY");
  }
  const allowed = authorizePatrolActor({
    userId: "u1",
    role: "facilitator",
    access: { communityId: "sunshine_garden" },
    requestedCommunityId: "sunshine_garden",
  });
  assert.deepEqual(allowed, { ok: true, communityId: "sunshine_garden" });
});

test("POST/GET 返回结构：重复调用返回同一 job_id，agent_jobs 只有 1 行", async () => {
  const { admin, rows } = createMockAdmin();
  const loader = async () => makeCards();
  const post = buildPatrolResponse(await runDailyPatrol(admin, "sunshine_garden", { now: DAY1, loadCards: loader }));
  const get = buildPatrolResponse(await getTodayPatrol(admin, "sunshine_garden", { now: DAY1, loadCards: loader }));
  assert.deepEqual(Object.keys(post).sort(), ["job_date", "job_id", "result", "reused"].sort());
  assert.equal(post.job_id, get.job_id);
  assert.equal(post.job_date, "2026-12-23");
  assert.equal(post.result, get.result);
  assert.equal(rows.length, 1);
});
