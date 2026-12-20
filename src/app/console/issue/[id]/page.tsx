import { AppNav } from "@/components/app-nav";
import { ConsensusCardPanel } from "@/components/console/consensus-card-panel";
import { ProcurementPanel } from "@/components/console/procurement-panel";
import { IssueRelationsPanel } from "@/components/console/issue-relations-panel";
import { OfflineSessionPanel } from "@/components/console/offline-session-panel";
import { DivergencePartyBars } from "@/components/room/divergence-bars";
import { createClient } from "@/lib/supabase/server";
import { buildFramingSummary, type DivergenceNode, type DivergenceType } from "@/lib/agents/framing";

const TYPE_LABEL: Record<DivergenceType, string> = {
  principle: "原则性",
  distribution: "分配性",
  missing_info: "信息缺失",
};

const TYPE_STYLE: Record<DivergenceType, string> = {
  principle: "border-amber-300 bg-amber-50",
  distribution: "border-teal-300 bg-teal-50",
  missing_info: "border-rose-300 bg-rose-50",
};

export default async function IssueConsolePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <>
        <AppNav mobileHidden={false} />
        <main className="mx-auto max-w-5xl px-4 py-10">
          <h1 className="text-xl font-semibold">议事工作台</h1>
          <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
            请先登录后再查看议题工作台。
          </p>
        </main>
      </>
    );
  }

  const [{ data: issue }, { data: map }, { data: bundles }, { data: report }] = await Promise.all([
    supabase.from("issues").select("title, current_stage, consensus_threshold, positioning_round, template_type").eq("id", id).maybeSingle(),
    supabase
      .from("divergence_maps")
      .select("nodes, stage_version")
      .eq("issue_id", id)
      .order("stage_version", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("proposal_bundles")
      .select("id, bundle_label, satisfies, unmet, basis")
      .eq("issue_id", id)
      .order("created_at", { ascending: true }),
    supabase
      .from("pause_reports")
      .select("trigger_reason, reached_consensus, unresolved, missing_info, minority_opinions, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const nodes = ((map?.nodes ?? []) as DivergenceNode[]).filter(Boolean);

  const [{ data: stanceMessages }, { count: deepCount }] = await Promise.all([
    supabase
      .from("room_messages")
      .select("payload")
      .eq("issue_id", id)
      .eq("message_type", "position_card")
      .limit(500),
    supabase
      .from("position_cards")
      .select("id", { count: "exact", head: true })
      .eq("issue_id", id)
      .eq("status", "published"),
  ]);
  const quickCount = (stanceMessages ?? []).filter(
    (row) => (row.payload as Record<string, unknown> | null)?.quick_stance === true
  ).length;

  return (
    <>
      <AppNav mobileHidden={false} />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold">{issue?.title ?? "议事工作台"}</h1>
            <p className="mt-1 text-xs text-black/50">
              议题 {id} · 阶段 {issue?.current_stage ?? "-"} · 第 {issue?.positioning_round ?? 1} 轮 · 共识阈值{" "}
              {issue ? Math.round(Number(issue.consensus_threshold) * 100) : 70}%
            </p>
          </div>
          <a href={`/issue/${id}/room`} className="rounded-lg border border-orange-200 px-3 py-1.5 text-xs">
            返回议见厅
          </a>
          <a
            href={`/console/issue/${id}/compliance`}
            data-testid="compliance-report-entry"
            className="rounded-lg border border-stone-800 bg-stone-900 px-3 py-1.5 text-xs text-white"
          >
            《决策合规溯源报告》
          </a>
          {issue?.current_stage === "CLOSED" && issue?.template_type === "behavior_norms" && (
            <a
              href={`/console/issue/${id}/covenant`}
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-800"
            >
              《社区公约（草案）》
            </a>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">快速表态 {quickCount}</span>
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800">深度发言 {deepCount ?? 0}</span>
          <span className="text-black/40">快速表态只表达态度，不替代正式立场卡。</span>
        </div>

        {["CONSOLIDATING", "CLOSED"].includes(issue?.current_stage ?? "") && (
          <div className="mt-6">
            <ConsensusCardPanel issueId={id} />
          </div>
        )}

        <ProcurementPanel issueId={id} />

        <IssueRelationsPanel issueId={id} />

        <OfflineSessionPanel issueId={id} />

        <section className="mt-6">
          <h2 className="text-sm font-medium">分歧地图</h2>
          {nodes.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-orange-200 p-4 text-sm text-stone-500">
              尚未生成分歧地图。主持人可在议见厅 FRAMING 阶段生成。
            </p>
          ) : (
            <>
              <p className="mt-1 text-xs text-black/50">{buildFramingSummary(nodes)}</p>
              <DivergencePartyBars nodes={nodes} />
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {nodes.map((node, index) => (
                  <article
                    key={index}
                    className={`rounded-xl border p-3.5 text-sm ${TYPE_STYLE[node.divergence_type] ?? "border-orange-100 bg-white"}`}
                  >
                    <div className="flex items-center gap-2 text-[11px] text-black/55">
                      <span className="rounded-full bg-white/70 px-2 py-0.5">
                        {TYPE_LABEL[node.divergence_type] ?? node.divergence_type}
                      </span>
                      <span>{node.involved_parties.join(" / ")}</span>
                    </div>
                    <p className="mt-1.5">{node.description}</p>
                  </article>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-black/40">
                仅展示分歧结构，不做排序、不做对错判断；节点顺序不表示重要性。
              </p>
            </>
          )}
        </section>

        <section className="mt-8">
          <h2 className="text-sm font-medium">方案包对比</h2>
          {(bundles ?? []).length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-orange-200 p-4 text-sm text-stone-500">
              尚未生成方案包。
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-orange-100 bg-orange-50/40 text-left text-xs text-stone-500">
                    <th className="py-2 pr-3">方案包</th>
                    <th className="py-2 pr-3">满足条件</th>
                    <th className="py-2 pr-3">未满足条件</th>
                    <th className="py-2">知识依据</th>
                  </tr>
                </thead>
                <tbody>
                  {(bundles ?? []).map((bundle) => {
                    const satisfies = (bundle.satisfies ?? []) as Array<{ condition: string }>;
                    const unmet = (bundle.unmet ?? []) as Array<{ condition: string }>;
                    const basis = (bundle.basis ?? []) as Array<{ entry_id: string; title?: string }>;
                    return (
                      <tr key={bundle.id} className="border-b border-orange-50 align-top">
                        <td className="py-2 pr-3 font-medium">{bundle.bundle_label}</td>
                        <td className="py-2 pr-3">
                          <ul className="space-y-0.5">
                            {satisfies.map((item, index) => (
                              <li key={index}>{item.condition}</li>
                            ))}
                          </ul>
                        </td>
                        <td className="py-2 pr-3">
                          {unmet.length === 0 ? (
                            <span className="text-black/40">无</span>
                          ) : (
                            <ul className="space-y-0.5">
                              {unmet.map((item, index) => (
                                <li key={index}>{item.condition}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="py-2 text-xs text-black/50">{basis.length} 条</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="mt-8">
          <h2 className="text-sm font-medium">最近一次阶段性分歧报告</h2>
          {!report ? (
            <p className="mt-2 rounded-xl border border-dashed border-orange-200 p-4 text-sm text-stone-500">
              尚无暂停报告。
            </p>
          ) : (
            <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50/60 p-4 text-sm">
              <p className="text-xs text-amber-900/70">触发原因：{report.trigger_reason}</p>
              <p className="mt-2 text-xs font-medium text-rose-700">未采纳的少数意见</p>
              <ul className="mt-1 space-y-2">
                {((report.minority_opinions ?? []) as Array<{ opinion: string; held_by: string; reason_not_adopted: string }>).map(
                  (item, index) => (
                    <li key={index}>
                      <p className="font-medium">{item.opinion}</p>
                      <p className="text-xs text-black/55">
                        {item.held_by} · {item.reason_not_adopted}
                      </p>
                    </li>
                  )
                )}
              </ul>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
