"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import type { PracticePack } from "@/lib/practice-library";

const TEMPLATE_LABEL: Record<string, string> = {
  resource_allocation: "资源分配",
  behavior_norms: "行为规约",
  public_funds: "公共资金",
  public_repair: "公共维修",
};

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "发起准入",
  FRAMING: "议题塑形",
  POSITIONING: "立场表达",
  HYBRIDIZING: "方案盲评",
  CONSOLIDATING: "共识固化",
  PAUSED: "休会",
  CLOSED: "结案",
};

interface Candidate {
  id: string;
  title: string;
  template_type: string;
  closed_at: string | null;
  published: boolean;
}

interface PracticesPayload {
  practices: PracticePack[];
  candidates: Candidate[];
  can_publish: boolean;
  community_name: string;
}

export default function PracticesPage() {
  const [data, setData] = useState<PracticesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [templateFilter, setTemplateFilter] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cloned, setCloned] = useState<{ id: string; title: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/practices", { cache: "no-store" });
      const payload = (await response.json()) as PracticesPayload & { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "案例库加载失败");
      setData(payload);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "案例库加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const list = data?.practices ?? [];
    const keyword = query.trim().toLowerCase();
    return list.filter((pack) => {
      if (templateFilter && pack.template_type !== templateFilter) return false;
      if (!keyword) return true;
      return `${pack.title} ${pack.summary} ${pack.framework} ${pack.tags.join(" ")}`
        .toLowerCase()
        .includes(keyword);
    });
  }, [data, query, templateFilter]);

  async function clonePractice(pack: PracticePack) {
    if (!pack.id || busyId) return;
    setBusyId(pack.id);
    setNotice(null);
    setCloned(null);
    try {
      const response = await fetch(`/api/practices/${pack.id}/clone`, { method: "POST" });
      const payload = (await response.json()) as {
        issue?: { id: string; title: string };
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.issue) throw new Error(payload.message ?? payload.error ?? "复刻失败");
      setCloned({ id: payload.issue.id, title: payload.issue.title });
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "复刻失败");
    } finally {
      setBusyId(null);
    }
  }

  async function publishPractice(issueId: string) {
    if (busyId) return;
    setBusyId(issueId);
    setNotice(null);
    try {
      const response = await fetch("/api/practices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issue_id: issueId }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "公开失败");
      setNotice("已脱敏公开到全国案例库，其他小区可以一键复刻这套议事结构。");
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "公开失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <AppNav mobileHidden={false} />
      <main className="mx-auto max-w-5xl px-4 pb-20 pt-6">
        <header className="rounded-3xl bg-gradient-to-br from-[#123f3b] via-[#155a52] to-[#0f332f] p-6 text-white shadow-[0_24px_60px_-40px_rgba(18,63,59,0.9)]">
          <p className="text-[10px] tracking-[0.4em] text-emerald-200/80">议见 · 跨社区协作</p>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">全国优秀协商案例</h1>
          <p className="mt-2 max-w-2xl text-xs leading-6 text-emerald-50/80">
            把别的社区跑通过的议事结构，直接搬回自己小区。复刻只带阶段设置、讨论框架和指标默认值，
            不会带入别人的立场、投票或共识结论——你们小区的事，还是你们自己谈。
          </p>
          <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-emerald-100/80">
            <span className="rounded-full bg-white/10 px-2.5 py-1">已脱敏公开</span>
            <span className="rounded-full bg-white/10 px-2.5 py-1">结构可复用</span>
            <span className="rounded-full bg-white/10 px-2.5 py-1">结论不外带</span>
          </div>
        </header>

        <section className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            data-testid="practice-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索：加装电梯、停车位、文明养宠…"
            className="min-w-0 flex-1 rounded-full border border-orange-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-orange-400"
          />
          <select
            data-testid="practice-filter"
            value={templateFilter}
            onChange={(event) => setTemplateFilter(event.target.value)}
            className="rounded-full border border-orange-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-orange-400"
          >
            <option value="">全部类型</option>
            <option value="resource_allocation">资源分配</option>
            <option value="behavior_norms">行为规约</option>
            <option value="public_funds">公共资金</option>
            <option value="public_repair">公共维修</option>
          </select>
        </section>

        {notice && (
          <p data-testid="practice-notice" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {notice}
          </p>
        )}

        {cloned && (
          <div data-testid="practice-cloned" className="mt-3 rounded-2xl border border-teal-200 bg-teal-50 p-4">
            <p className="text-sm font-medium text-teal-900">复刻成功：{cloned.title}</p>
            <p className="mt-1 text-xs leading-5 text-teal-800/80">
              议题已创建在本小区，当前处于发起与准入阶段。请先核对事实与相关方范围，再进入议题塑形。
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link
                href={`/issue/${cloned.id}/room`}
                className="rounded-full bg-teal-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-900"
              >
                进入议见厅
              </Link>
              <Link
                href={`/console/issue/${cloned.id}`}
                className="rounded-full border border-teal-300 bg-white px-3 py-1.5 text-xs text-teal-800"
              >
                打开议事工作台
              </Link>
            </div>
          </div>
        )}

        {loading && <p className="mt-6 text-sm text-black/45">小议正在翻阅各地案例库……</p>}
        {error && <p className="mt-6 text-sm text-rose-600">{error}</p>}

        {!loading && !error && filtered.length === 0 && (
          <div className="mt-6 rounded-2xl border border-dashed border-orange-200 bg-white/70 p-6 text-center text-sm text-stone-500">
            还没有匹配的公开案例。居委会可以在下方把本小区的「有共识结案」脱敏公开，成为别人的参考。
          </div>
        )}

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {filtered.map((pack) => {
            const expanded = openId === pack.id;
            return (
              <article
                key={pack.id}
                data-testid="practice-card"
                className="flex min-w-0 flex-col rounded-3xl border border-orange-100 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800">
                    {TEMPLATE_LABEL[pack.template_type] ?? pack.template_type}
                  </span>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-500">
                    共识阈值 {Math.round(pack.consensus_threshold * 100)}%
                  </span>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-500">
                    {pack.community_label}
                  </span>
                </div>
                <h2 className="mt-2 text-base font-semibold leading-6 text-stone-900">{pack.title}</h2>
                <p className="mt-1 text-[11px] leading-5 text-stone-500">{pack.summary}</p>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-stone-500">
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-800">
                    {pack.stats.member_bucket}参与
                  </span>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-800">
                    {pack.stats.rounds} 轮表达
                  </span>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-800">
                    {pack.stats.days} 天结案
                  </span>
                  {pack.stats.pauses > 0 && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">
                      {pack.stats.pauses} 次休会
                    </span>
                  )}
                </div>

                <div className="mt-3 min-w-0">
                  <p className={`text-[11px] leading-5 text-stone-600 ${expanded ? "" : "line-clamp-3"}`}>
                    {pack.framework}
                  </p>
                  <button
                    type="button"
                    onClick={() => setOpenId(expanded ? null : pack.id ?? null)}
                    className="mt-1 text-[11px] font-medium text-teal-700 hover:underline"
                  >
                    {expanded ? "收起讨论框架" : "展开讨论框架与阶段玩法"}
                  </button>
                </div>

                {expanded && (
                  <div className="mt-2 space-y-2 rounded-xl bg-stone-50 p-3">
                    {pack.stage_playbook.length > 0 && (
                      <div>
                        <p className="text-[10px] font-medium text-stone-600">阶段玩法</p>
                        <ul className="mt-1 space-y-1 text-[11px] leading-5 text-stone-600">
                          {pack.stage_playbook.map((item) => (
                            <li key={item.stage}>
                              <span className="text-teal-800">{STAGE_LABEL[item.stage] ?? item.stage}：</span>
                              {item.tip}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {pack.metrics.length > 0 && (
                      <div>
                        <p className="text-[10px] font-medium text-stone-600">可量化指标</p>
                        <ul className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-stone-600">
                          {pack.metrics.map((metric) => (
                            <li key={metric.id} className="rounded-full bg-white px-2 py-0.5 ring-1 ring-stone-200">
                              {metric.label}（默认 {metric.default_value}
                              {metric.unit}）
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="text-[10px] leading-5 text-stone-500">
                      谈拢卡模板：原案例 {pack.consensus_skeleton.item_count} 条共识事项、
                      {pack.consensus_skeleton.condition_count} 条条件。{pack.consensus_skeleton.minority_rule}
                    </p>
                  </div>
                )}

                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <Link
                    href={`/practices?focus=${pack.id}`}
                    className="text-[11px] text-black/35"
                    aria-hidden
                    tabIndex={-1}
                  >
                    {pack.published_at ? new Date(pack.published_at).toLocaleDateString("zh-CN") : ""}
                  </Link>
                  <button
                    type="button"
                    data-testid="practice-clone"
                    disabled={!data?.can_publish || busyId === pack.id}
                    onClick={() => void clonePractice(pack)}
                    className="rounded-full bg-[#FF7A45] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#ff8a5c] disabled:cursor-not-allowed disabled:bg-stone-300"
                  >
                    {busyId === pack.id ? "正在复刻…" : data?.can_publish ? "一键复刻到本小区" : "仅居委会可复刻"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {data?.can_publish && (
          <section className="mt-8 rounded-3xl border border-orange-100 bg-white p-5">
            <h2 className="text-sm font-semibold text-stone-900">公开我的结案案例</h2>
            <p className="mt-1 text-[11px] leading-5 text-stone-500">
              只公开「有共识结案」的议题，并自动脱敏小区名、楼栋号、门牌号、手机号与身份证号。
              公开包不包含任何立场卡原文、投票结果或共识结论。
            </p>
            {data.candidates.length === 0 ? (
              <p className="mt-3 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500">
                本小区还没有「有共识结案」的议题。
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {data.candidates.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-stone-800">{item.title}</p>
                      <p className="text-[10px] text-black/40">
                        {TEMPLATE_LABEL[item.template_type] ?? item.template_type}
                        {item.closed_at ? ` · ${new Date(item.closed_at).toLocaleDateString("zh-CN")} 结案` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Link
                        href={`/console/issue/${item.id}`}
                        className="rounded-full border border-stone-200 px-2.5 py-1 text-[11px] text-stone-600"
                      >
                        查看
                      </Link>
                      <button
                        type="button"
                        data-testid="practice-publish"
                        disabled={item.published || busyId === item.id}
                        onClick={() => void publishPractice(item.id)}
                        className="rounded-full bg-teal-800 px-3 py-1 text-[11px] font-medium text-white disabled:bg-stone-300"
                      >
                        {item.published ? "已公开" : busyId === item.id ? "脱敏中…" : "脱敏并公开"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </>
  );
}
