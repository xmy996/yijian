import test from "node:test";
import assert from "node:assert/strict";
import { buildExperienceCard, type ExperienceInput } from "../src/lib/experience-card.ts";

function baseInput(patch: Partial<ExperienceInput["issue"]> = {}, extra: Partial<ExperienceInput> = {}): ExperienceInput {
  return {
    issue: {
      id: "11111111-2222-3333-4444-555555555555",
      title: "关于加装电梯的协商",
      description: "低层住户担心采光与费用分摊。",
      template_type: "public_repair",
      closure_type: "closed_with_consensus",
      current_stage: "CLOSED",
      consensus_threshold: 0.7,
      created_at: "2026-01-01T00:00:00.000Z",
      closed_at: "2026-01-20T00:00:00.000Z",
      ...patch,
    },
    template_label: "公共维修（漏水 / 管道等）",
    consensus: {
      items: ["先做 2 号楼试点", "费用按楼层系数分摊"],
      conditions: ["低层住户不出资", "施工避开午休"],
      minority: [{ opinion: "高层住户认为分摊比例偏高", held_by: "3 楼住户", reason_not_adopted: "经复核楼层系数符合小区惯例" }],
      status: "confirmed",
    },
    pause: null,
    bundleLabels: ["分期加装", "整栋加装"],
    publishedCardCount: 5,
    taskCount: 2,
    ...extra,
  };
}

test("经验卡片：有共识结案包含最终解法、共识事项与少数意见", () => {
  const card = buildExperienceCard(baseInput());
  assert.equal(card.outcome, "success");
  assert.match(card.title, /^【AI复盘】/);
  assert.match(card.content, /【最终解法】/);
  assert.match(card.content, /先做 2 号楼试点/);
  assert.match(card.content, /高层住户认为分摊比例偏高/);
  assert.match(card.content, /历时约 19 天/);
  assert.ok(card.source_ref.includes("11111111"), "来源应包含议题 ID，便于幂等去重");
});

test("经验卡片：未达成共识时写失败原因，不假装有共识", () => {
  const card = buildExperienceCard(
    baseInput(
      { closure_type: "closed_without_consensus", current_stage: "CLOSED" },
      {
        consensus: null,
        pause: { trigger_reason: "连续三轮无新增信息", unresolved: ["费用分摊比例"], missing_info: "维修基金余额" },
      }
    )
  );
  assert.equal(card.outcome, "failure");
  assert.match(card.content, /【失败 \/ 搁置原因】/);
  assert.match(card.content, /未达到预设共识阈值/);
  assert.match(card.content, /维修基金余额/);
  assert.doesNotMatch(card.content, /最终共识：/);
});

test("经验卡片：休会搁置保留关键缺口与建议", () => {
  const card = buildExperienceCard(
    baseInput(
      { closure_type: null, current_stage: "PAUSED_REPORT", closed_at: null },
      {
        consensus: null,
        pause: { trigger_reason: "关键事实缺失", unresolved: ["施工影响范围"], missing_info: "第三方结构鉴定" },
      }
    )
  );
  assert.equal(card.outcome, "paused");
  assert.match(card.content, /休会搁置/);
  assert.match(card.content, /第三方结构鉴定/);
  assert.match(card.content, /【给未来的建议】/);
});

test("经验卡片：没有少数意见时明确写“未记录”，不编造", () => {
  const card = buildExperienceCard(
    baseInput({}, { consensus: { items: ["试点"], conditions: [], minority: [], status: "confirmed" } })
  );
  assert.match(card.content, /本次未记录到未采纳的少数意见/);
});

test("经验卡片：极简表决按真实投票复盘，并列出未采纳的少数选项", () => {
  const card = buildExperienceCard(
    baseInput(
      { template_type: "quick_poll", closure_type: "closed_with_consensus" },
      {
        consensus: null,
        poll: {
          question: "停水检修选上午还是下午？",
          options: [
            { option: "上午", count: 2 },
            { option: "下午", count: 1 },
          ],
          total_voters: 3,
          member_count: 4,
          winner: "上午",
          winner_count: 2,
          winner_share: 2 / 3,
          threshold: 50,
        },
      }
    )
  );
  assert.equal(card.outcome, "success");
  assert.match(card.content, /3\/4 位成员参与投票/);
  assert.match(card.content, /最高票「上午」获 2 票/);
  assert.match(card.content, /选择「下午」的 1 人/);
  assert.doesNotMatch(card.content, /方案包盲评/);
});

test("经验卡片：极简表决平票时说明平票，不误写“没有有效投票”", () => {
  const card = buildExperienceCard(
    baseInput(
      { template_type: "quick_poll", closure_type: "closed_without_consensus" },
      {
        consensus: null,
        poll: {
          question: "选 A 还是 B？",
          options: [
            { option: "A", count: 1 },
            { option: "B", count: 1 },
          ],
          total_voters: 2,
          member_count: 2,
          winner: null,
          winner_count: 0,
          winner_share: 0,
          threshold: 50,
        },
      }
    )
  );
  assert.match(card.content, /平票/);
  assert.match(card.content, /均未被采纳|没有选项被采纳/);
  assert.doesNotMatch(card.content, /没有有效投票/);
});
