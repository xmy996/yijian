"use client";

import { useEffect, useState, type FormEvent } from "react";
import { communityName } from "@/lib/community";
import { KB_LAYER_LABEL, KB_TABS, deriveCaseTags, summarizeContent } from "@/lib/kb-tags";
import type { KbLayer } from "@/lib/kb";

interface KbEntry {
  id: string;
  layer: KbLayer;
  title: string;
  content: string;
  source_ref: string;
  community_id: string | null;
  created_at?: string;
}

const LAYER_STYLE: Record<string, string> = {
  normative: "bg-amber-100 text-amber-800",
  case: "bg-teal-100 text-teal-800",
  procedural: "bg-violet-100 text-violet-800",
};

export function KbBrowser({ initialEntryId, initialTab }: { initialEntryId?: string | null; initialTab?: KbLayer | null }) {
  const [tab, setTab] = useState<KbLayer>(initialTab ?? "normative");
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [entries, setEntries] = useState<KbEntry[]>([]);
  const [communityId, setCommunityId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<KbEntry | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ layer: tab });
    if (activeQuery) params.set("q", activeQuery);
    void fetch(`/api/kb/entries?${params.toString()}`)
      .then(async (response) => {
        const payload = (await response.json()) as {
          entries?: KbEntry[];
          community_id?: string;
          error?: string;
          message?: string;
        };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "智库加载失败");
        if (!active) return;
        setEntries(payload.entries ?? []);
        setCommunityId(payload.community_id ?? "");
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "智库加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, activeQuery]);

  useEffect(() => {
    if (!initialEntryId) return;
    let active = true;
    void fetch(`/api/kb/entries?id=${initialEntryId}`)
      .then(async (response) => {
        const payload = (await response.json()) as { entry?: KbEntry };
        if (response.ok && payload.entry && active) setDetail(payload.entry);
      })
      .catch(() => {
        // 引用锚点失效时不打断浏览
      });
    return () => {
      active = false;
    };
  }, [initialEntryId]);

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setActiveQuery(query.trim());
  }

  return (
    <>
      <header>
        <h1 className="text-xl font-semibold">议见智库</h1>
        <p className="mt-1 text-xs text-black/50">
          法律法规、他山之石、议事程序三层知识，每条都带可追溯来源。
          {communityId && ` 当前社区：${communityName(communityId)}，本社区专属内容优先展示。`}
        </p>
      </header>

      <div className="mt-5 flex gap-1 rounded-full border border-orange-100 bg-white p-1 text-xs">
        {KB_TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            data-testid={`kb-tab-${item.value}`}
            onClick={() => setTab(item.value)}
            className={
              tab === item.value
                ? "flex-1 rounded-full bg-teal-700 px-3 py-2 text-white"
                : "flex-1 rounded-full px-3 py-2 text-stone-500 hover:text-orange-700"
            }
          >
            {item.label}
            <span className={tab === item.value ? "ml-1 text-white/60" : "ml-1 text-black/35"}>
              {item.description}
            </span>
          </button>
        ))}
      </div>

      <form onSubmit={submitSearch} className="mt-3 flex gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索关键词，例如：电梯、停车、维修基金、议事规则"
          className="w-full rounded-xl border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
        />
        <button
          type="submit"
          className="shrink-0 rounded-xl bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700"
        >
          搜索
        </button>
        {activeQuery && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setActiveQuery("");
            }}
            className="shrink-0 rounded-xl border border-orange-200 px-3 py-2 text-sm text-stone-600"
          >
            清空
          </button>
        )}
      </form>

      {loading && <p className="mt-6 text-sm text-black/50">正在从知识库加载…</p>}
      {error && <p className="mt-6 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      {!loading && !error && entries.length === 0 && (
        <p className="mt-6 rounded-2xl border border-dashed border-orange-200 bg-white/60 p-5 text-sm text-stone-500">
          {activeQuery
            ? `没有找到与「${activeQuery}」相关的${KB_LAYER_LABEL[tab]}条目。换一个关键词，或切换到其他层看看。`
            : `这一层暂时还没有已审核的条目。`}
        </p>
      )}

      {!loading && entries.length > 0 && (
        <div className="mt-5 columns-1 gap-3 sm:columns-2 lg:columns-3">
          {entries.map((entry) => {
            const isCommunity = Boolean(entry.community_id) && entry.community_id === communityId;
            return (
              <button
                key={entry.id}
                type="button"
                data-testid={`kb-card-${entry.id}`}
                onClick={() => setDetail(entry)}
                className="mb-3 block w-full break-inside-avoid rounded-2xl border border-orange-100 bg-white/95 p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-md"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] ${LAYER_STYLE[entry.layer]}`}>
                    {KB_LAYER_LABEL[entry.layer] ?? entry.layer}
                  </span>
                  {isCommunity && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] text-rose-700">本社区专属</span>
                  )}
                </div>
                <h2 className="mt-2 text-sm font-medium leading-snug">{entry.title}</h2>
                <p className="mt-1.5 text-xs leading-5 text-black/55">{summarizeContent(entry.content)}</p>
                {entry.layer === "case" && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {deriveCaseTags(entry).map((tag) => (
                      <span key={tag} className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] text-teal-800">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-2 truncate text-[11px] text-black/40">来源：{entry.source_ref}</p>
              </button>
            );
          })}
        </div>
      )}

      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setDetail(null)}
        >
          <article
            data-testid="kb-detail"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-orange-100 bg-[#fffbf5] p-5 shadow-xl sm:rounded-3xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] ${LAYER_STYLE[detail.layer]}`}>
                    {KB_LAYER_LABEL[detail.layer] ?? detail.layer}
                  </span>
                  {detail.community_id && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] text-rose-700">
                      本社区专属
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-lg font-semibold">{detail.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="shrink-0 text-sm text-black/40 hover:text-black"
              >
                关闭
              </button>
            </div>

            {detail.layer === "case" && (
              <div className="mt-2 flex flex-wrap gap-1">
                {deriveCaseTags(detail).map((tag) => (
                  <span key={tag} className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] text-teal-800">
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{detail.content}</p>

            <div className="mt-4 border-t border-orange-100 pt-3 text-xs text-black/50">
              <span>来源：</span>
              {/^https?:\/\//i.test(detail.source_ref) ? (
                <a href={detail.source_ref} target="_blank" rel="noreferrer" className="text-blue-700 underline">
                  {detail.source_ref}
                </a>
              ) : (
                <span>{detail.source_ref}</span>
              )}
            </div>
          </article>
        </div>
      )}
    </>
  );
}
