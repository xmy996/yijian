"use client";

import type { DivergenceNode, DivergenceType } from "@/lib/agents/framing";
import { AiDisclaimer } from "@/components/room/trust-notes";
import { DivergencePartyBars } from "@/components/room/divergence-bars";

export interface PauseReportRow {
  id: string;
  trigger_reason: string;
  reached_consensus: Array<{ condition: string; supported_by: string[] }>;
  unresolved: Array<{ description: string; divergence_type: string }>;
  missing_info: string | null;
  minority_opinions: Array<{ opinion: string; held_by: string; reason_not_adopted: string }>;
  created_at: string;
}

export interface BundleRow {
  id: string;
  bundle_label: string;
  satisfies: Array<{ card_id: string; condition: string }>;
  unmet: Array<{ card_id: string; condition: string }>;
  basis: Array<{ entry_id: string; title?: string }>;
  budget_estimate?: {
    amount: number | null;
    cap: number | null;
    over_budget: boolean;
    satisfied: number;
    total: number;
  };
  my_evaluation: string | null;
  stats: { acceptable: number; discussable: number; unacceptable: number; total: number } | null;
  evaluated: boolean;
}

export interface StressTestPayload {
  disclaimer: string;
  questions: Array<{ focus: string; question: string }>;
  conditions: string[];
  note: string;
}

const TYPE_LABEL: Record<DivergenceType, string> = {
  principle: "原则性",
  distribution: "分配性",
  missing_info: "信息缺失",
};

const TYPE_STYLE: Record<DivergenceType, string> = {
  principle: "border-amber-300 bg-amber-50 text-amber-900",
  distribution: "border-teal-300 bg-teal-50 text-teal-900",
  missing_info: "border-rose-300 bg-rose-50 text-rose-900",
};

