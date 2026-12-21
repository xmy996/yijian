import test from "node:test";
import assert from "node:assert/strict";
import {
  UNBOUND_BUILDING,
  filterInviteCandidates,
  inviteBuildingOptions,
  inviteEmptyMessage,
  inviteRoleOptions,
  pickInviteCandidates,
} from "../src/lib/issue-invite-list.ts";

const community = [
  { id: "a", display_name: "甲", building: "1号楼", role_label: "普通居民" },
  { id: "b", display_name: "乙", building: "2号楼", role_label: "租户" },
  { id: "c", display_name: "丙", building: "", role_label: "主持人" },
  { id: "d", display_name: "丁", building: "1号楼", role_label: "普通居民" },
  { id: "e", display_name: "戊", building: "2号楼", role_label: "普通居民" },
];

test("可邀请列表 = 社区已加入成员 − 已在议题群 − 已发送待确认邀请", () => {
  const list = pickInviteCandidates(community, {
    currentMemberIds: ["a"],
    pendingInviteeIds: ["b"],
    excludeUserId: "c",
  });
  assert.deepEqual(
    list.map((item) => item.id),
    ["d", "e"],
    "已在议题群、已邀请待确认、邀请人自己都不应出现在可邀请列表"
  );
});

test("筛选组合不会误伤：楼栋、角色、未绑定楼栋都能筛出", () => {
  const options = inviteBuildingOptions(community);
  assert.deepEqual(options, ["1号楼", "2号楼", UNBOUND_BUILDING]);
  assert.deepEqual(inviteRoleOptions(community), ["普通居民", "主持人", "租户"]);

  assert.deepEqual(
    filterInviteCandidates(community, { building: "1号楼", roleLabel: "普通居民" }).map((item) => item.id),
    ["a", "d"]
  );
  assert.deepEqual(
    filterInviteCandidates(community, { building: "", roleLabel: "租户" }).map((item) => item.id),
    ["b"]
  );
  assert.deepEqual(
    filterInviteCandidates(community, { building: UNBOUND_BUILDING, roleLabel: "" }).map((item) => item.id),
    ["c"]
  );
  assert.equal(filterInviteCandidates(community, { building: "9号楼", roleLabel: "" }).length, 0);
});

test("空列表提示明确：区分全部已在群与筛选无结果", () => {
  assert.equal(inviteEmptyMessage({ totalCandidates: 2, filteredCount: 1, hasFilters: true }), null);
  assert.equal(
    inviteEmptyMessage({ totalCandidates: 0, filteredCount: 0, hasFilters: false }),
    "当前社区成员都已在本议题群中"
  );
  assert.equal(
    inviteEmptyMessage({ totalCandidates: 0, filteredCount: 0, hasFilters: false, pendingCount: 2 }),
    "当前社区成员都已在本议题群中，已发出的邀请正在等对方确认"
  );
  assert.equal(
    inviteEmptyMessage({ totalCandidates: 3, filteredCount: 0, hasFilters: true }),
    "筛选条件下暂时没有符合的邻居，试试清除筛选"
  );
});
