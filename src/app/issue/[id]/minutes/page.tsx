"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { EvidenceFingerprint } from "@/components/evidence-fingerprint";
import { MediationStoryPanel } from "@/components/mediation-story";
import type { EvidenceInfo } from "@/lib/evidence";
import type { TaskEvidence } from "@/lib/types/db";

interface MinorityOpinion {
  opinion?: string;
  held_by?: string;
  reason_not_adopted?: string;
}

interface TaskRow {
  id: string;
  description: string;
  assignee: string | null;
  assignee_name: string | null;
  assignee_type: string | null;
  due_date: string | null;
  status: string;
  evidence?: TaskEvidence[];
}

interface TaskPanelData {
  can_manage: boolean;
  consensus_card_id: string | null;
  members: Array<{ user_id: string; display_name: string }>;
  tasks: TaskRow[];
}

interface MinutesData {
  generated_at: string;
  evidence?: EvidenceInfo | null;
  community_name: string;
  issue: {
    id: string;
    title: string;
    description: string;
    template_type: string;
    current_stage: string;
    closure_type: string | null;
    created_at: string;
    closed_at: string | null;
    consensus_threshold: number;
  };
  members: Array<{ id?: string; name: string; stakeholder_type: string }>;
  participation: Array<{ id: string; name: string; stakeholder_type: string; quick: number; deep: number }>;
  document_number: string;
  effect_text: string;
  positions: Array<{ author: string; position: string; reasons: string; boundaries: string[] }>;
  timeline: Array<{ at: string; label: string; detail?: string }>;
  bundles: Array<{ label: string; satisfies: string[]; unmet: string[] }>;
  consensus: {
    status: string;
    confirmed_at: string | null;
    items: string[];
    agreeing_parties: string[];
    conditions: string[];
    review_plan: string;
  } | null;
  minority_opinions: MinorityOpinion[];
  tenant_demand_statement?: string;
  tenant_demands?: Array<{ id: string; option: string | null; demand: string | null; at: string }>;
  pause_report: { trigger_reason: string; missing_info: string | null; created_at: string } | null;
  tasks: TaskRow[];
}

interface DissentMemoData {
  memo: {
    title: string;
    summary: string;
    dissenters: Array<{ user_id: string; reason: string }>;
    minority: MinorityOpinion[];
  };
  granted: boolean;
  reconsideration: {
    votes: number;
    required: number;
    participant_count: number;
    threshold_ratio: number;
    deadline: string | null;
  };
}

const TASK_STATUS_LABEL: Record<string, string> = {  pending: "待办",
  in_progress: "处理中",
  done: "已完成",
  cancelled: "已取消",
};

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案盲评",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

function formatDate(value: string) {
  try {
    return new Date(value).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });
  } catch {
    return value;
  }
}

function formatDateTime(value: string) {
  try {
    return new Date(value).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return value;
  }
}

