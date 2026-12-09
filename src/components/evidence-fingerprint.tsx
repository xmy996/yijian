"use client";

import { useState } from "react";
import { formatEvidenceTime, type EvidenceInfo } from "@/lib/evidence";

/**
 * 数据指纹：展示文件的 SHA-256 摘要。
 * verified=false 表示核心数据在指纹固化后被改动过，需要人工复核。
 */
export function EvidenceFingerprint({
  evidence,
  label,
}: {
  evidence?: EvidenceInfo | null;
  label: string;
}) {
  const [copied, setCopied] = useState(false);
  if (!evidence || !evidence.hash) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(evidence.hash);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      data-testid="evidence-fingerprint"
      className="mt-6 rounded-xl border border-stone-200 bg-stone-50/80 px-4 py-3 text-left"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-stone-700">🔒 {label}数据指纹</span>
        <span
          className={
            evidence.verified
              ? "rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-800"
              : "rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-800"
          }
          data-testid="evidence-verify-status"
        >
          {evidence.verified ? "校验通过 · 未被篡改" : "校验失败 · 核心数据已变动"}
        </span>
        <button
          type="button"
          onClick={copy}
          className="ml-auto rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-[10px] text-stone-600 hover:border-stone-500"
        >
          {copied ? "已复制" : "复制指纹"}
        </button>
      </div>
      <p className="mt-2 break-all font-mono text-[10px] leading-5 text-stone-600">{evidence.hash}</p>
      <p className="mt-1 text-[10px] leading-5 text-stone-400">
        SHA-256 · 生成于 {formatEvidenceTime(evidence.at)} · 参与摘要：操作者、时间、文件核心数据。
        任何人修改核心条款都会导致哈希不匹配。
      </p>
    </section>
  );
}