export function DivergenceMapCard({
  nodes,
  summary,
  stageVersion,
  source,
}: {
  nodes: DivergenceNode[];
  summary?: string | null;
  stageVersion?: number;
  source?: string | null;
}) {
  if (nodes.length === 0) return null;
  return (
    <section data-testid="divergence-map" className="rounded-2xl border border-orange-100 bg-white/95 p-5 shadow-sm">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">分歧地图</h2>
        {typeof stageVersion === "number" && (
          <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] text-stone-500">v{stageVersion}</span>
        )}
        {source && (
          <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] text-stone-500">
            {source === "llm" ? "AI 结构化" : "规则版结构"}
          </span>
        )}
      </header>
      {summary && <p className="mt-1 text-xs text-black/50">{summary}</p>}
      <p className="mt-1 text-[11px] text-black/40">
        分歧地图只描述结构，不排序、不评价谁对谁错、不代表任何一方更重要。
      </p>
      <DivergencePartyBars nodes={nodes} />
      <ul className="mt-3 space-y-2">
        {nodes.map((node, index) => (
          <li
            key={`${index}-${node.description}`}
            className={`rounded-xl border p-3.5 text-sm ${TYPE_STYLE[node.divergence_type] ?? "border-orange-100 bg-white"}`}
          >
            <div className="flex items-center gap-2 text-[11px]">
              <span className="rounded-full bg-white/70 px-2 py-0.5">
                {TYPE_LABEL[node.divergence_type] ?? node.divergence_type}
              </span>
              <span className="text-black/50">{node.involved_parties.join(" / ")}</span>
            </div>
            <p className="mt-1.5">{node.description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PauseReportCard({ report }: { report: PauseReportRow }) {
  return (
    <section data-testid="pause-report" className="rounded-2xl border border-orange-200 bg-orange-50/60 p-5 shadow-sm">
      <h2 className="text-sm font-medium text-amber-900">休会 · 阶段性报告</h2>
      <p className="mt-1 text-xs text-amber-900/70">休会不是失败，是把进度存下来。原因：{report.trigger_reason}</p>

      <div className="mt-3 space-y-4 text-sm">
        <div>
          <h3 className="text-xs font-medium text-black/60">今天达成的小共识</h3>
          {report.reached_consensus.length === 0 ? (
            <p className="mt-1 text-xs text-black/45">暂时还没有形成被多方共同接受的条件。</p>
          ) : (
            <ul className="mt-1 list-disc pl-5">
              {report.reached_consensus.map((item, index) => (
                <li key={index}>
                  {item.condition}
                  {Array.isArray(item.supported_by) && item.supported_by.length > 0 && (
                    <span className="text-xs text-black/45">（{item.supported_by.join("、")} 提出）</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-xs font-medium text-black/60">卡住的死结</h3>
          {report.unresolved.length === 0 ? (
            <p className="mt-1 text-xs text-black/45">暂无记录。</p>
          ) : (
            <ul className="mt-1 list-disc pl-5">
              {report.unresolved.map((item, index) => (
                <li key={index}>{item.description}</li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-xs font-medium text-black/60">下次会前要准备 / 私下沟通</h3>
          <p className="mt-1 text-sm">{report.missing_info ?? "未记录，可在复会时补充。"}</p>
        </div>
      </div>

      {/* 少数意见与共识事项同屏、同字号，不折叠 */}
      <div data-testid="pause-minority" className="mt-4 rounded-lg border border-rose-300 bg-white p-3 text-sm">
        <h3 className="text-xs font-medium text-rose-700">未采纳的少数意见（必须记录）</h3>
        <ul className="mt-2 space-y-2">
          {report.minority_opinions.map((item, index) => (
            <li key={index}>
              <p className="font-medium">{item.opinion}</p>
              <p className="text-xs text-black/55">提出方：{item.held_by}</p>
              <p className="text-xs text-black/55">未采纳理由：{item.reason_not_adopted}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const EVALUATION_OPTIONS = [
  { value: "acceptable", label: "可接受" },
  { value: "discussable", label: "可进一步讨论" },
  { value: "unacceptable", label: "绝对不可接受" },
] as const;

export function BundleBoard({
  bundles,
  busy,
  canManage,
  stage,
  threshold,
  absenteeNote,
  onEvaluate,
  onCheck,
}: {
  bundles: BundleRow[];
  busy: boolean;
  canManage: boolean;
  stage: string;
  threshold?: number | null;
  absenteeNote?: string | null;
  onEvaluate: (bundleId: string, evaluation: string) => void;
  onCheck: (bundleId: string) => void;
}) {
  if (bundles.length === 0) return null;
  return (
    <section data-testid="bundle-board" className="rounded-2xl border border-orange-100 bg-white/95 p-5 shadow-sm">
      <h2 className="text-sm font-medium">方案包盲评</h2>
      <p className="mt-1 text-xs text-black/50">
        评价对象是方案包本身，不是任何人的立场。提交自己的评价前看不到聚合结果，系统不会显示谁投了什么。
      </p>
      <AiDisclaimer className="mt-1" />
      {typeof threshold === "number" && (
        <p className="mt-1 text-[11px] text-black/40">
          当前共识阈值：{Math.round(threshold * 100)}%（由议题设置，系统判定，不由 AI 决定）
        </p>
      )}
      {absenteeNote && (
        <p
          data-testid="absentee-note"
          className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] leading-5 text-amber-900"
        >
          {absenteeNote}
        </p>
      )}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {bundles.map((bundle) => (
          <article key={bundle.id} data-testid={`bundle-${bundle.id}`} className="rounded-xl border border-orange-100 bg-[#fffdf9] p-4 shadow-sm">
            <h3 className="text-sm font-medium">{bundle.bundle_label}</h3>

            <div className="mt-2 text-xs">
              <p className="font-medium text-emerald-700">满足的条件</p>
              <ul className="mt-1 space-y-0.5">
                {bundle.satisfies.map((item, index) => (
                  <li key={index} title={item.card_id}>
                    {item.condition}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-2 text-xs">
              <p className="font-medium text-amber-700">未满足的条件</p>
              {bundle.unmet.length === 0 ? (
                <p className="mt-1 text-black/45">无</p>
              ) : (
                <ul className="mt-1 space-y-0.5">
                  {bundle.unmet.map((item, index) => (
                    <li key={index} title={item.card_id}>
                      {item.condition}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {bundle.basis.length > 0 && (
              <p className="mt-2 text-[11px] text-black/45">
                依据知识库条目 {bundle.basis.length} 条
                {bundle.basis[0]?.title ? `：${bundle.basis[0].title}` : ""}
              </p>
            )}

            {bundle.budget_estimate?.amount != null ? (
              <div
                data-testid={`bundle-budget-${bundle.id}`}
                className={`mt-3 rounded-xl border p-3 ${
                  bundle.budget_estimate.over_budget
                    ? "border-red-300 bg-red-50"
                    : "border-stone-200 bg-stone-50"
                }`}
              >
                <p className="text-xs font-medium text-stone-700">
                  AI 预算估算：¥{bundle.budget_estimate.amount.toLocaleString("zh-CN")}
                  <span className="ml-1 font-normal text-black/45">
                    （覆盖 {bundle.budget_estimate.satisfied}/{bundle.budget_estimate.total} 条可接受条件）
                  </span>
                </p>
                <p className="mt-0.5 text-[11px] text-black/45">
                  议题预算上限：¥{(bundle.budget_estimate.cap ?? 0).toLocaleString("zh-CN")}
                </p>
                {bundle.budget_estimate.over_budget && (
                  <p
                    data-testid={`bundle-over-budget-${bundle.id}`}
                    className="budget-warning mt-2 rounded-lg border-2 border-red-400 bg-red-100 px-2.5 py-1.5 text-xs font-bold text-red-800"
                  >
                    ⚠️ 超出社区预算 ¥
                    {(
                      (bundle.budget_estimate.amount ?? 0) - (bundle.budget_estimate.cap ?? 0)
                    ).toLocaleString("zh-CN")}
                    ，请先协商缩减范围或另行筹资
                  </p>
                )}
              </div>
            ) : bundle.budget_estimate?.cap == null ? (
              <p className="mt-2 rounded-lg border border-dashed border-stone-200 px-2.5 py-1.5 text-[11px] text-black/40">
                本议题未设置预算上限，暂无法估算方案成本。
              </p>
            ) : null}

            <div className="mt-3 space-y-1.5">
              {EVALUATION_OPTIONS.map((option) => (
                <label key={option.value} className="flex items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name={`bundle-${bundle.id}`}
                    value={option.value}
                    checked={bundle.my_evaluation === option.value}
                    disabled={busy || stage !== "HYBRIDIZING"}
                    onChange={() => onEvaluate(bundle.id, option.value)}
                  />
                  {option.label}
                </label>
              ))}
            </div>

            <div className="mt-2 text-[11px] text-black/50">
              {bundle.stats
                ? `聚合：可接受 ${bundle.stats.acceptable}，可讨论 ${bundle.stats.discussable}，绝对不可接受 ${bundle.stats.unacceptable}，共 ${bundle.stats.total} 人`
                : "提交评价后可查看聚合结果（不含身份）"}
            </div>

            {canManage && (
              <button
                type="button"
                onClick={() => onCheck(bundle.id)}
                disabled={busy || stage !== "HYBRIDIZING"}
                className="mt-3 rounded-xl bg-teal-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                检查阈值（达阈值则进入 CONSOLIDATING）
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function StressTestPanel({ result }: { result: StressTestPayload }) {
  return (
    <section data-testid="stress-test-panel" className="rounded-2xl border border-teal-200 bg-teal-50/60 p-5 shadow-sm">
      <h2 className="text-sm font-medium text-teal-900">压力测试</h2>
      <p className="mt-1 text-xs text-teal-900/70">{result.disclaimer}</p>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
        {result.questions.map((item, index) => (
          <li key={index}>
            <span className="text-[11px] text-black/45">{item.focus}</span>
            <p>{item.question}</p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-black/55">{result.note}</p>
    </section>
  );
}
