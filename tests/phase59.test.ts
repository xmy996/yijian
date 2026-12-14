import test from "node:test";
import assert from "node:assert/strict";
import {
  ANONYMOUS_STANCE_LABELS,
  anonymousDisplayName,
  anonymousStanceBody,
  buildTenantDemandText,
  canVoteInBallot,
  effectiveOwnership,
  normalizeAnonymousNote,
  normalizeAnonymousStance,
  normalizeOwnership,
  normalizeTenantDemandPayload,
  ownershipLabel,
  tenantDemandMinutesLine,
  votingRightOf,
} from "../src/lib/ownership.ts";
import { buildOwnershipMix } from "../src/lib/dashboard-visual.ts";
import {
  SPEECH_DIALECTS,
  dialectOption,
  inferSpeechEmotion,
  normalizeDialect,
  pickVoice,
  speechParams,
} from "../src/lib/speech-style.ts";
import { derivePollClosure } from "../src/lib/poll.ts";
import type { PollState } from "../src/lib/poll.ts";

test("产权状态：只认三选一，未设置按业主处理，租户降为诉求通道", () => {
  assert.equal(normalizeOwnership("owner"), "owner");
  assert.equal(normalizeOwnership("tenant"), "tenant");
  assert.equal(normalizeOwnership("family"), "family");
  assert.equal(normalizeOwnership("landlord"), null);
  assert.equal(normalizeOwnership(null), null);

  assert.equal(effectiveOwnership(null), "owner");
  assert.equal(votingRightOf(null), "full");
  assert.equal(votingRightOf("owner"), "full");
  assert.equal(votingRightOf("family"), "full");
  assert.equal(votingRightOf("tenant"), "voice_only");
  assert.equal(canVoteInBallot("tenant"), false);
  assert.equal(canVoteInBallot("owner"), true);
  assert.equal(ownershipLabel("tenant"), "租户");
  assert.equal(ownershipLabel(null), "未设置");
});

test("租户诉求：气泡文案保留诉求、不冒充表决结果", () => {
  const text = buildTenantDemandText("支持装电梯", "但分摊费用要按楼层递减");
  assert.match(text, /租户心声/);
  assert.match(text, /支持装电梯/);
  assert.match(text, /分摊费用/);
  assert.doesNotMatch(text, /票/);

  const noOption = buildTenantDemandText("", "");
  assert.equal(noOption, "租户心声");
});

test("红头纪要：业主票数与租户诉求分轨陈述，缺一不可", () => {
  const line = tenantDemandMinutesLine(12, 4);
  assert.equal(line, "本次表决共 12 名业主参与，同时收集到 4 条租户诉求，已作为附件留存。");
  assert.match(tenantDemandMinutesLine(0, 0), /0 名业主/);
  assert.match(tenantDemandMinutesLine(-3, -1), /0 名业主参与，同时收集到 0 条租户诉求/);
});

test("租户诉求记录：只接受 tenant_demand，缺字段不崩", () => {
  const record = normalizeTenantDemandPayload(
    { kind: "tenant_demand", option: "反对", demand: "  夜间施工太吵  " },
    "",
    "msg-1",
    "2026-01-01T00:00:00Z"
  );
  assert.ok(record);
  assert.equal(record.option, "反对");
  assert.equal(record.demand, "夜间施工太吵");
  assert.equal(record.anonymous, false);

  assert.equal(normalizeTenantDemandPayload({ kind: "poll_vote" }, ""), null);
  assert.equal(normalizeTenantDemandPayload(null), null);
  const fallbackBody = normalizeTenantDemandPayload({ kind: "tenant_demand" }, "支持方案二", "m", "t");
  assert.ok(fallbackBody);
  assert.equal(fallbackBody.demand, "支持方案二");
});

test("匿名表态：署名只有楼栋，不携带姓名；非法倾向被拒绝", () => {
  assert.equal(normalizeAnonymousStance("support")?.stance, "support");
  assert.equal(normalizeAnonymousStance("maybe"), null);
  assert.equal(normalizeAnonymousNote("  不想得罪邻居，但真的受不了  "), "不想得罪邻居，但真的受不了");
  assert.equal(normalizeAnonymousNote(""), null);
  assert.equal(normalizeAnonymousNote("x".repeat(300))?.length, 120);

  const body = anonymousStanceBody("oppose", "太吵了");
  assert.equal(body, "反对：太吵了");
  assert.equal(anonymousStanceBody("neutral", null), "无所谓");
  assert.equal(ANONYMOUS_STANCE_LABELS.support, "支持");
  assert.equal(anonymousDisplayName("3号楼"), "3号楼 · 匿名邻居");
  assert.equal(anonymousDisplayName(""), "社区 · 匿名邻居");
  assert.doesNotMatch(anonymousDisplayName("3号楼"), /张|李|居民/);
});

