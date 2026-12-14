import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBuildingAlerts,
  buildBuildingBoard,
  buildingFor,
  statusForIssue,
  type BuildingIssueInput,
} from "../src/lib/dashboard-visual.ts";
import {
  buildPhotoFallback,
  buildPhotoIssueCard,
  normalizePhotoAnalysis,
  photoIssueDraft,
  photoIssueReplyText,
  guessPhotoIssueType,
} from "../src/lib/photo-intake.ts";
import {
  EVIDENCE_REQUIRED_MESSAGE,
  evaluateEvidenceGate,
  isPhotoEvidenceRequired,
} from "../src/lib/photo-evidence.ts";
import { normalizeCommunitySettingsInput } from "../src/lib/community-settings.ts";

function issueInput(partial: Partial<BuildingIssueInput> & { id: string }): BuildingIssueInput {
  return {
    title: partial.title ?? "测试议题",
    stage: partial.stage ?? "POSITIONING",
    messages: partial.messages ?? 6,
    hours_silent: partial.hours_silent ?? 2,
    id: partial.id,
  };
}

test("大屏沙盘：活跃 / 转冷 / 静默 / 卡住 四档判定", () => {
  assert.equal(statusForIssue(issueInput({ id: "a", hours_silent: 3 })), "active");
  assert.equal(statusForIssue(issueInput({ id: "b", hours_silent: 30 })), "warn");
  assert.equal(statusForIssue(issueInput({ id: "c", hours_silent: 90 })), "risk");
  assert.equal(statusForIssue(issueInput({ id: "d", hours_silent: 2, stage: "PAUSED" })), "risk");
  assert.equal(statusForIssue(issueInput({ id: "e", hours_silent: 2, stage: "PAUSED_REPORT" })), "risk");
});

test("大屏沙盘：同一议题永远落在同一栋楼，楼栋板聚合出最需要被看见的状态", () => {
  const risky = issueInput({ id: "issue-静默-电梯", hours_silent: 96, messages: 1 });
  const other = issueInput({ id: "issue-活跃-停车", hours_silent: 1, messages: 20 });
  const board = buildBuildingBoard([risky, other]);
  assert.equal(board.length, 8);

  const riskyTile = board.find((tile) => tile.label === buildingFor(risky.id));
  assert.ok(riskyTile);
  assert.equal(riskyTile.status, "risk");
  assert.equal(riskyTile.top_issue?.id, risky.id);
  assert.equal(riskyTile.risk_count, 1);

  // 没有议题的楼栋保持灰色，不能被误标成活跃
  const idleTile = board.find((tile) => tile.status === "idle");
  assert.ok(idleTile);
  assert.equal(idleTile.top_issue, null);
  assert.equal(idleTile.hours_silent, null);
});

test("大屏沙盘：无议题楼栋不会被编造数据", () => {
  const board = buildBuildingBoard([]);
  assert.equal(board.every((tile) => tile.status === "idle" && tile.messages === 0), true);
  assert.deepEqual(buildBuildingAlerts([]), []);
});

test("大屏预警：只对静默超 24 小时或卡住的议题报警，急件排前面", () => {
  const fresh = issueInput({ id: "fresh", hours_silent: 2 });
  const cold = issueInput({ id: "cold", hours_silent: 30, title: "停车位分配" });
  const dead = issueInput({ id: "dead", hours_silent: 80, title: "加装电梯费用" });
  const stalled = issueInput({ id: "stalled", hours_silent: 3, stage: "PAUSED", title: "噪音纠纷" });

  const alerts = buildBuildingAlerts([fresh, cold, dead, stalled]);
  assert.equal(alerts.some((alert) => alert.id === "fresh"), false);
  assert.equal(alerts[0].level, "danger");
  assert.equal(alerts.filter((alert) => alert.level === "danger").length >= 2, true);

  const deadAlert = alerts.find((alert) => alert.id === "dead");
  assert.ok(deadAlert);
  assert.match(deadAlert.text, /静默 80 小时/);
  assert.match(deadAlert.text, /建议催办/);
  assert.doesNotMatch(deadAlert.text, /谁对谁错|责任人/);

  const stalledAlert = alerts.find((alert) => alert.id === "stalled");
  assert.ok(stalledAlert);
  assert.match(stalledAlert.text, /休会/);
});

