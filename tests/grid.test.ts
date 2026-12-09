import test from "node:test";
import assert from "node:assert/strict";
import {
  issueVisibleToBuilding,
  normalizeBuildings,
  scopeLabel,
  sharesBuilding,
  validateIssueScope,
} from "../src/lib/grid.ts";

test("网格：楼栋选项去重并过滤非法值", () => {
  assert.deepEqual(normalizeBuildings(["1号楼", "1号楼", "9号楼", 3]), ["1号楼"]);
  assert.deepEqual(normalizeBuildings(undefined), []);
});

test("网格：楼栋级议题必须至少选一个楼栋", () => {
  const invalid = validateIssueScope("building", []);
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.code, "BUILDING_REQUIRED");
  const valid = validateIssueScope("building", ["3号楼"]);
  assert.equal(valid.ok, true);
  if (valid.ok) assert.deepEqual(valid.buildings, ["3号楼"]);
  const community = validateIssueScope("community", ["3号楼"]);
  assert.equal(community.ok, true);
  if (community.ok) assert.deepEqual(community.buildings, []);
});

test("网格：楼栋级议题只对同楼栋居民与发起人可见", () => {
  const base = {
    scope: "building" as const,
    buildings: ["3号楼"],
    createdBy: "host",
    userId: "resident",
  };
  assert.equal(issueVisibleToBuilding({ ...base, userBuilding: "3号楼" }), true);
  assert.equal(issueVisibleToBuilding({ ...base, userBuilding: "1号楼" }), false);
  assert.equal(issueVisibleToBuilding({ ...base, userBuilding: "" }), false);
  assert.equal(
    issueVisibleToBuilding({ ...base, userId: "host", userBuilding: "1号楼" }),
    true
  );
  assert.equal(
    issueVisibleToBuilding({
      scope: "community",
      buildings: [],
      createdBy: "host",
      userId: "resident",
      userBuilding: "",
    }),
    true
  );
});

test("网格：AI 检索时只排除其他楼栋，不排除全小区议题", () => {
  const current = { scope: "building" as const, buildings: ["3号楼"] };
  assert.equal(sharesBuilding(current, { scope: "building", buildings: ["3号楼"] }), true);
  assert.equal(sharesBuilding(current, { scope: "building", buildings: ["1号楼"] }), false);
  assert.equal(sharesBuilding(current, { scope: "community", buildings: [] }), true);
  assert.equal(sharesBuilding({ scope: "community", buildings: [] }, current), true);
});

test("网格：范围展示文案", () => {
  assert.equal(scopeLabel("community", []), "全小区可见");
  assert.equal(scopeLabel("building", ["3号楼"]), "3号楼 专属");
  assert.equal(scopeLabel("building", []), "楼栋级");
});
