import { INSUFFICIENT_EVIDENCE_MESSAGE } from "@/lib/kb";

const LAYER_LABEL: Record<string, string> = {
  normative: "规范",
  case: "案例",
  procedural: "程序",
};

export function CitationAnchor({
  entryId,
  title,
  sourceRef,
  content,
  similarity,
  layer,
  aiGenerated,
  verified,
}: {
  entryId: string;
  title: string;
  sourceRef: string;
  content?: string | null;
  similarity?: number | null;
  layer?: string | null;
  aiGenerated?: boolean;
  verified?: boolean;
}) {
  const isExternal = /^https?:\/\//i.test(sourceRef);
  return (
    <li className="rounded-lg border border-black/10 bg-white p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium leading-5">{title}</div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {layer ? (
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-600">
              {LAYER_LABEL[layer] ?? layer}
            </span>
          ) : null}
          {typeof similarity === "number" ? (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] text-emerald-700">
              相关度 {(similarity * 100).toFixed(0)}%
            </span>
          ) : null}
          {aiGenerated && verified !== true ? (
            <span
              data-testid="unverified-badge"
              className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800"
            >
              仅供参考，未核实
            </span>
          ) : null}
        </div>
      </div>
      {aiGenerated && verified !== true ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] leading-4 text-amber-800">
          这是 AI 自动复盘生成的线索，居委会尚未核实。引用前请回到原始议题或咨询居委会，不要直接当作政策依据。
        </p>
      ) : null}
      {content ? (
        <details className="mt-2 group">
          <summary className="cursor-pointer list-none text-xs text-blue-700 hover:underline">
            查看知识库原文 ▾
          </summary>
          <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-stone-700">
            {content}
          </p>
        </details>
      ) : null}
      <a
        data-testid="citation-anchor"
        href={isExternal ? sourceRef : `/kb?entry=${entryId}`}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-block text-xs text-blue-700 underline"
      >
        依据原文出处：{sourceRef}
      </a>
    </li>
  );
}

export function InsufficientEvidence() {
  return (
    <p
      data-testid="kb-insufficient"
      className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800"
    >
      {INSUFFICIENT_EVIDENCE_MESSAGE}
    </p>
  );
}
