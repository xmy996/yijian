/**
 * 社区数据一键导出（纯函数）：把分散在各表的议题、谈拢卡、纪要核心与指纹
 * 组装成一份可归档的 JSON。测试只覆盖组装逻辑，不触网。
 */

export interface ExportIssueRow {
  id: string;
  title: string;
  template_type: string | null;
  current_stage: string;
  closure_type: string | null;
  created_at: string | null;
  closed_at: string | null;
}

export interface ExportConsensusRow {
  issue_id: string;
  status: string;
  confirmed_at: string | null;
  content: unknown;
}

export interface ExportTaskRow {
  issue_id: string;
  description: string;
  assignee: string | null;
  due_date: string | null;
  status: string;
}

export interface ExportEvidenceRow {
  target_id: string;
  metadata: unknown;
}

export interface CommunityExportInput {
  community: { id: string; name: string };
  issues: ExportIssueRow[];
  consensus: ExportConsensusRow[];
  tasks: ExportTaskRow[];
  evidence: ExportEvidenceRow[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function minorityFrom(content: unknown): Array<{ opinion: string; held_by: string; reason_not_adopted: string }> {
  const list = asRecord(content).minority_opinions;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const row = asRecord(item);
      return {
        opinion: typeof row.opinion === "string" ? row.opinion : "",
        held_by: typeof row.held_by === "string" ? row.held_by : "",
        reason_not_adopted: typeof row.reason_not_adopted === "string" ? row.reason_not_adopted : "",
      };
    })
    .filter((item) => item.opinion);
}

export function buildCommunityExport(input: CommunityExportInput, generatedAt: string) {
  const consensusByIssue = new Map<string, ExportConsensusRow>();
  for (const row of input.consensus) {
    if (!consensusByIssue.has(row.issue_id)) consensusByIssue.set(row.issue_id, row);
  }
  const tasksByIssue = new Map<string, ExportTaskRow[]>();
  for (const row of input.tasks) {
    const list = tasksByIssue.get(row.issue_id) ?? [];
    list.push(row);
    tasksByIssue.set(row.issue_id, list);
  }
  const evidenceByIssue = new Map<string, Record<string, unknown>>();
  for (const row of input.evidence) {
    const metadata = asRecord(row.metadata);
    const scope = typeof metadata.scope === "string" ? metadata.scope : "";
    if (!scope || typeof metadata.hash !== "string") continue;
    const current = evidenceByIssue.get(row.target_id) ?? {};
    current[scope] = { hash: metadata.hash, at: metadata.at ?? null, actor_id: metadata.actor_id ?? null };
    evidenceByIssue.set(row.target_id, current);
  }

  return {
    format: "yijian.community.export.v1",
    exported_at: generatedAt,
    community: input.community,
    issue_count: input.issues.length,
    issues: input.issues.map((issue) => {
      const consensus = consensusByIssue.get(issue.id);
      const content = asRecord(consensus?.content);
      const tasks = tasksByIssue.get(issue.id) ?? [];
      return {
        ...issue,
        consensus: consensus
          ? {
              status: consensus.status,
              confirmed_at: consensus.confirmed_at,
              consensus_items: asStringArray(content.consensus_items),
              agreeing_parties: asStringArray(content.agreeing_parties),
              conditions: asStringArray(content.conditions),
              review_plan: typeof content.review_plan === "string" ? content.review_plan : "",
              minority_opinions: minorityFrom(consensus.content),
            }
          : null,
        // 红头纪要核心字段：共识事项 / 条件 / 少数意见 / 任务 / 数据指纹
        minutes_core: {
          consensus_items: asStringArray(content.consensus_items),
          conditions: asStringArray(content.conditions),
          minority_opinions: minorityFrom(consensus?.content),
          tasks: tasks.map((task) => ({
            description: task.description,
            assignee: task.assignee,
            due_date: task.due_date,
            status: task.status,
          })),
        },
        evidence: evidenceByIssue.get(issue.id) ?? {},
      };
    }),
  };
}
