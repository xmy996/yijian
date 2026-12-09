export type ExperienceOutcome = "success" | "failure" | "paused";

export interface ExperienceMinority {
  opinion?: string;
  held_by?: string;
  reason_not_adopted?: string;
}

export interface ExperienceInput {
  issue: {
    id: string;
    title: string;
    description: string | null;
    template_type: string;
    closure_type: string | null;
    current_stage: string;
    consensus_threshold: number;
    created_at: string;
    closed_at: string | null;
  };
  template_label: string;
  consensus: {
    items: string[];
    conditions: string[];
    minority: ExperienceMinority[];
    status: string | null;
  } | null;
  pause: {
    trigger_reason: string;
    unresolved: string[];
    missing_info: string | null;
  } | null;
  bundleLabels: string[];
  publishedCardCount: number;
  taskCount: number;
  /** 极简表决场景的真实投票数据；普通议事议题为空 */
  poll?: {
    question: string;
    options: Array<{ option: string; count: number }>;
    total_voters: number;
    member_count: number;
    winner: string | null;
    winner_count: number;
    winner_share: number;
    threshold: number;
  } | null;
}

export interface ExperienceCardDraft {
  title: string;
  content: string;
  source_ref: string;
  outcome: ExperienceOutcome;
  template_label: string;
}

