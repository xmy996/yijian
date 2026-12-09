import type { InterestMetricValue } from "./interest-metrics.ts";

export interface PositionCardInput {
  position?: unknown;
  reasons?: unknown;
  acceptable_boundaries?: unknown;
  interest_values?: unknown;
}

export interface CleanPositionCard {
  position: string;
  reasons: string;
  acceptable_boundaries: string[];
  interest_values: InterestMetricValue[];
}

export interface PositionCardValidation {
  ok: boolean;
  missing: string[];
  cleaned: CleanPositionCard;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 可接受边界：接受字符串数组、[{condition, tolerance}]，或带 metrics 的结构化对象 */
export function normalizeBoundaries(value: unknown): string[] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.boundaries)) return normalizeBoundaries(record.boundaries);
  }
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim());
    } else if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const condition = asText(record.condition);
      const tolerance = asText(record.tolerance);
      if (condition) out.push(tolerance ? `${condition}（可接受范围：${tolerance}）` : condition);
    }
  }
  return out;
}

/**
 * position-card-validator：position / reasons / acceptable_boundaries 三者齐备。
 * 只做校验与裁剪，不补写、不改写任何用户未表达的内容。
 */
export function validatePositionCard(input: PositionCardInput): PositionCardValidation {
  const cleaned: CleanPositionCard = {
    position: asText(input.position),
    reasons: asText(input.reasons),
    acceptable_boundaries: normalizeBoundaries(input.acceptable_boundaries),
    interest_values: Array.isArray(input.interest_values)
      ? input.interest_values
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map((item) => {
            const min = Number(item.min ?? 0);
            const max = Number(item.max ?? Math.max(Number(item.value ?? 0), 1));
            const value = Number(item.value ?? 0);
            return {
              id: String(item.id ?? "").slice(0, 40),
              label: String(item.label ?? "").slice(0, 40),
              unit: (String(item.unit ?? "元") as InterestMetricValue["unit"]),
              value: Math.min(max, Math.max(min, Number.isFinite(value) ? value : min)),
            };
          })
          .filter((item) => item.id && item.label)
      : [],
  };

  const missing: string[] = [];
  if (!cleaned.position) missing.push("position");
  if (!cleaned.reasons) missing.push("reasons");
  if (cleaned.acceptable_boundaries.length === 0) missing.push("acceptable_boundaries");

  return { ok: missing.length === 0, missing, cleaned };
}

export interface PublishCheckInput {
  status: string;
  confirmed: boolean;
  validation: PositionCardValidation;
}

/**
 * 发布前置条件：必须由用户显式确认，且三项齐备。
 * AI / 前端不得跳过确认直接置为 published。
 */
export function checkPublishable(input: PublishCheckInput): { ok: true } | { ok: false; code: string; status: number; message: string } {
  if (!input.confirmed) {
    return {
      ok: false,
      code: "CONFIRMATION_REQUIRED",
      status: 400,
      message: "立场卡必须由本人逐项确认后才能发布，禁止跳过确认直接发布",
    };
  }
  if (input.status !== "draft") {
    return {
      ok: false,
      code: "INVALID_STATUS_TRANSITION",
      status: 409,
      message: "只有草稿状态的立场卡可以发布",
    };
  }
  if (!input.validation.ok) {
    return {
      ok: false,
      code: "INCOMPLETE_POSITION_CARD",
      status: 400,
      message: `立场卡缺少必填内容：${input.validation.missing.join(" / ")}，请补全后再发布`,
    };
  }
  return { ok: true };
}
