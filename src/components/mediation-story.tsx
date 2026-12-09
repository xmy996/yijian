"use client";

import { useEffect, useState } from "react";
import { mediationStoryText, type MediationStory } from "@/lib/mediation-story";
import { SharePosterButton } from "@/components/mediation-story-share-card";

export function MediationStoryPanel({
  issueId,
  canManage,
  communityName,
}: {
  issueId: string;
  canManage: boolean;
  communityName?: string | null;
}) {
  const [story, setStory] = useState<MediationStory | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch(`/api/issues/${issueId}/mediation-story`)
      .then(async (response) => {
        const payload = (await response.json()) as { story?: MediationStory | null; message?: string };
        if (!response.ok) throw new Error(payload.message ?? "调停手记加载失败");
        if (active) setStory(payload.story ?? null);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "调停手记加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  async function generate() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/mediation-story`, { method: "POST" });
      const payload = (await response.json()) as { story?: MediationStory; message?: string };
      if (!response.ok || !payload.story) throw new Error(payload.message ?? "手记暂时未能生成");
      setStory(payload.story);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "手记暂时未能生成");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(value: string) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }

  async function share(preferSystem: boolean) {
    if (!story) return;
    const confirmed = window.confirm("发布前请核对文中姓名、引语和事实。确认后继续，仍由你决定发送到哪里。");
    if (!confirmed) return;
    setNotice(null);
    const href = `${window.location.origin}/issue/${issueId}/minutes`;
    const content = mediationStoryText(story, href);
    try {
      if (preferSystem && navigator.share) {
        await navigator.share({ title: `社区调停手记｜${story.title}`, text: content });
        setNotice("已打开系统分享面板；是否发送、发送到哪里，由你决定。");
      } else {
        await copyText(content);
        setNotice("全文与纪要链接已复制，可粘贴到公众号编辑器或居民群；平台没有替你自动发布。 ");
      }
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setNotice("暂时无法调用分享功能，请使用“复制全文”后手动粘贴。 ");
    }
  }

  if (loading) {
    return <p className="no-print mt-6 text-center text-xs text-stone-400">正在翻找这次议事的过程底稿…</p>;
  }

  if (!story) {
    if (!canManage && !error) return null;
    return (
      <section className="no-print mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-4" data-testid="mediation-story-empty">
        <h2 className="font-serif text-lg font-semibold text-amber-950">社区调停手记</h2>
        <p className="mt-1 text-xs leading-5 text-amber-900/70">
          从历史结案档案补整理一篇非虚构叙事。只使用公开议事、休会、方案与共识记录，不读取盲评身份。
        </p>
        {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
        {canManage && (
          <button
            type="button"
            data-testid="generate-mediation-story"
            onClick={() => void generate()}
            disabled={busy}
            className="mt-3 min-h-11 rounded-full bg-amber-800 px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy ? "正在核对过程并成文…" : "生成《社区调停手记》"}
          </button>
        )}
      </section>
    );
  }

  const facts = story.facts;
  return (
    <article data-testid="mediation-story" className="mt-8 overflow-hidden rounded-[1.75rem] border border-amber-200/80 bg-[#fffaf0] shadow-xl shadow-amber-950/5">
      <header className="relative border-b border-amber-200/70 px-6 py-7 sm:px-10 sm:py-9">
        <div className="absolute right-6 top-5 font-serif text-7xl leading-none text-amber-800/[0.06]">手记</div>
        <p className="relative text-[11px] font-semibold tracking-[0.28em] text-amber-700">社区调停手记 · NONFICTION</p>
        <h2 className="relative mt-3 max-w-2xl font-serif text-2xl font-bold leading-snug text-stone-900 sm:text-3xl">
          {story.title}
        </h2>
        <dl className="relative mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-stone-500">
          <div><dt className="inline">议事跨度：</dt><dd className="inline font-medium text-stone-700">{facts.duration_days} 天</dd></div>
          <div><dt className="inline">立场卡：</dt><dd className="inline font-medium text-stone-700">{facts.position_card_count} 份</dd></div>
          <div><dt className="inline">正式休会：</dt><dd className="inline font-medium text-stone-700">{facts.pause_count} 次</dd></div>
          <div><dt className="inline">公开发言：</dt><dd className="inline font-medium text-stone-700">{facts.public_message_count} 条</dd></div>
        </dl>
      </header>

      <div className="px-6 py-7 sm:px-10 sm:py-9">
        <div className="mx-auto max-w-prose space-y-5 font-serif text-[16px] leading-loose text-stone-800 sm:text-[17px]">
          {story.paragraphs.map((paragraph, index) => (
            <p key={index} className={index === 0 ? "first-letter:float-left first-letter:mr-2 first-letter:font-serif first-letter:text-5xl first-letter:font-bold first-letter:leading-9 first-letter:text-amber-800" : ""}>
              {paragraph}
            </p>
          ))}
        </div>
        <p className="mx-auto mt-7 max-w-prose border-l-2 border-amber-700/60 pl-4 font-serif text-sm leading-loose text-amber-950/75">{story.closing}</p>

        <details className="no-print mt-7 rounded-xl border border-amber-200/80 bg-white/60 p-3 text-xs text-stone-600">
          <summary className="cursor-pointer font-medium text-amber-900">核对这篇手记的事实底稿</summary>
          <dl className="mt-3 space-y-2 leading-5">
            <div><dt className="font-medium text-stone-800">最早公开软化表达</dt><dd>{facts.first_softening ? `${facts.first_softening.name}：${facts.first_softening.text}` : "没有可明确归因的公开让步记录，正文未虚构。"}</dd></div>
            <div><dt className="font-medium text-stone-800">休会原因</dt><dd>{facts.pause_reasons.join("；") || "本次没有正式休会记录。"}</dd></div>
            <div><dt className="font-medium text-stone-800">NPC 尖锐追问</dt><dd>{facts.npc_questions.join("；") || "本次没有 NPC 追问记录。"}</dd></div>
            <div><dt className="font-medium text-stone-800">未采纳的少数意见</dt><dd>{facts.minority_opinions.join("；") || "谈拢卡未记录少数意见。"}</dd></div>
          </dl>
          <p className="mt-3 text-[10px] text-stone-400">
            来源索引：{story.evidence.message_ids.length} 条消息、{story.evidence.position_card_ids.length} 份立场卡、{story.evidence.pause_report_ids.length} 份休会报告。
            {story.source === "rule_fallback" ? " 当前为事实规则版成文。" : " 当前为 AI 辅助成文，已经过数字与引语校验。"}
          </p>
        </details>

        <div className="no-print mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="copy-mediation-story"
            onClick={() => void share(false)}
            className="min-h-11 rounded-full bg-amber-800 px-5 py-2 text-sm font-medium text-white hover:bg-amber-900"
          >
            复制到公众号 / 居民群
          </button>
          <button
            type="button"
            data-testid="share-mediation-story"
            onClick={() => void share(true)}
            className="min-h-11 rounded-full border border-amber-300 bg-white px-5 py-2 text-sm font-medium text-amber-900 hover:border-amber-600"
          >
            系统分享
          </button>
          <SharePosterButton story={story} issueId={issueId} communityName={communityName} />
        </div>
        {notice && <p className="no-print mt-3 rounded-lg bg-white/70 p-2 text-xs leading-5 text-teal-800">{notice}</p>}
        <p className="mt-6 border-t border-amber-200/70 pt-4 text-[10px] leading-5 text-stone-400">
          本文依据议见平台真实记录整理，AI 只辅助叙事，不替任何一方作决定。对外发布前请相关方核对；少数意见不得因宣传需要而删除或弱化。
        </p>
      </div>
    </article>
  );
}
