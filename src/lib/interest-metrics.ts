/** 利益显微镜：把“采光、分摊、噪音、维保”转成可滑动的数字指标。 */

export type MetricUnit = "元" | "%" | "天" | "小时" | "分贝" | "个" | "年";

export interface InterestMetric {
  id: string;
  label: string;
  unit: MetricUnit;
  min: number;
  max: number;
  step: number;
  default_value: number;
  description: string;
}

export interface InterestMetricValue {
  id: string;
  label: string;
  unit: MetricUnit;
  value: number;
}

export interface InterestGap {
  id: string;
  label: string;
  unit: MetricUnit;
  min: number;
  max: number;
  gap: number;
  samples: number;
}

function metric(
  id: string,
  label: string,
  unit: MetricUnit,
  min: number,
  max: number,
  step: number,
  defaultValue: number,
  description: string
): InterestMetric {
  return { id, label, unit, min, max, step, default_value: defaultValue, description };
}

export function metricsForTemplate(templateType: string | null | undefined, title: string): InterestMetric[] {
  const key = `${templateType ?? ""} ${title}`;
  if (/电梯|elevator/.test(key)) {
    return [
      metric("high_share", "高层每户可承受分摊上限", "元", 0, 200000, 5000, 50000, "六楼及以上住户愿意承担的一次性费用上限"),
      metric("low_compensation", "一层可接受的最低补偿", "元", 0, 100000, 2000, 20000, "一层住户因采光、噪音影响要求的最低补偿"),
      metric("noise_days", "可接受的施工噪音期", "天", 0, 180, 5, 60, "连续施工、打孔等高噪音阶段的天数"),
      metric("maintenance_years", "后期维保责任年限", "年", 1, 30, 1, 10, "电梯公司或物业承诺免费维保的年限"),
    ];
  }
  if (/停车|车位|parking/.test(key)) {
    return [
      metric("monthly_fee", "每户可承受月租上限", "元", 0, 1000, 20, 200, "地面或地下车位的月租金上限"),
      metric("rent_share", "公共收益分成比例", "%", 0, 100, 5, 50, "车位收益归全体业主的比例（%）"),
      metric("old_priority", "老住户优先比例", "%", 0, 100, 5, 60, "固定车位中留给老住户抽签的比例（%）"),
      metric("visitor_spots", "访客车位保留数量", "个", 0, 100, 1, 10, "不参与固定分配、供临时访客使用的车位"),
    ];
  }
  if (/噪音|广场舞|宠物|noise|pet/.test(key)) {
    return [
      metric("quiet_hour", "每日安静时段起点", "小时", 18, 24, 1, 21, "晚上几点后停止高噪音活动"),
      metric("decibel", "可接受音量上限", "分贝", 30, 80, 5, 55, "活动区域边界处的实测音量"),
      metric("compensation", "受影响住户补偿", "元", 0, 50000, 1000, 5000, "一次性或年度补偿金额"),
      metric("active_days", "每周可活动天数", "天", 0, 7, 1, 5, "允许开展活动的天数"),
    ];
  }
  return [
    metric("budget", "每户可承受费用上限", "元", 0, 200000, 5000, 30000, "本次事项每户分摊的费用上限"),
    metric("share", "公共收益承担比例", "%", 0, 100, 5, 50, "由公共收益承担的比例（%）"),
    metric("duration", "可接受的施工/调整期", "天", 0, 365, 5, 60, "施工或规则调整的过渡期"),
    metric("compensation", "受影响方补偿底线", "元", 0, 100000, 2000, 10000, "受影响住户要求的最低补偿"),
  ];
}

function clamp(value: unknown, item: InterestMetric): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return item.default_value;
  return Math.min(item.max, Math.max(item.min, numeric));
}

export function normalizeMetricDefinitions(value: unknown): InterestMetric[] {
  if (!Array.isArray(value)) return [];
  const out: InterestMetric[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.slice(0, 40) : "";
    const label = typeof row.label === "string" ? row.label.slice(0, 40) : "";
    const unit = typeof row.unit === "string" ? (row.unit as MetricUnit) : null;
    if (!id || !label || !unit) continue;
    const item: InterestMetric = {
      id,
      label,
      unit,
      min: Number(row.min),
      max: Number(row.max),
      step: Number(row.step) || 1,
      default_value: Number(row.default_value),
      description: typeof row.description === "string" ? row.description.slice(0, 120) : "",
    };
    if (![item.min, item.max, item.default_value].every(Number.isFinite) || item.max <= item.min) continue;
    item.default_value = clamp(item.default_value, item);
    out.push(item);
  }
  return out.slice(0, 6);
}

export function normalizeInterestValues(value: unknown, metrics: InterestMetric[]): InterestMetricValue[] {
  if (!Array.isArray(value) || metrics.length === 0) return [];
  return metrics.map((item) => {
    const raw = value.find((entry) => entry && typeof entry === "object" && (entry as Record<string, unknown>).id === item.id);
    const numeric = raw ? (raw as Record<string, unknown>).value : item.default_value;
    return { id: item.id, label: item.label, unit: item.unit, value: clamp(numeric, item) };
  });
}

export function metricValuesToBoundaries(values: InterestMetricValue[]): string[] {
  return values.map((item) => `${item.label}：${item.value.toLocaleString("zh-CN")}${item.unit === "%" ? "%" : item.unit}`);
}

/** 从 position_cards.acceptable_boundaries（数组或 {boundaries, metrics}）中提取数字 */
export function extractInterestValues(value: unknown): InterestMetricValue[] {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).metrics : null;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      id: String(item.id ?? ""),
      label: String(item.label ?? ""),
      unit: String(item.unit ?? "元") as MetricUnit,
      value: Number(item.value),
    }))
    .filter((item) => item.id && Number.isFinite(item.value));
}

export function computeGaps(metrics: InterestMetric[], cards: InterestMetricValue[][]): InterestGap[] {
  return metrics.flatMap((metricItem) => {
    const values = cards
      .map((card) => card.find((item) => item.id === metricItem.id)?.value)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    if (values.length === 0) return [];
    const min = Math.min(...values);
    const max = Math.max(...values);
    return [{
      id: metricItem.id,
      label: metricItem.label,
      unit: metricItem.unit,
      min,
      max,
      gap: Math.round((max - min) * 100) / 100,
      samples: values.length,
    }];
  });
}

export function formatMetric(value: number, unit: MetricUnit): string {
  return `${value.toLocaleString("zh-CN")}${unit === "%" ? "%" : unit}`;
}
