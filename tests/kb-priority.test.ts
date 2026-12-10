import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPolicyLead,
  deriveQueryTerms,
  extractClauseRef,
  isLocalPolicy,
  pickLocalPolicy,
} from "../src/lib/kb-priority.ts";
import type { KbResultRow } from "../src/lib/kb.ts";

const COMMUNITY = "sunshine_garden";

function row(overrides: Partial<KbResultRow>): KbResultRow {
  return {
    id: "kb-1",
    layer: "normative",
    title: "阳光花园小区停车规约",
    content: "第三条 本小区地面停车位按月轮换，停车费每车每月 60 元。",
    source_ref: "业主大会 2025 年 3 月通过",
    community_id: COMMUNITY,
    ...overrides,
  };
}

test("土规矩：把「停车费该不该涨」拆成可命中的关键词", () => {
  const terms = deriveQueryTerms("停车费该不该涨");
  assert.ok(terms.includes("停车费"), terms.join(","));
  assert.ok(terms.includes("停车"), "去掉「费」后应能命中《停车规约》");
  assert.ok(deriveQueryTerms("").length === 0);
});

test("土规矩：本小区规约排在法规之前，提示语引用真规约与条号", () => {
  const rows: KbResultRow[] = [
    row({ id: "national", title: "物业管理条例", content: "第四十九条 关于停车位的规定", community_id: null }),
    row({ id: "local", community_id: COMMUNITY }),
  ];
  const lead = buildPolicyLead(rows, COMMUNITY);
  assert.ok(lead, "应生成提示语");
  assert.ok(lead!.includes("根据咱们小区的《阳光花园小区停车规约》"), lead!);
  assert.ok(lead!.includes("第三条"), "应引用原文里真实存在的条号");
  assert.ok(lead!.includes("结合相关法律法规"), lead!);
});

test("土规矩：优先规范层，其次程序层", () => {
  const rows = [
    row({ id: "proc", layer: "procedural", title: "议事规则", content: "第五条 表决流程" }),
    row({ id: "norm", layer: "normative" }),
  ];
  assert.equal(pickLocalPolicy(rows, COMMUNITY)?.id, "norm");
});

test("土规矩：没有本小区条目时不编造提示语", () => {
  const rows = [row({ id: "national", community_id: null })];
  assert.equal(buildPolicyLead(rows, COMMUNITY), null);
  assert.equal(isLocalPolicy(rows[0], COMMUNITY), false);
});

test("土规矩：原文没有条号时，不编造「第 X 条」", () => {
  const rows = [row({ content: "本小区停车位按月轮换，停车费 60 元。", source_ref: "业主大会决议" })];
  const lead = buildPolicyLead(rows, COMMUNITY);
  assert.ok(lead);
  assert.equal(extractClauseRef("本小区停车位按月轮换"), null);
  assert.ok(!lead!.includes("第"), lead!);
});