test("大屏双轨：租户在说、业主不发声时给出隐患提示", () => {
  const mix = buildOwnershipMix([
    { building: "3号楼", ownership: "tenant" },
    { building: "3号楼", ownership: "tenant" },
    { building: "3号楼", ownership: "owner" },
    { building: "5号楼", ownership: "tenant" },
    { building: "5号楼", ownership: "tenant" },
    { building: "5号楼", ownership: "family" },
    { building: "7号楼", ownership: "owner" },
  ]);

  assert.equal(mix["3号楼"].owners, 1);
  assert.equal(mix["3号楼"].tenants, 2);
  assert.equal(mix["3号楼"].warning, false);
  assert.equal(mix["5号楼"].warning, true);
  assert.equal(mix["5号楼"].tenant_share, 67);
  assert.equal(mix["7号楼"].tenants, 0);
  assert.equal(mix["7号楼"].warning, false);
});

test("方言播报：只认三种口音，找不到对应语音时回退不报错", () => {
  assert.equal(normalizeDialect("cantonese"), "cantonese");
  assert.equal(normalizeDialect("sichuan"), "sichuan");
  assert.equal(normalizeDialect("english"), "mandarin");
  assert.equal(dialectOption("cantonese").lang, "zh-HK");
  assert.equal(SPEECH_DIALECTS.length, 3);

  const voices = [
    { name: "Microsoft Huihui", lang: "zh-CN" },
    { name: "Sinji (Hong Kong Cantonese)", lang: "zh-HK" },
    { name: "Tom", lang: "en-US" },
  ];
  assert.equal(pickVoice(voices, "cantonese")?.name, "Sinji (Hong Kong Cantonese)");
  assert.equal(pickVoice(voices, "mandarin")?.name, "Microsoft Huihui");
  assert.equal(pickVoice([{ name: "Tom", lang: "en-US" }], "sichuan"), null);
});

test("情感化播报：庆祝更高、安抚更慢、预警略快，关闭后统一平稳", () => {
  assert.equal(inferSpeechEmotion("太好了，这件事终于谈拢了"), "celebrate");
  assert.equal(inferSpeechEmotion("别急，慢慢说，先休息一下"), "soothe");
  assert.equal(inferSpeechEmotion("注意，3号楼已静默 80 小时"), "alert");
  assert.equal(inferSpeechEmotion("今天下午三点开会"), "neutral");

  const celebrate = speechParams("celebrate");
  const soothe = speechParams("soothe");
  const alert = speechParams("alert");
  assert.ok(celebrate.pitch > soothe.pitch);
  assert.ok(soothe.rate < celebrate.rate);
  assert.ok(alert.rate > 1);

  const flat = speechParams("celebrate", false);
  assert.deepEqual(flat, { rate: 0.95, pitch: 1 });
});

test("表决计票：租户诉求不进入赞成率，仍可正常判定共识", () => {
  const base: PollState = {
    issue_id: "issue-1",
    title: "是否加装电梯",
    definition: { question: "是否加装", options: ["支持", "反对"], multi: false },
    results: [
      { index: 0, option: "支持", count: 8 },
      { index: 1, option: "反对", count: 1 },
    ],
    my_votes: [],
    total_voters: 9,
    owner_voter_count: 9,
    member_count: 14,
    owner_member_count: 9,
    closed: false,
    closure_type: null,
    consensus_threshold: 0.7,
    is_host: false,
    is_member: true,
    winner_index: 0,
    voting_role: "owner",
    voting_right: "full",
    can_vote: true,
    tenant_demands: [
      { id: "d1", option: "支持", demand: "希望费用按楼层分摊", anonymous: false, at: "2026-01-01" },
    ],
    tenant_demand_count: 1,
    my_demand: null,
  };
  assert.equal(derivePollClosure(base), "closed_with_consensus");

  // 若把 5 条租户诉求误算进票数，赞成率会被稀释到 8/14，这里确认不会发生
  const diluted = { ...base, total_voters: 14, owner_voter_count: 14 };
  assert.equal(derivePollClosure(diluted), "closed_without_consensus");
  assert.equal(derivePollClosure(base), "closed_with_consensus");
});
