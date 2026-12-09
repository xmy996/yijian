import { formatMetric } from "@/lib/interest-metrics";
import type { CompromiseSuggestion } from "@/lib/compromise";

export function CompromiseCard({ suggestion }: { suggestion: CompromiseSuggestion }) {
  return (
    <section data-testid="compromise-suggestion" className="overflow-hidden rounded-2xl border border-orange-300 bg-[#fffaf2]">
      <header className="border-b border-orange-200 bg-orange-100/60 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-orange-700 px-2 py-0.5 text-[10px] font-medium text-white">折中逼近提示</span>
          <span className="text-[11px] text-orange-900/70">只提供台阶，不替任何人做决定</span>
        </div>
        <p className="mt-2 text-sm font-semibold leading-6 text-orange-950">{suggestion.opening}</p>
      </header>

      <div className="p-3">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-white/80 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs text-stone-500">{suggestion.gap.label}</p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              {formatMetric(suggestion.gap.min, suggestion.gap.unit)} ↔ {formatMetric(suggestion.gap.max, suggestion.gap.unit)}
            </p>
          </div>
          <strong className="shrink-0 text-base text-orange-700 sm:text-lg">差 {formatMetric(suggestion.gap.gap, suggestion.gap.unit)}</strong>
        </div>

        {suggestion.host_note && <p className="mt-2 text-xs leading-5 text-stone-600">{suggestion.host_note}</p>}

        <ol className="mt-3 space-y-2">
          {suggestion.options.map((option, index) => (
            <li key={option.id} data-testid="compromise-option" className="flex gap-2.5 rounded-xl border border-orange-100 bg-white p-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-semibold text-orange-800">
                {index + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-stone-900">{option.title}</h3>
                <p className="mt-1 text-xs leading-5 text-stone-600">{option.detail}</p>
              </div>
            </li>
          ))}
        </ol>

        {suggestion.cases.length > 0 && (
          <div className="mt-3 rounded-xl bg-teal-50 p-2.5 text-xs text-teal-900">
            <p className="font-medium">相似案例只作参考</p>
            <ul className="mt-1 space-y-1">
              {suggestion.cases.map((item) => (
                <li key={item.id}>
                  {/^https?:\/\//.test(item.source_ref) ? (
                    <a href={item.source_ref} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                      {item.title} ↗
                    </a>
                  ) : (
                    <span>{item.title}{item.source_ref ? `（${item.source_ref}）` : ""}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="mt-3 border-t border-orange-100 pt-3 text-sm font-medium leading-6 text-orange-950">{suggestion.question}</p>
        <p className="mt-1 text-[11px] leading-5 text-stone-500">
          触发依据：{suggestion.deadlock_reason}。所有金额均为试算，须由相关方主动确认后才可能写入方案或谈拢卡。
        </p>
      </div>
    </section>
  );
}
