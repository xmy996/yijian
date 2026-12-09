import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GRID_TREE,
  cascadePathForCommunity,
  findNodeByPath,
  fullLocationLabel,
  getCommunityBuildings,
  getCommunityLocation,
  isValidBuildingForCommunity,
  nextLevelOptions,
  reverseGeocodeMock,
  shortLocationLabel,
} from "../src/lib/grid-locations.ts";

describe("grid-locations：15 分钟生活圈网格层级与议题关联", () => {
  it("既有三个社区都能反查到完整层级，保证原有议题数据可关联到小区层级", () => {
    for (const id of ["sunshine_garden", "xingfu_li", "cuihu_yuan"]) {
      const location = getCommunityLocation(id);
      assert.ok(location, `${id} 应在网格树中，否则既有议题无法关联层级`);
      assert.equal(location.community_id, id);
      assert.ok(location.region_names.length >= 5, `${id} 应至少含省→市→区→街道→社区 5 层`);
      assert.ok(location.buildings.length > 0, `${id} 应配置楼栋清单`);
    }
  });

  it("shortLocationLabel 输出「小区 · 楼栋」短标签", () => {
    assert.equal(shortLocationLabel("sunshine_garden", "3号楼"), "阳光花园小区 · 3号楼");
    assert.equal(shortLocationLabel("sunshine_garden", null), "阳光花园小区");
    assert.equal(shortLocationLabel("sunshine_garden", undefined), "阳光花园小区");
  });

  it("fullLocationLabel 输出从省到楼栋的完整地址链", () => {
    const full = fullLocationLabel("sunshine_garden", "3号楼");
    assert.ok(full.includes("浙江省"), full);
    assert.ok(full.includes("杭州市"), full);
    assert.ok(full.includes("阳光花园小区"), full);
    assert.ok(full.includes("3号楼"), full);
  });

  it("未在网格中的社区回退到 communityName，不抛错", () => {
    assert.doesNotThrow(() => shortLocationLabel("custom:某小区", "1号楼"));
    assert.ok(shortLocationLabel("custom:某小区").length > 0);
  });

  it("楼栋校验：正确楼栋通过，错误楼栋与空值被拒绝", () => {
    assert.equal(isValidBuildingForCommunity("sunshine_garden", "3号楼"), true);
    assert.equal(isValidBuildingForCommunity("sunshine_garden", "99号楼"), false);
    assert.equal(isValidBuildingForCommunity("sunshine_garden", ""), false);
  });

  it("getCommunityBuildings 返回该小区的楼栋清单", () => {
    const buildings = getCommunityBuildings("xingfu_li");
    assert.ok(buildings.includes("8号楼"));
    assert.ok(!buildings.includes("99号楼"));
  });

  it("级联选中态可还原：cascadePathForCommunity + findNodeByPath", () => {
    const path = cascadePathForCommunity("xingfu_li");
    assert.equal(path.length, 6, "省→市→区→街道→社区→小区 共 6 层");
    const leaf = findNodeByPath(path);
    assert.equal(leaf?.community_id, "xingfu_li");
    assert.deepEqual(findNodeByPath(["nonexistent"]), null);
  });

  it("nextLevelOptions：未选返回省，选省返回市，错误路径返回空", () => {
    assert.ok(nextLevelOptions([]).some((p) => p.code === "zhejiang"));
    assert.ok(nextLevelOptions(["zhejiang"]).some((c) => c.code === "hangzhou"));
    assert.equal(nextLevelOptions(["zhejiang", "nonexistent"]).length, 0);
  });

  it("reverseGeocodeMock：定位结果落在既有社区且带楼栋，保证自动定位流程不卡", () => {
    const result = reverseGeocodeMock(30.2467, 120.1551);
    assert.ok(getCommunityLocation(result.community_id), "定位目标必须是网格中存在的小区");
    assert.ok(result.building, "定位应解析到楼栋");
  });

  it("网格树结构：每个叶子（小区）节点都带 community_id 与非空楼栋", () => {
    function walk(nodes: typeof GRID_TREE): void {
      for (const node of nodes) {
        if (node.children && node.children.length > 0) {
          walk(node.children);
        } else {
          assert.ok(node.community_id, `叶子节点 ${node.name} 必须带 community_id`);
          assert.ok(node.buildings && node.buildings.length > 0, `叶子节点 ${node.name} 必须带楼栋`);
        }
      }
    }
    walk(GRID_TREE);
  });
});
