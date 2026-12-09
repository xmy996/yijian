import test from "node:test";
import assert from "node:assert/strict";
import { buildPosterModel, posterFileName, wrapParagraphWithIndent, wrapText } from "../src/lib/share-poster.ts";
import { buildFallbackMediationStory, type MediationStoryEvidence, type MediationStoryFacts } from "../src/lib/mediation-story.ts";

const facts: MediationStoryFacts = {
  issue_title: "6号楼加装电梯",
  duration_days: 9,
  participant_count: 12,
  public_message_count: 26,
  position_card_count: 6,
  pause_count: 2,
  pause_reasons: ["低层补偿差距未缩小"],
  npc_questions: ["租户的维保责任写清了吗？"],
  compromise_options: ["补偿取中间值"],
  consensus_items: ["按方案 B 推进，施工前复核采光"],
  minority_opinions: ["一层住户：仍要求施工前第三方采光复核"],
  evaluation_totals: { acceptable: 8, discussable: 2, unacceptable: 0 },
  first_softening: { name: "李阿姨", text: "我愿意接受施工前复核采光。", at: "2026-12-01T08:00:00Z" },
  first_position: { name: "张师傅", text: "先算清费用再定。", at: "2026-11-28T08:00:00Z" },
  public_excerpts: [],
};

const evidence: MediationStoryEvidence = {
  message_ids: ["m1"],
  position_card_ids: ["c1"],
  pause_report_ids: ["p1"],
  trade_record_ids: [],
  consensus_card_id: "cc1",
};

test("分享长图：完整带入正文、收尾、社区名、二维码与水印", () => {
  const story = buildFallbackMediationStory(facts, evidence);
  const model = buildPosterModel(story, {
    communityName: "阳光花园小区",
    qrUrl: "http://localhost:3000/issue/i1/minutes",
  });
  assert.equal(model.community_name, "阳光花园小区");
  assert.deepEqual(model.paragraphs, story.paragraphs);
  assert.equal(model.closing, story.closing);
  assert.equal(model.qr_url, "http://localhost:3000/issue/i1/minutes");
  assert.equal(model.watermark, "议见 · 直到谈拢");
  assert.ok(model.meta.some((line) => line.includes("9 天")));
  assert.match(model.footer_note, /少数意见/);
  assert.match(model.footer_note, /发布前请核对/);
});

test("分享长图：社区名为空时使用中性占位，不冒充真实小区", () => {
  const story = buildFallbackMediationStory(facts, evidence);
  const model = buildPosterModel(story, { communityName: "  ", qrUrl: "http://x/issue/i1/minutes" });
  assert.equal(model.community_name, "我们的社区");
});

test("分享长图：按宽度逐字换行，保留显式换行", () => {
  const measure = (value: string) => value.length * 10;
  assert.deepEqual(wrapText("一二三四五六七", 30, measure), ["一二三", "四五六", "七"]);
  assert.deepEqual(wrapText("一二\n三四五", 20, measure), ["一二", "三四", "五"]);
});

test("分享长图：首字下沉时第一行更窄，后续行恢复整行", () => {
  const measure = (value: string) => value.length * 10;
  const lines = wrapParagraphWithIndent("一二三四五六七", 20, 40, measure);
  assert.deepEqual(lines, ["一二", "三四五六", "七"]);
});

test("分享长图：下载文件名去除非法字符且可读", () => {
  const story = buildFallbackMediationStory(facts, evidence);
  const name = posterFileName({ ...story, title: '6号楼/加装:电梯*"验收"' });
  assert.ok(name.startsWith("社区调停手记-"));
  assert.ok(name.endsWith(".png"));
  assert.ok(!/[\\/:*?"<>|]/.test(name));
});
