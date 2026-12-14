/**
 * 第六十阶段：阳光采买与多方竞价。
 * 规则：只有公共维修 / 公共资金类议题能发起采买；报价公开、可比、可追溯，AI 不推荐“哪家最好”。
 */

export const PROCUREMENT_TEMPLATES = new Set(["public_repair", "public_funds"]);

export function canUseProcurement(templateType: string | null | undefined): boolean {
  return Boolean(templateType && PROCUREMENT_TEMPLATES.has(templateType));
}

export interface ProcurementRequest {
  id: string;
  issue_id: string;
  title: string;
  scope: string;
  budget: number;
  deadline: string | null;
  created_at: string;
}

export interface ProcurementQuote {
  id: string;
  request_id: string;
  vendor_name: string;
  contact: string | null;
  amount: number;
  duration_days: number;
  qualifications: string | null;
  note: string | null;
  created_at: string;
}

export function formatMoney(value: number): string {
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export interface NormalizeResult<T> {
  ok: boolean;
  errors: string[];
  value?: T;
}

export function normalizeProcurementRequest(input: {
  title?: unknown;
  scope?: unknown;
  budget?: unknown;
  deadline?: unknown;
}): NormalizeResult<{ title: string; scope: string; budget: number; deadline: string | null }> {
  const errors: string[] = [];
  const title = clean(input.title, 60);
  const scope = clean(input.scope, 500);
  const budget = typeof input.budget === "number" ? Math.round(input.budget) : Number.NaN;
  const deadline = clean(input.deadline, 30) || null;
  if (title.length < 4) errors.push("需求标题至少 4 个字");
  if (scope.length < 10) errors.push("需求说明至少 10 个字，写清范围与验收标准");
  if (!Number.isFinite(budget) || budget < 100 || budget > 100000000) errors.push("预算需在 100 元到 1 亿元之间");
  if (deadline) {
    const time = new Date(deadline).getTime();
    if (Number.isNaN(time)) errors.push("截止时间格式不正确");
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], value: { title, scope, budget, deadline } };
}

export function normalizeProcurementQuote(input: {
  vendor_name?: unknown;
  contact?: unknown;
  amount?: unknown;
  duration_days?: unknown;
  qualifications?: unknown;
  note?: unknown;
}): NormalizeResult<{
  vendor_name: string;
  contact: string | null;
  amount: number;
  duration_days: number;
  qualifications: string | null;
  note: string | null;
}> {
  const errors: string[] = [];
  const vendorName = clean(input.vendor_name, 40);
  const contact = clean(input.contact, 40) || null;
  const amount = typeof input.amount === "number" ? Math.round(input.amount) : Number.NaN;
  const duration = typeof input.duration_days === "number" ? Math.round(input.duration_days) : Number.NaN;
  const qualifications = clean(input.qualifications, 120) || null;
  const note = clean(input.note, 200) || null;
  if (vendorName.length < 2) errors.push("请填写供应商 / 物业名称");
  if (!Number.isFinite(amount) || amount < 1 || amount > 100000000) errors.push("报价需为正数且不超过 1 亿元");
  if (!Number.isFinite(duration) || duration < 1 || duration > 365) errors.push("施工周期需在 1—365 天之间");
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: { vendor_name: vendorName, contact, amount, duration_days: duration, qualifications, note },
  };
}

/** 只按价格从低到高排序，不评优劣；排序不等于推荐 */
export function sortQuotes<T extends { amount: number }>(quotes: T[]): T[] {
  return [...quotes].sort((a, b) => a.amount - b.amount);
}

export interface QuoteSupportCount {
  quote_id: string;
  count: number;
}

export function supportLabels(quotes: ProcurementQuote[], supports: QuoteSupportCount[]) {
  const map = new Map(supports.map((item) => [item.quote_id, item.count]));
  return quotes.map((quote) => ({ ...quote, support_count: map.get(quote.id) ?? 0 }));
}

/** 报价对比卡的公屏文案：只陈述事实，不说“建议选哪家” */
export function compareCardText(request: ProcurementRequest, quotes: ProcurementQuote[]): string {
  if (quotes.length === 0) {
    return `《${request.title}》已发布需求说明书（预算 ${formatMoney(request.budget)}），等待供应商报价。`;
  }
  const sorted = sortQuotes(quotes);
  const rows = sorted
    .map((quote) => `${quote.vendor_name} ${formatMoney(quote.amount)} / ${quote.duration_days} 天`)
    .join("；");
  return `《${request.title}》已收到 ${quotes.length} 家报价：${rows}。预算 ${formatMoney(
    request.budget
  )}，请居民自行查看资质后表态，AI 不推荐任何一家。`;
}

export function lowestQuote(quotes: ProcurementQuote[]): ProcurementQuote | null {
  if (quotes.length === 0) return null;
  return sortQuotes(quotes)[0];
}
