import test from "node:test";
import assert from "node:assert/strict";
import { GRID_CSV_TEMPLATE, normalizeBuildingName, parseCsv, parseGridCsv } from "../src/lib/grid-import.ts";

test("楼栋名称归一化：3、3栋、3号楼 都识别为 3号楼", () => {
  assert.equal(normalizeBuildingName("3"), "3号楼");
  assert.equal(normalizeBuildingName("3栋"), "3号楼");
  assert.equal(normalizeBuildingName("3号楼"), "3号楼");
  assert.equal(normalizeBuildingName("7号楼"), null);
  assert.equal(normalizeBuildingName(""), null);
});

test("CSV 解析：支持 BOM、CRLF 与引号包裹的逗号", () => {
  const rows = parseCsv('\uFEFF楼栋,单元,房号,户主姓名\r\n1号楼,1,101,"张大爷, 退休"\r\n');
  assert.deepEqual(rows[0], ["楼栋", "单元", "房号", "户主姓名"]);
  assert.deepEqual(rows[1], ["1号楼", "1", "101", "张大爷, 退休"]);
});

test("模板可直接导入 3 个楼栋 / 住户", () => {
  const result = parseGridCsv(GRID_CSV_TEMPLATE);
  assert.equal(result.errors.length, 0);
  assert.equal(result.rows.length, 3);
  assert.deepEqual(result.rows[0], {
    building: "1号楼",
    unit: "1",
    room: "101",
    name: "张大爷",
    phone_tail: "1234",
  });
  assert.equal(result.rows[2].phone_tail, "");
});

test("非法楼栋与缺少姓名会被跳过并给出原因", () => {
  const result = parseGridCsv("楼栋,单元,房号,户主姓名,手机尾号\n9号楼,1,101,张三,1234\n2号楼,1,102,,5678");
  assert.equal(result.rows.length, 0);
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0], /楼栋/);
  assert.match(result.errors[1], /姓名/);
});

test("一次导入超过 200 户会被截断", () => {
  const lines = ["楼栋,单元,房号,户主姓名,手机尾号"];
  for (let index = 0; index < 230; index += 1) {
    lines.push(`1号楼,1,${100 + index},居民${index},1234`);
  }
  const result = parseGridCsv(lines.join("\n"));
  assert.equal(result.rows.length, 200);
  assert.ok(result.errors.some((error) => error.includes("200")));
});
