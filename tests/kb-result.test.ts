import test from "node:test";
import assert from "node:assert/strict";
import { INSUFFICIENT_EVIDENCE_MESSAGE, buildKbResponse } from "../src/lib/kb.ts";

test("无检索结果时返回 insufficient_evidence 且不生成任何内容", () => {
  const response = buildKbResponse([]);
  assert.equal(response.insufficient_evidence, true);
  assert.deepEqual(response.results, []);
  assert.equal(response.message, INSUFFICIENT_EVIDENCE_MESSAGE);
  assert.equal(INSUFFICIENT_EVIDENCE_MESSAGE, "未找到可溯源依据，建议人工核实");
});

test("没有 source_ref 的条目视为不可溯源，整体降级为无结果", () => {
  const response = buildKbResponse([
    { id: "1", layer: "case", title: "无出处条目", source_ref: "" },
  ]);
  assert.equal(response.insufficient_evidence, true);
  assert.deepEqual(response.results, []);
});

test("有溯源结果时透传条目并保留 layer 与 source_ref", () => {
  const response = buildKbResponse([
    { id: "1", layer: "normative", title: "加装电梯指导意见", source_ref: "某市政府门户 第7条", similarity: 0.83 },
  ]);
  assert.equal(response.insufficient_evidence, false);
  assert.equal(response.message, null);
  assert.equal(response.results[0].source_ref, "某市政府门户 第7条");
});