function asText(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function dateText(value: string | null | undefined): string {
  if (!value) return "时间未记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未记录";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y} 年 ${m} 月 ${d} 日`;
}

function cycleDays(created: string, closed: string | null): number | null {
  if (!closed) return null;
  const start = new Date(created).getTime();
  const end = new Date(closed).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.max(1, Math.round((end - start) / 86400000));
}

export function resolveOutcome(input: ExperienceInput): ExperienceOutcome {
  if (input.issue.closure_type === "closed_with_consensus") return "success";
  if (input.issue.closure_type === "closed_without_consensus") return "failure";
  if (input.issue.current_stage === "PAUSED_REPORT" || input.issue.current_stage === "PAUSED") return "paused";
  return "failure";
}

const OUTCOME_LABEL: Record<ExperienceOutcome, string> = {
  success: "达成共识结案",
  failure: "未达成共识结案",
  paused: "休会搁置",
};

function adviceFor(
  outcome: ExperienceOutcome,
  scene: string,
  missingInfo: string | null,
  isPoll: boolean
): string {
  if (isPoll) {
    return outcome === "success"
      ? "本次表决已完成，可直接按结果执行。执行前建议向未选中的邻居说明后续安排，把少数票的顾虑写进通知里，避免“赢了投票、输了关系”。"
      : "本次表决未形成多数结论。建议把选项按预算、时段或范围重新拆分后再投，或升级为深度议事，先让各方写下可接受条件，而不是反复投同一道题。";
  }
  if (outcome === "success") {
    return [
      `本次「${scene}」议题已经跑通一条可复用的路径：先拆分歧，再让各方写下可接受条件，最后按条件组合方案并逐项确认。`,
      "下一次遇到同类议题时，可以直接沿用本次的共识条件与任务分工，优先核对当时留下的少数意见，避免同一批人被二次忽略。",
    ].join("");
  }
  if (outcome === "paused") {
    return [
      `本次「${scene}」议题因分歧暂时搁置，属于正式产出而非失败。`,
      missingInfo
        ? `建议先补齐关键事实「${missingInfo}」，或邀请街道、物业等第三方提供权威信息后，再从休会报告继续谈。`
        : "建议先把缺失的事实、费用或政策依据补齐，再重启讨论，避免在信息不足时反复拉扯。",
    ].join("");
  }
  return [
    `本次「${scene}」议题未能在当前条件下达成共识，说明各方在核心条件上仍有原则性分歧。`,
    "建议下一次先缩小议题范围（例如只谈费用分摊，不混谈施工方案），并确保关键方在立场阶段就写下可接受边界，再进入方案组合。",
  ].join("");
}

/**
 * 用真实议题数据生成“社区经验卡片”正文，不编造任何未发生的结论。
 * 结构固定为：议题背景 / 核心冲突 / 最终解法或失败原因 / 少数意见 / 给未来的建议。
 */
export function buildExperienceCard(input: ExperienceInput): ExperienceCardDraft {
  const outcome = resolveOutcome(input);
  const template = input.issue.template_type;
  const templateText = input.template_label || template;
  const days = cycleDays(input.issue.created_at, input.issue.closed_at);
  const closedText = dateText(input.issue.closed_at ?? input.issue.created_at);
  const thresholdPct = Math.round(Number(input.issue.consensus_threshold ?? 0.7) * 100);

  const isPoll = Boolean(input.poll);
  const background = [
    `议题《${input.issue.title}》属于「${templateText}」场景，${dateText(input.issue.created_at)}发起，${closedText}${OUTCOME_LABEL[outcome]}${
      days ? `，历时约 ${days} 天` : ""
    }。`,
    input.poll
      ? `共有 ${input.poll.total_voters}/${input.poll.member_count} 位成员参与投票`
      : `共有 ${input.publishedCardCount} 位相关方发布立场卡`,
    input.bundleLabels.length > 0 ? `，形成 ${input.bundleLabels.length} 个方案包` : "",
    input.taskCount > 0 ? `，留下 ${input.taskCount} 项后续任务` : "",
    `。`,
    input.issue.description ? `背景：${input.issue.description}` : "",
  ]
    .filter(Boolean)
    .join("");

  const conflictParts: string[] = [];
  if (input.poll) {
    conflictParts.push(
      `表决问题：${input.poll.question}；候选选项：${input.poll.options.map((item) => item.option).join("、")}。`
    );
  }
  if (input.pause?.unresolved.length) {
    conflictParts.push(...input.pause.unresolved.slice(0, 4));
  }
  if (input.pause?.trigger_reason) {
    conflictParts.push(`曾因「${input.pause.trigger_reason}」暂停。`);
  }
  if (conflictParts.length === 0) {
    conflictParts.push("各方围绕“要不要做、怎么做、谁承担”提出了不同主张，核心分歧记录在立场卡与方案包中。");
  }
  const conflict = conflictParts.join("；");

  const solutionParts: string[] = [];
  if (input.poll) {
    const poll = input.poll;
    const maxCount = Math.max(0, ...poll.options.map((item) => item.count));
    if (outcome === "success" && poll.winner) {
      solutionParts.push(
        `最高票「${poll.winner}」获 ${poll.winner_count} 票，占 ${Math.round(poll.winner_share * 100)}%，达到 ${
          poll.threshold
        }% 共识线。`
      );
    } else if (poll.total_voters === 0) {
      solutionParts.push("本次表决没有有效投票，按未达成共识归档。");
    } else if (!poll.winner) {
      solutionParts.push(
        `投票出现平票（各选项最高 ${maxCount} 票），无法确定唯一最高票，按未达成共识归档。`
      );
    } else {
      solutionParts.push(
        `最高票「${poll.winner}」得票率 ${Math.round(poll.winner_share * 100)}%，未达到 ${poll.threshold}% 共识线，按未达成共识归档。`
      );
    }
  } else if (outcome === "success") {
    if (input.consensus?.items.length) {
      solutionParts.push(`最终共识：${input.consensus.items.slice(0, 6).join("；")}。`);
    } else {
      solutionParts.push("各方在方案包盲评中达到共识阈值，确认结案。");
    }
    if (input.consensus?.conditions.length) {
      solutionParts.push(`同意条件：${input.consensus.conditions.slice(0, 6).join("；")}。`);
    }
    solutionParts.push(`共识线为 ${thresholdPct}%，由系统按真实评价统计判定，AI 未替任何人投票。`);
  } else if (outcome === "paused") {
    solutionParts.push(
      input.pause?.missing_info
        ? `当前卡点：关键信息「${input.pause.missing_info}」缺失，无法继续推进，转为休会报告。`
        : "当前卡点：关键事实或条件仍不完整，转为休会报告，等待补充后再议。"
    );
  } else {
    solutionParts.push("结案时未达到预设共识阈值，按“未达成共识”归档。");
    if (input.pause?.missing_info) {
      solutionParts.push(`当时缺失的关键信息：${input.pause.missing_info}。`);
    }
    if (input.consensus?.conditions.length) {
      solutionParts.push(`已记录的部分条件：${input.consensus.conditions.slice(0, 5).join("；")}。`);
    }
  }

  const minority = (input.consensus?.minority ?? []).filter((item) => asText(item.opinion));
  const pollMinority = (input.poll?.options ?? []).filter(
    (item) => item.option !== input.poll?.winner && item.count > 0
  );
  const minorityText =
    input.poll
      ? input.poll.total_voters > 0 && !input.poll.winner
        ? `- 本次表决出现平票，没有选项被采纳；票数：${input.poll.options
            .map((item) => `${item.option} ${item.count} 票`)
            .join("、")}。`
        : pollMinority.length > 0
          ? pollMinority
              .map((item) => `- 选择「${item.option}」的 ${item.count} 人：票数未达最高，意见未被采纳。`)
              .join("\n")
          : "- 本次表决没有出现未采纳的少数选项。"
      : minority.length > 0
        ? minority
            .slice(0, 5)
            .map(
              (item) =>
                `- ${asText(item.held_by) || "少数方"}：${asText(item.opinion)}${
                  asText(item.reason_not_adopted) ? `（未采纳理由：${asText(item.reason_not_adopted)}）` : ""
                }`
            )
            .join("\n")
        : "- 本次未记录到未采纳的少数意见。";

  const content = [
    "【议题背景】",
    background,
    "",
    "【核心冲突】",
    conflict,
    "",
    outcome === "success" ? "【最终解法】" : "【失败 / 搁置原因】",
    solutionParts.join(""),
    "",
    "【未采纳的少数意见】",
    minorityText,
    "",
    "【给未来的建议】",
    adviceFor(outcome, templateText, input.pause?.missing_info ?? null, isPoll),
  ].join("\n");

  return {
    title: `【AI复盘】${input.issue.title}`,
    content,
    source_ref: `本社区议事归档 · 议题 ${input.issue.id.slice(0, 8)} · ${closedText}${OUTCOME_LABEL[outcome]}`,
    outcome,
    template_label: templateText,
  };
}
