"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface Relation {
  id: string;
  kind: "link" | "merge";
  joint_id: string;
  issue_ids: string[];
  issue_titles: string[];
  joint_title: string | null;
  note: string;
  at: string;
}

/** 第六十一阶段：议题页展示跨议题关联与联合议事关系（只读，不改变原时间线） */
export function IssueRelationsPanel({ issueId }: { issueId: string }) {
  const [relations, setRelations] = useState<Relation[]>([]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/issues/${issueId}/relations`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { relations?: Relation[] }) : null))
      .then((data) => {
        if (alive) setRelations(data?.relations ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [issueId]);

  if (relations.length === 0) return null;

  return (
    <section className="mt-4 rounded-3xl border border-sky-200 bg-white p-5 shadow-sm" data-testid="issue-relations">
      <h2 className="text-sm font-semibold text-stone-900">🔗 跨议题关联</h2>
      <p className="mt-1 text-xs text-stone-500">原议题时间线、立场卡与共识卡全部保留，这里只做互相引用。</p>
      <ul className="mt-3 space-y-2">
        {relations.map((relation) => (
          <li key={relation.id} className="rounded-2xl border border-stone-100 bg-stone-50/60 p-3 text-xs">
            <p className="font-medium text-stone-800">
              {relation.kind === "merge" ? `联合议题：${relation.joint_title ?? "未命名联合议题"}` : "已建立关联"}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {relation.issue_ids
                .map((id, index) => ({ id, title: relation.issue_titles[index] ?? "关联议题" }))
                .filter((pair) => pair.id !== issueId)
                .map((pair) => (
                  <Link
                    key={pair.id}
                    href={`/console/issue/${pair.id}`}
                    className="rounded-lg bg-white px-2 py-1 text-[11px] text-sky-700 hover:underline"
                  >
                    {pair.title}
                  </Link>
                ))}
            </div>
            {relation.note && <p className="mt-1.5 text-stone-500">备注：{relation.note}</p>}
            <p className="mt-1 text-[10px] text-stone-400">{new Date(relation.at).toLocaleString("zh-CN")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
