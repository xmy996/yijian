import test from "node:test";
import assert from "node:assert/strict";
import {
  buildConsensusDraft,
  consensusConfirmationItems,
  consensusRevisionSnapshot,
  isConsensusFullyConfirmed,
  validateConsensusContent,
  type ConsensusConfirmation,
} from "../src/lib/consensus-card.ts";

function draft() {
  return buildConsensusDraft({
    bundle: {
      id: "bundle-1",
      bundle_label: "15% / 20% 折中方案",
      satisfies: [{ card_id: "card-a", condition: "低层承担 15%，高层承担 20%" }],
      unmet: [{ card_id: "card-b", condition: "低层完全不承担费用" }],
    },
    pauseMinority: [
      { opinion: "先补齐采光评估", held_by: "王阿姨", reason_not_adopted: "本次方案未附评估时限" },
    ],
    cardAuthors: { "card-a": "张大爷", "card-b": "李阿姨" },
  });
}

function allConfirmations(content: ReturnType<typeof draft>, memberIds: string[], revision = consensusRevisionSnapshot(content)): ConsensusConfirmation[] {
  return memberIds.flatMap((userId) =>
    consensusConfirmationItems(content).map((item) => ({ user_id: userId, item_key: item.key, revision }))
  );
}

test("草稿完整保留暂停少数意见与方案未满足条件，并标明真实提出方", () => {
  const content = draft();
  assert.equal(content.minority_opinions.length, 2);
  assert.equal(content.minority_opinions[0].opinion, "先补齐采光评估");
  assert.deepEqual(content.minority_opinions[1], {
    opinion: "低层完全不承担费用",
    held_by: "李阿姨",
    reason_not_adopted: "该条件未被本次所选方案包满足，作为未采纳意见完整保留，不因方案通过而删除",
  });
  assert.equal(content.source_bundle_id, "bundle-1");
});

test("确实没有少数意见时写入显式说明而不是省略字段", () => {
  const content = buildConsensusDraft({
    bundle: { id: "b", bundle_label: "方案", satisfies: [], unmet: [] },
  });
  assert.equal(content.minority_opinions.length, 1);
  assert.match(content.minority_opinions[0].reason_not_adopted, /不得以删除字段代替记录/);
  assert.equal(validateConsensusContent(content).ok, true);
});

test("删除或弱化少数意见为空数组时校验拒绝生效", () => {
  const content = draft();
  const result = validateConsensusContent({ ...content, minority_opinions: [] });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("；"), /minority_opinions 必须是非空数组/);
});

test("确认清单覆盖共识、条件、少数意见、任务与复盘安排", () => {
  const groups = new Set(consensusConfirmationItems(draft()).map((item) => item.group));
  assert.deepEqual(groups, new Set(["共识事项", "同意条件", "少数意见", "执行任务", "复盘安排"]));
});

test("每位当前成员逐项确认后才满足生效条件", () => {
  const content = draft();
  const members = ["user-a", "user-b"];
  const confirmations = allConfirmations(content, members);
  assert.equal(isConsensusFullyConfirmed(content, members, confirmations.slice(0, -1), consensusRevisionSnapshot(content)), false);
  assert.equal(isConsensusFullyConfirmed(content, members, confirmations, consensusRevisionSnapshot(content)), true);
});

test("内容编辑后旧版本全部确认自动失效", () => {
  const original = draft();
  const confirmations = allConfirmations(original, ["user-a", "user-b"]);
  const edited = { ...original, review_plan: "两周后复盘" };
  assert.notEqual(consensusRevisionSnapshot(original), consensusRevisionSnapshot(edited));
  assert.equal(
    isConsensusFullyConfirmed(edited, ["user-a", "user-b"], confirmations, consensusRevisionSnapshot(edited)),
    false
  );
});

test("系统生成同意方名单不会篡改已确认内容的版本", () => {
  const content = draft();
  const confirmed = { ...content, agreeing_parties: ["张大爷", "李阿姨"] };
  assert.equal(consensusRevisionSnapshot(content), consensusRevisionSnapshot(confirmed));
});

test("确认期间新增当前成员后必须等待新成员逐项确认", () => {
  const content = draft();
  const confirmations = allConfirmations(content, ["user-a", "user-b"]);
  assert.equal(
    isConsensusFullyConfirmed(content, ["user-a", "user-b", "user-c"], confirmations, consensusRevisionSnapshot(content)),
    false
  );
});

test("执行任务必须写明责任方，日期只接受明确日期或待定", () => {
  const content = draft();
  const missingOwner = validateConsensusContent({
    ...content,
    tasks: [{ description: "复盘", assignee_type: "", due_date: null }],
  });
  assert.equal(missingOwner.ok, false);
  const badDate = validateConsensusContent({
    ...content,
    tasks: [{ description: "复盘", assignee_type: "居委会", due_date: "下周" }],
  });
  assert.equal(badDate.ok, false);
});
