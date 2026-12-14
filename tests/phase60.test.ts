import test from "node:test";
import assert from "node:assert/strict";
import {
  canUseProcurement,
  compareCardText,
  formatMoney,
  lowestQuote,
  normalizeProcurementQuote,
  normalizeProcurementRequest,
  sortQuotes,
} from "../src/lib/procurement.ts";
import {
  emergencyNotice,
  emergencyRequired,
  evaluateEmergency,
  normalizeEmergencyAction,
} from "../src/lib/emergency.ts";
import { findingsSignature, scanRedlines } from "../src/lib/compliance-redline.ts";
import { cardRank, cardVerifyCode, maskName, verifyCardCode } from "../src/lib/community-card.ts";

test("阳光采买：只有公共维修 / 公共资金类议题可开启", () => {
  assert.equal(canUseProcurement("public_repair"), true);
  assert.equal(canUseProcurement("public_funds"), true);
  assert.equal(canUseProcurement("pet"), false);
  assert.equal(canUseProcurement(null), false);
});

test("需求说明书：预算与说明必须填清楚，非法输入被拒绝", () => {
  const ok = normalizeProcurementRequest({
    title: "3号楼外墙维修",
    scope: "铲除空鼓、重做防水与外立面涂料，验收按社区与业委会共同确认。",
    budget: 50000,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value?.budget, 50000);

  const shortScope = normalizeProcurementRequest({ title: "外墙维修", scope: "修一下", budget: 50000 });
  assert.equal(shortScope.ok, false);
  assert.ok(shortScope.errors.length > 0);

  const badBudget = normalizeProcurementRequest({
    title: "外墙维修",
    scope: "铲除空鼓并重做防水层，完工后由业主代表验收签字。",
    budget: 0,
  });
  assert.equal(badBudget.ok, false);
});

test("供应商报价：金额与工期有边界，资质可空但不能乱填", () => {
  const ok = normalizeProcurementQuote({
    vendor_name: "安心物业",
    amount: 48000,
    duration_days: 15,
    qualifications: "建筑装修二级",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value?.amount, 48000);

  assert.equal(normalizeProcurementQuote({ vendor_name: "A", amount: 1, duration_days: 3 }).ok, false);
  assert.equal(
    normalizeProcurementQuote({ vendor_name: "安心物业", amount: 48000, duration_days: 400 }).ok,
    false
  );
  assert.equal(
    normalizeProcurementQuote({ vendor_name: "安心物业", amount: -1, duration_days: 10 }).ok,
    false
  );
});

test("报价对比：按价格排序但不推荐，文案不含“建议选择”", () => {
  const quotes = [
    {
      id: "q2",
      request_id: "r1",
      vendor_name: "乙公司",
      contact: null,
      amount: 56000,
      duration_days: 20,
      qualifications: null,
      note: null,
      created_at: "2026-01-02",
    },
    {
      id: "q1",
      request_id: "r1",
      vendor_name: "甲公司",
      contact: null,
      amount: 48000,
      duration_days: 15,
      qualifications: null,
      note: null,
      created_at: "2026-01-01",
    },
  ];
  const sorted = sortQuotes(quotes);
  assert.equal(sorted[0].vendor_name, "甲公司");
  assert.equal(lowestQuote(quotes)?.amount, 48000);

  const request = {
    id: "r1",
    issue_id: "i1",
    title: "3号楼外墙维修",
    scope: "外墙防水",
    budget: 50000,
    deadline: null,
    created_at: "2026-01-01",
  };
  const text = compareCardText(request, quotes);
  assert.match(text, /已收到 2 家报价/);
  assert.match(text, /甲公司/);
  assert.match(text, /AI 不推荐任何一家/);
  assert.doesNotMatch(text, /建议选择|中标单位是/);
  assert.equal(formatMoney(48000), "¥48,000");
});

test("紧急直通车：30% 业主同意即归档，复核超 30% 时刹车", () => {
  assert.equal(emergencyRequired(10), 3);
  assert.equal(emergencyRequired(3), 1);
  assert.equal(emergencyRequired(0), 0);
  assert.equal(normalizeEmergencyAction("agree"), "agree");
  assert.equal(normalizeEmergencyAction("review"), "review");
  assert.equal(normalizeEmergencyAction("ok"), null);

  const archive = evaluateEmergency({ agrees: 3, reviews: 0, ownerCount: 10 });
  assert.equal(archive.required, 3);
  assert.equal(archive.shouldArchive, true);

  const notYet = evaluateEmergency({ agrees: 2, reviews: 0, ownerCount: 10 });
  assert.equal(notYet.shouldArchive, false);

  const blocked = evaluateEmergency({ agrees: 5, reviews: 3, ownerCount: 10 });
  assert.equal(blocked.reviewBlocked, true);
  assert.equal(blocked.shouldArchive, false);

  const already = evaluateEmergency({ agrees: 5, reviews: 0, ownerCount: 10 }, true);
  assert.equal(already.shouldArchive, false);

  assert.equal(evaluateEmergency({ agrees: 1, reviews: 0, ownerCount: 0 }).shouldArchive, false);
  assert.match(emergencyNotice("5号楼水管爆裂", "5号楼"), /🚨 紧急/);
});

test("红线扫描：维修基金修私人区域、双过半不足直接拦截", () => {
  const privateFund = scanRedlines({
    templateType: "public_funds",
    texts: ["动用维修基金为业主自家室内装修买单"],
    ownerMemberCount: 10,
    ownerParticipantCount: 8,
    budget: 50000,
    procurementQuoteCount: 2,
  });
  assert.equal(privateFund.blocked, true);
  assert.ok(privateFund.findings.some((item) => item.code === "FUND_PRIVATE_AREA"));
  assert.match(privateFund.summary, /程序违规风险/);

  const noDoubleMajority = scanRedlines({
    templateType: "public_repair",
    texts: ["使用维修基金更换单元门"],
    ownerMemberCount: 10,
    ownerParticipantCount: 3,
    budget: 20000,
    procurementQuoteCount: 3,
  });
  assert.equal(noDoubleMajority.blocked, true);
  assert.ok(noDoubleMajority.findings.some((item) => item.code === "DOUBLE_MAJORITY"));
  assert.match(findingsSignature(noDoubleMajority.findings), /DOUBLE_MAJORITY/);
});

test("红线扫描：只提醒不拦截的情况与完全通过", () => {
  const warn = scanRedlines({
    templateType: "public_repair",
    texts: ["维修 3 号楼外墙"],
    ownerMemberCount: 10,
    ownerParticipantCount: 8,
    budget: 50000,
    procurementQuoteCount: 1,
  });
  assert.equal(warn.blocked, false);
  assert.ok(warn.findings.some((item) => item.code === "NO_COMPETITIVE_BID"));

  const pass = scanRedlines({
    templateType: "public_repair",
    texts: ["维修 3 号楼外墙，两家报价公示后施工"],
    ownerMemberCount: 10,
    ownerParticipantCount: 8,
    budget: 50000,
    procurementQuoteCount: 3,
  });
  assert.equal(pass.blocked, false);
  assert.equal(pass.findings.length, 0);
  assert.match(pass.summary, /通过/);

  // 非公共议题不做双过半强制，避免误伤普通讨论
  const normalIssue = scanRedlines({
    templateType: "noise",
    texts: ["楼上晚上十点后太吵"],
    ownerMemberCount: 10,
    ownerParticipantCount: 1,
    budget: null,
    procurementQuoteCount: 0,
  });
  assert.equal(normalIssue.blocked, false);
});

test("社区数字名片：防伪码稳定可核验，积分变化会换码，昵称打码", () => {
  const code = cardVerifyCode("user-1", 42, 3);
  assert.equal(code.length, 8);
  assert.equal(verifyCardCode("user-1", 42, 3, code), true);
  assert.equal(verifyCardCode("user-1", 42, 3, code.toLowerCase()), true);
  assert.equal(verifyCardCode("user-1", 43, 3, code), false);
  assert.equal(verifyCardCode("user-2", 42, 3, code), false);

  assert.equal(maskName("张三"), "张*");
  assert.equal(maskName("张三丰"), "张*丰");
  assert.equal(maskName("欧阳娜娜"), "欧**娜");
  assert.equal(maskName(""), "居民");
  assert.equal(cardRank(0).label, "社区新邻居");
  assert.equal(cardRank(150).label, "金牌议事人");
});
