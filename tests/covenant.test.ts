import test from "node:test";
import assert from "node:assert/strict";
import { buildCovenant, clauseLabel, type CovenantInput } from "../src/lib/covenant.ts";

function baseInput(patch: Partial<CovenantInput> = {}): CovenantInput {
  return {
    community_name: "阳光花园小区",
    issue: {
      id: "11111111-2222-3333-4444-555555555555",
      title: "关于小区养宠行为的议事",
      description: "遛狗牵绳与电梯避让引发争议。",
      template_type: "behavior_norms",
      created_at: "2026-01-01T00:00:00.000Z",
      closed_at: "2026-01-20T00:00:00.000Z",
    },
    consensus: {
      items: ["遛狗必须牵绳", "大型犬乘电梯需避开高峰并戴嘴套"],
      conditions: ["物业负责在电梯张贴提示", "试行三个月后复盘"],
      agreeing_parties: ["养宠居民代表", "非养宠居民代表"],
      confirmed_at: "2026-01-19T00:00:00.000Z",
      status: "confirmed",
    },
    minority: [
      {
        opinion: "部分养宠居民认为高峰避让过于严格",
        held_by: "3 号楼养犬居民",
        reason_not_adopted: "经协商认为安全优先，先试行三个月再调整",
      },
    ],
    ...patch,
  };
}

test("社区公约：从真实共识条款逐条生成，并附少数意见", () => {
  const draft = buildCovenant(baseInput(), new Date("2026-12-08T00:00:00.000Z"));
  assert.equal(draft.title, "阳光花园小区业主公约（草案）");
  assert.equal(draft.is_draft, true);
  assert.equal(draft.clauses.length, 4);
  assert.equal(draft.clauses[0].label, "第一条");
  assert.equal(draft.clauses[0].text, "遛狗必须牵绳");
  assert.equal(draft.clauses[2].kind, "condition");
  assert.ok(draft.preamble.includes("关于小区养宠行为的议事"));
  assert.ok(draft.preamble.includes("养宠居民代表"));
  assert.ok(draft.appendix[0].includes("高峰避让过于严格"));
  assert.ok(draft.source_note.includes("审核"));
  assert.ok(draft.document_number.includes("议约字"));
});

test("社区公约：没有少数意见记录时也明确写出，而不是留空", () => {
  const draft = buildCovenant(baseInput({ minority: [] }));
  assert.equal(draft.appendix.length, 1);
  assert.ok(draft.appendix[0].includes("未发现未采纳的少数意见"));
});

test("社区公约：没有共识条款时不编造条款，且标注不具约束力", () => {
  const draft = buildCovenant(
    baseInput({ consensus: { items: [], conditions: [], agreeing_parties: [], confirmed_at: null, status: "draft" } })
  );
  assert.equal(draft.clauses.length, 0);
  assert.ok(draft.effect_text.includes("不具约束力"));
});

test("社区公约：条款编号在 20 条以内用中文数字", () => {
  assert.equal(clauseLabel(1), "第一条");
  assert.equal(clauseLabel(10), "第十条");
  assert.equal(clauseLabel(20), "第二十条");
  assert.equal(clauseLabel(21), "第21条");
});