test("拍照即报事：视觉模型输出被收敛到白名单，非法类型直接丢弃", () => {
  const good = normalizePhotoAnalysis({
    issue_type: "漏水渗水",
    severity: "high",
    summary: "3 号楼一层楼道顶板有明显水渍，地面有积水。",
    suggested_title: "3号楼楼道顶板漏水",
  });
  assert.ok(good);
  assert.equal(good.issue_type, "漏水渗水");
  assert.equal(good.template_type, "public_repair");
  assert.equal(good.severity, "high");
  assert.equal(good.source, "ai");

  assert.equal(normalizePhotoAnalysis({ issue_type: "外星人入侵", summary: "有东西" }), null);
  assert.equal(normalizePhotoAnalysis({ issue_type: "乱堆物", summary: "" }), null);
  assert.equal(normalizePhotoAnalysis(null), null);

  // 模型给出非法模板时，回退到该类型对应的安全模板
  const repaired = normalizePhotoAnalysis({
    issue_type: "乱堆物",
    summary: "楼道拐角堆了三只纸箱和一把旧椅子。",
    template_type: "drop_table",
  });
  assert.ok(repaired);
  assert.equal(repaired.template_type, "behavior_norms");
});

test("拍照即报事：模型不可用时用图注猜类型，猜不到就如实说现场问题", () => {
  assert.equal(guessPhotoIssueType("地下车库消防通道被电动车堵了").label, "消防通道堵塞");
  assert.equal(guessPhotoIssueType("楼道堆了很多纸箱").label, "乱堆物");

  const fallback = buildPhotoFallback("三楼楼道漏水");
  assert.equal(fallback.issue_type, "漏水渗水");
  assert.equal(fallback.source, "rule");
  assert.equal(fallback.template_type, "public_repair");

  const unknown = buildPhotoFallback("");
  assert.equal(unknown.issue_type, "现场问题");
  assert.match(unknown.suggested_title, /请补充具体位置/);
});

test("拍照即报事：识别卡只问“要不要建议题”，草稿保留照片来源", () => {
  const analysis = buildPhotoFallback("楼道漏水");
  const card = buildPhotoIssueCard({
    analysis,
    attachmentMessageId: "msg-1",
    caption: "3号楼一层",
  });
  assert.match(card.reply, /【漏水渗水】/);
  assert.match(card.reply, /需要我帮你整理成正式议题吗/);
  assert.equal(photoIssueReplyText(analysis).includes("【漏水渗水】"), true);
  assert.match(card.draft.description, /现场照片/);
  assert.match(card.draft.description, /3号楼一层/);
  assert.doesNotMatch(card.reply, /我建议你|必须|应该由/);

  const draft = photoIssueDraft(analysis, "");
  assert.ok(draft.title.length <= 120);
});

test("验真模式：只在开启且属于公共维修时拦截无照片的立场卡", () => {
  assert.equal(isPhotoEvidenceRequired({ require_photo_evidence: false }, "public_repair"), false);
  assert.equal(isPhotoEvidenceRequired({ require_photo_evidence: true }, "behavior_norms"), false);
  assert.equal(isPhotoEvidenceRequired({ require_photo_evidence: true }, "public_repair"), true);
  assert.equal(isPhotoEvidenceRequired({ require_photo_evidence: true }, "elevator"), true);
  assert.equal(isPhotoEvidenceRequired(null, "public_repair"), false);

  const blocked = evaluateEvidenceGate({ required: true, hasPhoto: false });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "EVIDENCE_REQUIRED");
    assert.equal(blocked.message, EVIDENCE_REQUIRED_MESSAGE);
    assert.match(blocked.message, /现场照片/);
  }
  assert.equal(evaluateEvidenceGate({ required: true, hasPhoto: true }).ok, true);
  assert.equal(evaluateEvidenceGate({ required: false, hasPhoto: false }).ok, true);
});

test("社区设置：验真开关默认关闭，只有显式 true 才开启", () => {
  const off = normalizeCommunitySettingsInput({});
  assert.equal(off.ok, true);
  if (off.ok) assert.equal(off.value.require_photo_evidence, false);

  const on = normalizeCommunitySettingsInput({ require_photo_evidence: true });
  assert.equal(on.ok, true);
  if (on.ok) assert.equal(on.value.require_photo_evidence, true);

  const sneaky = normalizeCommunitySettingsInput({ require_photo_evidence: "yes" });
  assert.equal(sneaky.ok, true);
  if (sneaky.ok) assert.equal(sneaky.value.require_photo_evidence, false);
});
