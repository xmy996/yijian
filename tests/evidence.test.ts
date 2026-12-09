import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, computeEvidence, sha256Hex, shortHash, verifyEvidenceHash } from "../src/lib/evidence.ts";

test("证据链：规范化序列化对键顺序不敏感", () => {
  const a = canonicalJson({ b: 1, a: { d: [2, 3], c: "x" } });
  const b = canonicalJson({ a: { c: "x", d: [2, 3] }, b: 1 });
  assert.equal(a, b);
});

test("证据链：SHA-256 输出符合已知向量", async () => {
  const hex = await sha256Hex("abc");
  assert.equal(hex, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("证据链：同一份核心数据得到相同指纹，改动后指纹变化", async () => {
  const base = {
    scope: "minutes" as const,
    subject_id: "issue-1",
    actor_id: "user-1",
    at: "2026-12-08T10:00:00.000Z",
    data: { title: "加装电梯", items: ["先补偿低层", "费用按层分摊"] },
  };
  const first = await computeEvidence(base);
  const again = await computeEvidence({ ...base, data: { items: ["先补偿低层", "费用按层分摊"], title: "加装电梯" } });
  assert.equal(first.hash, again.hash);

  const tampered = await computeEvidence({
    ...base,
    data: { title: "加装电梯", items: ["先补偿低层", "费用按户平均分摊"] },
  });
  assert.notEqual(first.hash, tampered.hash);
  assert.equal(verifyEvidenceHash(first.hash, tampered.hash), false);
  assert.equal(verifyEvidenceHash(first.hash, first.hash), true);
});

test("证据链：短指纹便于界面展示", () => {
  assert.equal(shortHash("abcdefghijklmnopqrstuvwxyz", 8), "abcdefgh…");
  assert.equal(shortHash("short", 16), "short");
});
