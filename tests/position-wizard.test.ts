import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPositionTemplate,
  buildPositionWizardSummary,
  cleanWizardAnswer,
} from "../src/lib/position-wizard.ts";

test("向导回答会清理多余空白，但不改写用户含义", () => {
  assert.equal(cleanWizardAnswer("  担心   低层采光\n受到影响  "), "担心 低层采光 受到影响");
});

test("立场模板只给句式，立场、理由与条件仍留给用户填写", () => {
  const template = buildPositionTemplate();
  assert.match(template, /【同意 \/ 反对 \/ 有条件同意】/);
  assert.match(template, /因为______/);
  assert.match(template, /只要满足______/);
  assert.match(template, /我需要再商量/);
  assert.doesNotMatch(template, /我同意加装|我反对加装|\d+元/);
});

test("聊天总结只复述用户的诉求和边界，并保留最终人工确认", () => {
  const summary = buildPositionWizardSummary("担心施工噪音影响孩子休息", "仅限工作日白天施工");
  assert.match(summary, /我的主要诉求是：担心施工噪音影响孩子休息/);
  assert.match(summary, /我能接受的条件边界是：仅限工作日白天施工/);
  assert.match(summary, /愿意继续讨论/);
  assert.match(summary, /最终是否接受完整方案，仍由我亲自确认/);
  assert.doesNotMatch(summary, /我同意|我反对|补偿\d|必须接受/);
});

test("诉求或边界未回答时不生成不完整总结", () => {
  assert.equal(buildPositionWizardSummary("", "限定施工时段"), "");
  assert.equal(buildPositionWizardSummary("担心采光", "  "), "");
});
