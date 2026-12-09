import test from "node:test";
import assert from "node:assert/strict";
import { buildCommunityExport } from "../src/lib/export-data.ts";

const base = {
  community: { id: "c1", name: "梧桐里社区" },
  issues: [
    {
      id: "i1",
      title: "加装电梯",
      template_type: "public_repair",
      current_stage: "CLOSED",
      closure_type: "closed_with_consensus",
      created_at: "2026-01-01T00:00:00.000Z",
      closed_at: "2026-02-01T00:00:00.000Z",
    },
    {
      id: "i2",
      title: "停车位轮换",
      template_type: "resource_allocation",
      current_stage: "POSITIONING",
      closure_type: null,
      created_at: "2026-03-01T00:00:00.000Z",
      closed_at: null,
    },
  ],
  consensus: [
    {
      issue_id: "i1",
      status: "confirmed",
      confirmed_at: "2026-02-01T00:00:00.000Z",
      content: {
        consensus_items: ["先补偿低层采光损失", "费用按楼层分摊"],
        conditions: ["补偿到账后开工"],
        minority_opinions: [
          { opinion: "担心施工噪音", held_by: "1号楼低层", reason_not_adopted: "已约定错峰施工" },
        ],
      },
    },
  ],
  tasks: [
    { issue_id: "i1", description: "公示补偿方案", assignee: "u1", due_date: "2026-02-10", status: "done" },
  ],
  evidence: [
    {
      target_id: "i1",
      metadata: { scope: "minutes", hash: "abc123", at: "2026-02-01T10:00:00.000Z", actor_id: "u0" },
    },
    {
      target_id: "i1",
      metadata: { scope: "covenant", hash: "def456", at: "2026-02-02T10:00:00.000Z", actor_id: "u0" },
    },
  ],
};

test("社区导出：按议题聚合谈拢卡、纪要核心与数据指纹", () => {
  const payload = buildCommunityExport(base as never, "2026-12-08T00:00:00.000Z");
  assert.equal(payload.format, "yijian.community.export.v1");
  assert.equal(payload.issue_count, 2);

  const first = payload.issues[0];
  assert.equal(first.title, "加装电梯");
  assert.deepEqual(first.consensus?.consensus_items, ["先补偿低层采光损失", "费用按楼层分摊"]);
  assert.equal(first.minutes_core.minority_opinions.length, 1);
  assert.equal(first.minutes_core.tasks.length, 1);
  assert.equal((first.evidence as Record<string, { hash: string }>).minutes.hash, "abc123");
  assert.equal((first.evidence as Record<string, { hash: string }>).covenant.hash, "def456");

  const second = payload.issues[1];
  assert.equal(second.consensus, null);
  assert.deepEqual(second.minutes_core.tasks, []);
  assert.deepEqual(second.evidence, {});
});

test("社区导出：无共识时也能安全导出，不抛错", () => {
  const payload = buildCommunityExport(
    { ...base, consensus: [], tasks: [], evidence: [] } as never,
    "2026-12-08T00:00:00.000Z"
  );
  assert.equal(payload.issues.length, 2);
  assert.equal(payload.issues[0].consensus, null);
});
