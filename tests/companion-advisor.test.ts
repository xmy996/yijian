import assert from "node:assert/strict";
import test from "node:test";
import { buildCompanionBriefs, guessSubtext } from "../src/lib/companion-advisor.ts";

const base = {
  current: { id: "i-now", title: "3号楼加装电梯费用分摊", template_type: "elevator" },
  concern_domains: ["采光", "费用分摊"],
  value_tags: ["公平", "透明"],
  history: [] as Array<{ id: string; title: string; template_type?: string | null }>,
  concessions: [] as Array<{ issue_id: string; concession: string }>,
};

test("关注领域命中当前议题时给出风险提示", () => {
  const briefs = buildCompanionBriefs(base);
  assert.equal(briefs.length, 1);
  assert.equal(briefs[0].kind, "risk");
  assert.match(briefs[0].title, /费用分摊/);
  assert.ok(briefs[0].query);
});

test("同小区相似历史议题会被翻出来", () => {
  const briefs = buildCompanionBriefs({
    ...base,
    concern_domains: [],
    history: [{ id: "i-old", title: "2号楼加装电梯分摊方案" }],
  });
  const historyBrief = briefs.find((item) => item.kind === "history");
  assert.ok(historyBrief);
  assert.match(historyBrief!.detail, /2号楼加装电梯/);
});

test("上次做过让步时提醒这次别急着再让", () => {
  const briefs = buildCompanionBriefs({
    ...base,
    concern_domains: [],
    concessions: [{ issue_id: "i-old", concession: "同意降低低层补偿金额" }],
  });
  const concession = briefs.find((item) => item.kind === "concession");
  assert.ok(concession);
  assert.match(concession!.detail, /降低低层补偿金额/);
});

test("没有画像时返回空简报，不编造", () => {
  const briefs = buildCompanionBriefs({
    current: { id: "x", title: "宠物牵绳" },
    concern_domains: [],
    value_tags: [],
    history: [],
    concessions: [],
  });
  assert.deepEqual(briefs, []);
});

test("潜台词推测区分面子、钱与程序，且标注为推测", () => {
  assert.match(guessSubtext("你这是什么态度，太不给我们面子了"), /被尊重/);
  assert.match(guessSubtext("这钱怎么分摊？我可不吃亏"), /怕自己吃亏/);
  assert.match(guessSubtext("依据哪一条？谁签字？"), /担责任/);
  const generic = guessSubtext("我觉得还行吧");
  assert.match(generic, /推测/);
});
