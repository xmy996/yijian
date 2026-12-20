"use client";

import { useEffect, useState } from "react";

interface PrecedentItem {
  id: string;
  title: string;
  scenario: string;
  stuck_points: string[];
  compromise: string[];
  procedure: string[];
  source_issue_id: string;
  source_issue_title: string;
  quote: string;
  trust: string;
  created_at: string;
}

/**
 * 第六十一阶段：梳理分歧阶段，小议主动引用本小区已核实判例。
 * 只展示居委会核实过的判例；没有匹配时空不显示，避免“AI 硬凑案例”。
 */
export function PrecedentHint({ issueId }: { issueId: string }) {
  const [items, setItems] = useState<PrecedentItem[]>([]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/issues/${issueId}/precedents`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { precedents?: PrecedentItem[] }) : null))
      .then((data) => {
        if (alive) setItems(data?.precedents ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [issueId]);

  if (items.length === 0) return null;

  return (
    <div className="mb-4 space-y-2" data-testid="precedent-hint">
      {items.map((item) => (
        <div key={item.id} className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3 text-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-teal-800">
            <span aria-hidden>⚖️</span> 小议引用本小区判例 · {item.trust}
          </p>
          <p className="mt-1.5 leading-relaxed text-stone-800">{item.quote}</p>
          <p className="mt-1 text-[11px] text-stone-500">
            来源议题：{item.source_issue_title}
            {item.compromise[0] ? ` · 当时妥协条件：${item.compromise[0]}` : ""}
          </p>
        </div>
      ))}
    </div>
  );
}
