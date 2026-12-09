"use client";

import {
  formatMetric,
  type InterestGap,
  type InterestMetric,
  type InterestMetricValue,
} from "@/lib/interest-metrics";

export function InterestMetricsCard({
  metrics,
  values,
  gaps,
  cardCount,
  disabled,
  onChange,
}: {
  metrics: InterestMetric[];
  values: InterestMetricValue[];
  gaps: InterestGap[];
  cardCount: number;
  disabled?: boolean;
  onChange: (id: string, value: number) => void;
}) {
  if (metrics.length === 0) return null;
  return (
    <section
      data-testid="interest-metrics"
      className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5 shadow-sm"
    >
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium text-teal-900">利益显微镜</h2>
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] text-teal-800">
          {metrics.length} 个可量化指标
        </span>
      </header>
      <p className="mt-1 text-xs leading-5 text-teal-900/70">
        别只讲道理。把滑块拉到你真实的底线；提交立场卡后，系统会算出各方在金额和比例上的实际差距。
      </p>

      <ul className="mt-3 space-y-3">
        {metrics.map((metric) => {
          const value = values.find((item) => item.id === metric.id)?.value ?? metric.default_value;
          return (
            <li key={metric.id} className="rounded-xl bg-white/85 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label htmlFor={`metric-${metric.id}`} className="text-sm text-stone-800">
                  {metric.label}
                </label>
                <strong className="text-sm text-teal-800">{formatMetric(value, metric.unit)}</strong>
              </div>
              <input
                id={`metric-${metric.id}`}
                type="range"
                min={metric.min}
                max={metric.max}
                step={metric.step}
                value={value}
                disabled={disabled}
                onChange={(event) => onChange(metric.id, Number(event.target.value))}
                aria-valuetext={formatMetric(value, metric.unit)}
                data-testid={`metric-slider-${metric.id}`}
                className="interest-range mt-1 h-11 w-full accent-teal-700"
              />
              <div className="flex justify-between text-[10px] text-stone-400">
                <span>{formatMetric(metric.min, metric.unit)}</span>
                <span>{formatMetric(metric.max, metric.unit)}</span>
              </div>
              <p className="mt-1 text-[11px] leading-4 text-stone-500">{metric.description}</p>
            </li>
          );
        })}
      </ul>

      {gaps.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3" data-testid="interest-gaps">
          <h3 className="text-xs font-medium text-amber-900">
            已提交的 {cardCount} 份立场卡，数字差距如下
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs text-amber-900">
            {gaps.map((gap) => (
              <li key={gap.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium">{gap.label}</span>
                <span>最低 {formatMetric(gap.min, gap.unit)}</span>
                <span>最高 {formatMetric(gap.max, gap.unit)}</span>
                <span className="rounded-full bg-amber-200/70 px-2 py-0.5">
                  差距 {formatMetric(gap.gap, gap.unit)}
                </span>
              </li>
            ))}
          </ul>
          {cardCount < 2 && <p className="mt-2 text-[11px] text-amber-800/70">再来一份立场卡，差距会更完整。</p>}
        </div>
      )}
    </section>
  );
}
