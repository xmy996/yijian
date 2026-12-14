import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCompanionBriefs,
  buildEmotionalCare,
  buildTacticalDraft,
  buildTaskNudge,
  guessSubtext,
  isEmotionalOutburst,
  needsEmotionalCare,
  summarizePublicMessage,
} from "../src/lib/companion-advisor.ts";
import { normalizeCompanionName } from "../src/lib/companion-name.ts";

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

test("情绪升级识别：攻击性与绝对化表达命中，正常主张不误伤", () => {
  assert.equal(isEmotionalOutburst("这帮人真自私，我绝对不同意"), true);
  assert.equal(isEmotionalOutburst("他们根本不讲理，没得谈"), true);
  assert.equal(isEmotionalOutburst("只要补偿写清楚，我就同意"), false);
  assert.equal(isEmotionalOutburst("我想先补充一条采光数据"), false);
});

test("高情商战术草稿：先承认对方关切，再说影响和条件，且不带标签词", () => {
  const draft = buildTacticalDraft();
  assert.match(draft, /我理解大家想尽快推进/);
  assert.match(draft, /影响/);
  assert.match(draft, /只要.*写清楚/);
  assert.doesNotMatch(draft, /自私|恶心|无赖|不讲理/);
});

test("专属昵称会清理空白、限制长度并拒绝危险括号", () => {
  assert.equal(normalizeCompanionName("  小   智  "), "小 智");
  assert.equal(normalizeCompanionName("阿福"), "阿福");
  assert.equal(normalizeCompanionName("<script>"), null);
  assert.equal(normalizeCompanionName("   "), null);
  assert.equal(normalizeCompanionName("一二三四五六七八九十甲乙丙丁")?.length, 12);
});

test("情绪低落与刚吵完架都会触发私域关怀，普通讨论不误伤", () => {
  assert.equal(needsEmotionalCare("刚才吵了一架，我现在心里很难受"), true);
  assert.equal(needsEmotionalCare("我觉得有点委屈"), true);
  assert.equal(needsEmotionalCare("这帮人真自私"), true);
  assert.equal(needsEmotionalCare("我想先核对预算和维保责任"), false);
  const care = buildEmotionalCare();
  assert.equal(care.href, "/community");
  assert.match(care.message, /喝口水/);
});

test("一句话速读保守概括公开发言，不推断人品或对错", () => {
  assert.equal(summarizePublicMessage("王阿姨", "这个新车位离楼栋也太远了，老人走过去很不方便"), "王阿姨在抱怨车位太远。");
  assert.match(summarizePublicMessage("李叔", "施工结束后电梯由谁维保？"), /维保由谁负责/);
  assert.match(summarizePublicMessage("邻居", "我希望先把施工时间写清楚"), /核心意思是/);
  assert.equal(summarizePublicMessage("邻居", "   "), "邻居这条发言没有可概括的文字。");
});

test("任务催办草稿包含真实议题、事项和期限，不虚构完成进度", () => {
  const draft = buildTaskNudge({
    issueTitle: "3号楼加装电梯",
    description: "收集低层住户签字",
    dueDate: "2026-12-20",
  });
  assert.match(draft, /3号楼加装电梯/);
  assert.match(draft, /收集低层住户签字/);
  assert.match(draft, /还缺相关邻居的签字确认/);
  assert.match(draft, /2026-12-20/);
  assert.match(draft, /有不方便的地方请直接告诉我/);
});
