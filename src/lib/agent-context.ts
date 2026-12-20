/**
 * 第七十阶段：智能体上下文注入（纯函数）。
 * 所有智能体 prompt 必须带：当前社区、当前用户身份/产权/楼栋、当前议题上下文、当前阶段；
 * 禁止无上下文裸答。
 */

export const AGENT_STAGE_LABELS: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案讨论",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

export function stageLabel(stage?: string | null): string {
  if (!stage) return "未绑定阶段";
  return AGENT_STAGE_LABELS[stage] ? `${stage}（${AGENT_STAGE_LABELS[stage]}）` : stage;
}

export interface AgentContextInput {
  communityName?: string | null;
  userName?: string | null;
  roleLabel?: string | null;
  building?: string | null;
  ownershipLabel?: string | null;
  issueTitle?: string | null;
  stage?: string | null;
  surfaceLabel?: string | null;
}

export function formatAgentContext(input: AgentContextInput): string {
  const lines = [
    `当前社区：${input.communityName?.trim() || "未命名社区"}`,
    `当前用户：${input.userName?.trim() || "居民"}（身份：${input.roleLabel?.trim() || "居民"}；楼栋：${input.building?.trim() || "未填写"}；产权：${input.ownershipLabel?.trim() || "未填写"}）`,
    input.issueTitle
      ? `当前议题：${input.issueTitle}（当前阶段：${stageLabel(input.stage)}）`
      : `当前议题：暂无绑定（当前阶段：${stageLabel(input.stage)}）`,
  ];
  if (input.surfaceLabel) lines.push(`当前入口：${input.surfaceLabel}`);
  return lines.join("\n");
}
