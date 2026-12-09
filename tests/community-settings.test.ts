import test from "node:test";
import assert from "node:assert/strict";
import {
  formatRegionAddress,
  formatUserLocationAddress,
  formatUserLocationShort,
  normalizeCommunitySettingsInput,
  normalizeUserLocationInput,
} from "../src/lib/community-settings.ts";

test("社区设置：空输入合法，字段清空但结构完整", () => {
  const result = normalizeCommunitySettingsInput({});
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.name, "");
    assert.deepEqual(result.value.buildings, []);
  }
});

test("社区设置：小区名称至少 2 个字", () => {
  const result = normalizeCommunitySettingsInput({ name: "A" });
  assert.equal(result.ok, false);
});

test("社区设置：首尾空白被 trim", () => {
  const result = normalizeCommunitySettingsInput({ name: "  锦绣江南  " });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.value.name, "锦绣江南");
});

test("社区设置：楼栋去重、trim、过滤空值", () => {
  const result = normalizeCommunitySettingsInput({ buildings: ["1号楼", " 1号楼 ", "2号楼", "", "  "] });
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.value.buildings, ["1号楼", "2号楼"]);
});

test("社区设置：楼栋超过 60 个报错", () => {
  const many = Array.from({ length: 61 }, (_, index) => `${index + 1}号楼`);
  const result = normalizeCommunitySettingsInput({ buildings: many });
  assert.equal(result.ok, false);
});

test("社区设置：楼栋不是数组报错", () => {
  const result = normalizeCommunitySettingsInput({ buildings: "1号楼" });
  assert.equal(result.ok, false);
});

test("地址拼接：按省市区街道社区依次拼接，忽略空值", () => {
  assert.equal(
    formatRegionAddress({ province: "浙江省", city: "杭州市", district: "", street: "灵隐街道", community_label: "灵隐社区" }),
    "浙江省 杭州市 灵隐街道 灵隐社区"
  );
  assert.equal(formatRegionAddress({}), "");
});

test("居民定位：小区名必填，缺省被拒绝", () => {
  assert.equal(normalizeUserLocationInput({}).ok, false);
  assert.equal(normalizeUserLocationInput({ community_name: " " }).ok, false);
});

test("居民定位：小区名至少 2 个字", () => {
  assert.equal(normalizeUserLocationInput({ community_name: "A" }).ok, false);
  assert.equal(normalizeUserLocationInput({ community_name: "阳光花园" }).ok, true);
});

test("居民定位：首尾空白被 trim，楼栋选填", () => {
  const result = normalizeUserLocationInput({
    province: " 浙江省 ",
    community_name: "  阳光花园小区  ",
    building: " 3号楼 ",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.province, "浙江省");
    assert.equal(result.value.community_name, "阳光花园小区");
    assert.equal(result.value.building, "3号楼");
  }
});

test("居民定位：完整地址拼接成 6 层 + 楼栋，空值跳过", () => {
  const address = formatUserLocationAddress({
    province: "浙江省",
    city: "杭州市",
    district: "西湖区",
    street: "灵隐街道",
    community_label: "灵隐社区",
    community_name: "阳光花园小区",
    building: "3号楼",
  });
  assert.equal(address, "浙江省 杭州市 西湖区 灵隐街道 灵隐社区 阳光花园小区 3号楼");

  const partial = formatUserLocationAddress({
    province: "浙江省",
    city: "",
    district: "西湖区",
    community_name: "阳光花园小区",
  });
  assert.equal(partial, "浙江省 西湖区 阳光花园小区");
});

test("居民定位：短标签为「小区 · 楼栋」，无楼栋只显示小区", () => {
  assert.equal(formatUserLocationShort({ community_name: "阳光花园小区", building: "3号楼" }), "阳光花园小区 · 3号楼");
  assert.equal(formatUserLocationShort({ community_name: "阳光花园小区" }), "阳光花园小区");
  assert.equal(formatUserLocationShort({ community_name: "", building: "3号楼" }), "3号楼");
});
