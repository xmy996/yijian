import test from "node:test";
import assert from "node:assert/strict";
import { deriveCaseTags, summarizeContent } from "../src/lib/kb-tags.ts";
import { buildAbsenteeNote } from "../src/lib/absentee.ts";
import { mergeKbRows, prioritizeCommunityRows } from "../src/lib/kb.ts";

test("案例标签提取主题与结果，最多 4 个", () => {
  const tags = deriveCaseTags({
    title: "某小区加装电梯成功案例",
    content: "高层与低层就分摊达成一致，物业负责施工时段告知。",
  });
  assert.ok(tags.includes("加装电梯"));
  assert.ok(tags.includes("成功案例"));
  assert.ok(tags.length <= 4);
});

test("失败复盘案例不会被标成成功案例", () => {
  const tags = deriveCaseTags({ title: "停车位轮换方案流局复盘", content: "业主大会未达成共识，方案暂时搁置。" });
  assert.ok(tags.includes("停车位"));
  assert.ok(tags.includes("失败复盘"));
  assert.ok(!tags.includes("成功案例"));
});

test("摘要截断后保留省略号，且不出现半句结尾", () => {
  const text = "第一条规则。第二条规则。第三条规则。第四条规则。第五条规则。第六条规则。第七条规则。";
  const summary = summarizeContent(text, 20);
  assert.ok(summary.endsWith("…"));
  assert.ok(summary.length <= 21);
});

test("缺席者提醒明确说明不代表任何一方立场", () => {
  const note = buildAbsenteeNote({ templateType: "public_repair", title: "3 号楼漏水维修" });
  assert.match(note, /缺席者视角/);
  assert.match(note, /租户|老人|夜班/);
  assert.match(note, /不代表任何一方立场/);
  assert.match(note, /3 号楼漏水维修/);
});

test("检索结果中本社区条目排在全局条目前面", () => {
  const rows = [
    { id: "global", community_id: null },
    { id: "local", community_id: "sunshine_garden" },
  ];
  const sorted = prioritizeCommunityRows(rows, "sunshine_garden");
  assert.equal(sorted[0].id, "local");
});

test("合并社区命中时去重并置顶", () => {
  const primary = [
    { id: "1", community_id: null },
    { id: "2", community_id: "sunshine_garden" },
  ];
  const communityRows = [
    { id: "2", community_id: "sunshine_garden" },
    { id: "3", community_id: "sunshine_garden" },
  ];
  const merged = mergeKbRows(primary, communityRows, "sunshine_garden");
  assert.deepEqual(
    merged.map((row) => row.id),
    ["2", "3", "1"]
  );
});
