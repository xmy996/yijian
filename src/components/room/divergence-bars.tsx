import type { DivergenceNode, DivergenceType } from "@/lib/agents/framing";

const TYPE_LABEL: Record<DivergenceType, string> = {
  principle: "原则性",
  distribution: "分配性",
  missing_info: "信息缺失",
};

/**
 * 诉求集中度：统计每个相关方在分歧地图的节点里被提及的次数。
 * 只用原生布局与宽度百分比画条形图，不引入图表库；只描述结构，不排序重要性。
 */
export function DivergencePartyBars({ nodes }: { nodes: DivergenceNode[] }) {
  if (nodes.length === 0) return null;

  const counts = new Map<string, number>();
  for (const node of nodes) {
    for (const party of node.involved_parties) {
      counts.set(party, (counts.get(party) ?? 0) + 1);
    }
  }
  const parties = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const max = Math.max(...parties.map(([, count]) => count), 1);
  const typeCount = (type: DivergenceType) => nodes.filter((node) => node.divergence_type === type).length;

  return (
    <div data-testid="divergence-bars" className="mt-3 rounded-xl border border-orange-100 bg-white/70 p-3">
      <p className="text-[11px] text-black/50">
        诉求集中度：相关方在各分歧点中被提及的次数。只描述结构，不表示谁更重要。
      </p>
      <ul className="mt-2 space-y-1.5">
        {parties.map(([party, count]) => (
          <li key={party} className="flex items-center gap-2 text-[11px]">
            <span className="w-16 shrink-0 truncate text-right text-black/60 sm:w-24">{party}</span>
            <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-black/5">
              <span
                className="block h-full rounded-full bg-teal-500/70"
                style={{ width: `${Math.max(8, (count / max) * 100)}%` }}
              />
            </span>
            <span className="w-12 shrink-0 text-black/45 sm:w-16">{count} 个分歧点</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-black/40">
        分歧类型：{TYPE_LABEL.principle} {typeCount("principle")} · {TYPE_LABEL.distribution}{" "}
        {typeCount("distribution")} · {TYPE_LABEL.missing_info} {typeCount("missing_info")}
      </p>
    </div>
  );
}