export default function MinutesPage() {
  const params = useParams<{ id: string }>();
  const issueId = params?.id ?? "";
  const [data, setData] = useState<MinutesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [taskPanel, setTaskPanel] = useState<TaskPanelData | null>(null);
  const [taskDescription, setTaskDescription] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskNotice, setTaskNotice] = useState<string | null>(null);
  const [dissent, setDissent] = useState<DissentMemoData | null>(null);

  useEffect(() => {
    if (!issueId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/tasks`)
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as TaskPanelData;
      })
      .then((payload) => {
        if (!active || !payload) return;
        setTaskPanel(payload);
        setTaskAssignee((current) => current || payload.members[0]?.user_id || "");
      })
      .catch(() => {
        // 任务面板不可用时不影响纪要导出
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  async function assignTask(event: FormEvent) {
    event.preventDefault();
    if (!taskDescription.trim() || !taskAssignee || taskBusy) return;
    setTaskBusy(true);
    setTaskNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: taskDescription,
          assignee: taskAssignee,
          due_date: taskDueDate || null,
        }),
      });
      const payload = (await response.json()) as { task?: TaskRow; message?: string; error?: string };
      if (!response.ok || !payload.task) {
        throw new Error(payload.message ?? payload.error ?? "任务指派失败");
      }
      setTaskPanel((current) =>
        current ? { ...current, tasks: [...current.tasks, payload.task as TaskRow] } : current
      );
      setTaskDescription("");
      setTaskDueDate("");
      setTaskNotice(`已指派给 ${payload.task.assignee_name ?? "参与人"}，对方可在“我的”页面看到并更新状态。`);
    } catch (reason) {
      setTaskNotice(reason instanceof Error ? reason.message : "任务指派失败");
    } finally {
      setTaskBusy(false);
    }
  }

  function isOverdue(task: TaskRow) {
    if (!task.due_date || task.status === "done" || task.status === "cancelled") return false;
    const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return task.due_date < today;
  }

  useEffect(() => {
    if (!issueId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/minutes`)
      .then(async (response) => {
        if (response.status === 401) throw new Error("请先登录后再查看议事纪要。");
        if (response.status === 409) {
          const blocked = (await response.json()) as { message?: string };
          throw new Error(blocked.message ?? "⚠️ 方案存在程序违规风险，红头纪要已暂停导出。");
        }
        if (!response.ok) throw new Error("议事纪要加载失败。");
        return (await response.json()) as MinutesData;
      })
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "加载失败");
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  useEffect(() => {
    if (!issueId) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/dissent`)
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as DissentMemoData;
      })
      .then((payload) => {
        if (active && payload) setDissent(payload);
      })
      .catch(() => {
        // 备忘录不可用时不影响纪要主体
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href={`/issue/${issueId}/room`} className="text-xs text-black/45 hover:text-black">
          ← 返回议见厅
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!data}
          className="rounded-full bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          打印 / 导出 PDF
        </button>
      </div>

      {taskPanel?.can_manage && (
        <section data-testid="task-panel" className="no-print mb-4 rounded-2xl border border-teal-200 bg-teal-50/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium text-teal-900">执行任务指派</h2>
            <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-teal-800">
              {taskPanel.consensus_card_id ? "已关联谈拢卡" : "尚未生成谈拢卡 · 任务挂在本议题下"}
            </span>
          </div>
          <p className="mt-1 text-xs text-teal-900/70">
            把谈拢卡里的待办指派给具体参与人。被指派的人会在「我的」页面看到【我负责的任务】，并更新待办 / 处理中 / 已完成。
          </p>

          {taskNotice && (
            <p className="mt-2 rounded-lg border border-teal-200 bg-white/80 p-2 text-xs text-teal-800">{taskNotice}</p>
          )}

          <form onSubmit={assignTask} className="mt-3 grid gap-2 sm:grid-cols-[1fr_10rem_9rem_auto]">
            <input
              value={taskDescription}
              onChange={(event) => setTaskDescription(event.target.value)}
              maxLength={300}
              placeholder="例如：去住建局递交加装电梯材料"
              className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500"
            />
            <select
              value={taskAssignee}
              onChange={(event) => setTaskAssignee(event.target.value)}
              className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500"
            >
              {taskPanel.members.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  @{member.display_name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={taskDueDate}
              onChange={(event) => setTaskDueDate(event.target.value)}
              className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500"
            />
            <button
              type="submit"
              disabled={taskBusy || !taskDescription.trim() || !taskAssignee}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {taskBusy ? "指派中…" : "指派任务"}
            </button>
          </form>

          <ul className="mt-3 space-y-2">
            {taskPanel.tasks.length === 0 ? (
              <li className="rounded-xl border border-dashed border-teal-200 bg-white/60 p-3 text-xs text-teal-900/60">
                还没有指派任务。先写一条具体、可交付的待办。
              </li>
            ) : (
              taskPanel.tasks.map((task) => (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-100 bg-white px-3 py-2 text-xs"
                >
                  <span className="text-sm font-medium">{task.description}</span>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">
                    {TASK_STATUS_LABEL[task.status] ?? task.status}
                  </span>
                  <span className="text-black/50">@{task.assignee_name ?? "待指定"}</span>
                  {task.due_date && (
                    <span className={isOverdue(task) ? "font-medium text-rose-700" : "text-black/45"}>
                      截止 {task.due_date}
                      {isOverdue(task) ? " · 已逾期" : ""}
                    </span>
                  )}
                </li>
              ))
            )}
          </ul>
        </section>
      )}

      {error && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="text-sm text-black/50">正在生成议事纪要…</p>}

      {data && (
        <article className="minutes-sheet rounded-sm border border-black/20 bg-white px-8 py-10 shadow-sm">
          <div className="text-center">
            <p className="text-[13px] font-semibold tracking-[0.5em] text-red-700">
              {data.community_name}居民委员会
            </p>
            <div className="mx-auto mt-2 h-[3px] w-full border-y border-red-700/70 py-[1px]" />
            <h1 className="mt-4 font-serif text-2xl font-bold tracking-[0.4em] text-red-700">议事纪要</h1>
            <p className="mt-2 font-mono text-[11px] tracking-wide text-black/50">{data.document_number}</p>
          </div>

          <h2 className="mt-8 text-center text-base font-semibold">
            关于「{data.issue.title}」的议事纪要
          </h2>

          <section className="mt-6 space-y-4 text-[13px] leading-7">
            <div>
              <h3 className="font-semibold">一、议题背景</h3>
              <p className="mt-1 indent-8">
                {data.issue.description || "本议题由社区居民发起，围绕社区公共事务开展协商。"}
                本议题共 {data.members.length} 位居民参与，共识阈值为相关方的
                {Math.round(data.issue.consensus_threshold * 100)}%。
              </p>
            </div>

            <div>
              <h3 className="font-semibold">二、议事过程</h3>
              <p className="mt-1 indent-8">
                本议题于 {formatDate(data.issue.created_at)} 发起，当前阶段为
                「{STAGE_LABEL[data.issue.current_stage] ?? data.issue.current_stage}」。主要过程如下：
              </p>
              <ol className="mt-1 space-y-0.5 pl-8">
                {data.timeline.map((event, index) => (
                  <li key={`${event.at}-${index}`} className="list-decimal">
                    <span className="text-black/50">{formatDateTime(event.at)}</span>　{event.label}
                    {event.detail ? `（${event.detail}）` : ""}
                  </li>
                ))}
                {data.timeline.length === 0 && <li className="list-none text-black/45">暂无过程记录。</li>}
              </ol>
            </div>

            <div>
              <h3 className="font-semibold">三、参会人员与表态结构</h3>
              <table className="mt-2 w-full border-collapse text-[12px]">
                <thead>
                  <tr className="bg-stone-50 text-left">
                    <th className="border border-black/20 px-2 py-1 font-medium">姓名</th>
                    <th className="border border-black/20 px-2 py-1 font-medium">身份</th>
                    <th className="border border-black/20 px-2 py-1 font-medium">快速表态</th>
                    <th className="border border-black/20 px-2 py-1 font-medium">深度发言（立场卡）</th>
                  </tr>
                </thead>
                <tbody>
                  {data.participation.map((member) => (
                    <tr key={member.id}>
                      <td className="border border-black/20 px-2 py-1">{member.name}</td>
                      <td className="border border-black/20 px-2 py-1">{member.stakeholder_type || "居民"}</td>
                      <td className="border border-black/20 px-2 py-1">{member.quick} 次</td>
                      <td className="border border-black/20 px-2 py-1">{member.deep} 份</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-[11px] leading-5 text-black/45">
                说明：快速表态只表达支持 / 反对 / 弃权，不替代正式立场卡；两类参与均计入本纪要。
              </p>
            </div>

            <div>
              <h3 className="font-semibold">四、形成的共识</h3>
              <p className="mt-1 rounded border border-red-200 bg-red-50/50 px-3 py-2 text-[12px] leading-6 text-red-900">
                生效条件：{data.effect_text}
              </p>
              {data.consensus ? (
                <div className="mt-1 space-y-1 indent-8">
                  <p>
                    经协商，{data.consensus.status === "confirmed" ? "各方已确认" : "已形成谈拢卡草稿（尚未逐项确认）"}
                    {data.consensus.confirmed_at ? `，确认时间为 ${formatDateTime(data.consensus.confirmed_at)}` : ""}：
                  </p>
                  {data.consensus.items.length > 0 ? (
                    <ol className="space-y-0.5 pl-0">
                      {data.consensus.items.map((item, index) => (
                        <li key={index}>
                          {index + 1}. {item}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>（共识事项详见谈拢卡）</p>
                  )}
                  {data.consensus.agreeing_parties.length > 0 && (
                    <p>同意方：{data.consensus.agreeing_parties.join("、")}。</p>
                  )}
                  {data.consensus.conditions.length > 0 && (
                    <p>同意条件：{data.consensus.conditions.join("；")}。</p>
                  )}
                  {data.consensus.review_plan && <p>复盘安排：{data.consensus.review_plan}。</p>}
                </div>
              ) : data.issue.closure_type ? (
                <p className="mt-1 indent-8">
                  {data.issue.closure_type === "closed_with_consensus"
                    ? "本议题以“有共识”结案，相关共识事项已记录在案。"
                    : "经充分协商，本次未能形成共识，相关分歧已如实记录，建议休会后再议。"}
                </p>
              ) : (
                <p className="mt-1 indent-8">本议题仍在协商中，尚未形成最终共识。</p>
              )}
              {data.tenant_demand_statement && (
                <div data-testid="minutes-tenant-statement" className="mt-2 rounded border border-amber-300 bg-amber-50/60 px-3 py-2 text-[12px] leading-6 text-amber-950">
                  <p>附：{data.tenant_demand_statement}</p>
                  {(data.tenant_demands ?? []).length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {(data.tenant_demands ?? []).map((item, index) => (
                        <li key={item.id}>
                          （{index + 1}）{item.option ? `倾向「${item.option}」：` : ""}
                          {item.demand ?? "（未补充文字）"}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-1 text-[11px] text-amber-800/70">
                    租户诉求按原样留存，不计入业主表决票数，也不因结论变化而删除。
                  </p>
                </div>
              )}
            </div>

            <div>
              <h3 className="font-semibold">五、未采纳的少数意见</h3>
              {data.minority_opinions.length === 0 ? (
                <p className="mt-1 indent-8">本次暂无未采纳的少数意见记录。</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {data.minority_opinions.map((item, index) => (
                    <li key={index}>
                      （{index + 1}）{item.opinion ?? "（未填写）"}
                      {item.held_by ? `，由${item.held_by}提出` : ""}
                      {item.reason_not_adopted ? `；未采纳理由：${item.reason_not_adopted}` : ""}。
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {dissent && (
              <div data-testid="minutes-dissent">
                <h3 className="font-semibold">六、异议保护备忘录</h3>
                <p className="mt-1 indent-8">{dissent.memo.summary}</p>
                {dissent.memo.dissenters.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {dissent.memo.dissenters.map((item, index) => (
                      <li key={`${item.user_id}-${index}`}>（{index + 1}）{item.reason}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 indent-8 text-[12px] text-black/60">
                  复议联署：{dissent.reconsideration.votes} / {dissent.reconsideration.required} 人
                  （参与人 {dissent.reconsideration.participant_count}，门槛{" "}
                  {Math.round(dissent.reconsideration.threshold_ratio * 100)}%）
                  {dissent.reconsideration.deadline
                    ? `；截止 ${formatDateTime(dissent.reconsideration.deadline)}`
                    : ""}
                  。
                </p>
                {dissent.granted && (
                  <p className="mt-1 indent-8 font-medium text-rose-800">
                    复议已启动：议题已回到 POSITIONING 重新协商，本备忘录在议见厅置顶。
                  </p>
                )}
              </div>
            )}

            <div>
              <h3 className="font-semibold">七、后续办理事项</h3>
              {data.tasks.length === 0 && !data.pause_report?.missing_info ? (
                <p className="mt-1 indent-8">暂无待办事项。</p>
              ) : (
                <ol className="mt-1 space-y-0.5">
                  {data.tasks.map((task, index) => (
                    <li key={index}>
                      {index + 1}. {task.description}
                      {task.assignee_name || task.assignee_type
                        ? `（负责人：${task.assignee_name ?? task.assignee_type}）`
                        : ""}
                      {task.due_date ? `，于 ${formatDate(task.due_date)} 前完成` : ""}
                      {task.status && task.status !== "pending"
                        ? `，当前状态：${TASK_STATUS_LABEL[task.status] ?? task.status}`
                        : ""}
                      。
                    </li>
                  ))}
                  {data.pause_report?.missing_info && (
                    <li>
                      {data.tasks.length + 1}. 会前准备：{data.pause_report.missing_info}
                    </li>
                  )}
                </ol>
              )}

              {taskPanel?.tasks.some((task) => (task.evidence?.length ?? 0) > 0) && (
                <div data-testid="task-evidence" className="mt-5 border-t border-teal-200 pt-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="font-semibold text-teal-900">执行凭证</h4>
                    <span className="text-[11px] text-black/45">由任务负责人上传，照片与说明同步留档</span>
                  </div>
                  <div className="mt-3 space-y-4">
                    {taskPanel.tasks
                      .filter((task) => (task.evidence?.length ?? 0) > 0)
                      .map((task) => (
                        <section key={task.id} aria-label={`${task.description}的执行凭证`}>
                          <p className="text-[12px] font-medium text-teal-900">{task.description}</p>
                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            {task.evidence?.map((item) => (
                              <figure key={item.id} className="min-w-0 break-inside-avoid rounded-lg border border-teal-100 bg-teal-50/40 p-2">
                                {item.image_url ? (
                                  <a href={item.image_url} target="_blank" rel="noreferrer" className="no-print block">
                                    <img
                                      src={item.image_url}
                                      alt={`${task.description}：${item.note}`}
                                      className="aspect-[4/3] w-full rounded-md object-cover"
                                    />
                                  </a>
                                ) : null}
                                {item.image_url && (
                                  <img
                                    src={item.image_url}
                                    alt={`${task.description}：${item.note}`}
                                    className="hidden aspect-[4/3] w-full rounded-md object-cover print:block"
                                  />
                                )}
                                <figcaption className="mt-2 break-words text-[12px] leading-5 text-stone-700">
                                  {item.note}
                                  <span className="mt-1 block text-[10px] text-black/45">
                                    {item.reporter_name} · {formatDateTime(item.created_at)}
                                  </span>
                                </figcaption>
                              </figure>
                            ))}
                          </div>
                        </section>
                      ))}
                  </div>
                  <p className="mt-3 text-[10px] leading-5 text-black/40">
                    执行照片仅用于公开办理进度，不代表任务已经验收完成；完成状态仍以负责人和相关方确认结果为准。
                  </p>
                </div>
              )}
            </div>
          </section>

          <div className="mt-10 flex items-end justify-between gap-4">
            <p className="text-[11px] leading-5 text-black/40">
              主送：{data.community_name}全体业主<br />
              抄送：{data.community_name}业主委员会、物业服务中心
            </p>
            <div className="text-center text-[13px] leading-7">
              <p>{data.community_name}居民委员会</p>
              <div className="mx-auto mt-1 flex h-20 w-20 rotate-[-8deg] items-center justify-center rounded-full border-2 border-red-600/70 text-center text-[10px] font-medium leading-4 text-red-600/80">
                {data.community_name.slice(0, 2)}
                <br />
                居委会
                <br />★
              </div>
              <p className="mt-1 text-black/50">{formatDate(data.generated_at)}</p>
            </div>
          </div>

          <p className="mt-8 border-t border-black/10 pt-3 text-center text-[10px] text-black/40">
            本纪要依据“议见”平台真实议事记录生成；AI 仅辅助整理，不替任何一方作决定；少数意见与共识事项同等记录，不得删除或弱化。
          </p>

          <EvidenceFingerprint evidence={data.evidence} label="红头纪要" />
        </article>
      )}
      {data?.issue.current_stage === "CLOSED" && (
        <MediationStoryPanel
          issueId={issueId}
          canManage={taskPanel?.can_manage ?? false}
          communityName={data?.community_name}
        />
      )}
    </main>
  );
}
