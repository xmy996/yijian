import test from "node:test";
import assert from "node:assert/strict";
import {
  activeDelegations,
  canRepresent,
  describeDelegation,
  latestDelegationByDelegator,
  normalizeDelegationScope,
  validateDelegation,
  type DelegationRecord,
} from "../src/lib/delegation.ts";

test("委托：不能委托给自己，也不能委托给非成员", () => {
  assert.equal(
    validateDelegation({ delegatorId: "a", delegateId: "a", memberIds: ["a", "b"] }).ok,
    false
  );
  const outsider = validateDelegation({ delegatorId: "a", delegateId: "c", memberIds: ["a", "b"] });
  assert.equal(outsider.ok, false);
  if (!outsider.ok) assert.equal(outsider.code, "DELEGATE_NOT_MEMBER");
  assert.equal(validateDelegation({ delegatorId: "a", delegateId: "b", memberIds: ["a", "b"] }).ok, true);
});

test("委托：每个委托人以其最后一条记录为准，撤销后立即失效", () => {
  const records: DelegationRecord[] = [
    { delegator_id: "a", delegate_id: "b", scope: "vote", status: "active" },
    { delegator_id: "a", delegate_id: "b", scope: "vote", status: "revoked" },
  ];
  assert.equal(canRepresent(records, "a", "b"), false);
  assert.equal(activeDelegations(records).length, 0);
  assert.equal(latestDelegationByDelegator(records).get("a")?.status, "revoked");
});

test("委托：只有当前生效的受托人才能代表委托人表态", () => {
  const records: DelegationRecord[] = [
    { delegator_id: "a", delegate_id: "b", scope: "vote", status: "active" },
    { delegator_id: "c", delegate_id: "b", scope: "vote", status: "active" },
  ];
  assert.equal(canRepresent(records, "a", "b"), true);
  assert.equal(canRepresent(records, "a", "c"), false);
  assert.equal(canRepresent(records, "c", "b"), true);
  assert.equal(activeDelegations(records).length, 2);
});

test("委托：范围归一化与展示文案", () => {
  assert.equal(normalizeDelegationScope("all"), "all");
  assert.equal(normalizeDelegationScope(undefined), "vote");
  const text = describeDelegation(
    { delegator_id: "a", delegate_id: "b", scope: "vote", status: "active" },
    new Map([
      ["a", "张阿姨"],
      ["b", "李叔"],
    ])
  );
  assert.match(text, /张阿姨 → 李叔/);
  assert.match(text, /委托投票/);
});
