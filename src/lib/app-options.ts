import type { IssueStage } from "@/lib/stage-machine";
import type { OwnershipStatus } from "@/lib/ownership";

/** 议题模板：面向真实高频场景，简洁四类；历史模板仅用于展示兼容 */
export const TEMPLATE_OPTIONS = [
  { value: "resource_allocation", label: "资源分配（车位划分等）" },
  { value: "behavior_norms", label: "行为规约（养宠 / 噪音等）" },
  { value: "public_repair", label: "公共维修（漏水 / 管道等）" },
  { value: "public_funds", label: "公共资金（维修基金等）" },
  { value: "quick_poll", label: "极简表决（单选 / 多选投票）" },
] as const;

const TEMPLATE_LABELS: Record<string, string> = Object.fromEntries(
  TEMPLATE_OPTIONS.map((item) => [item.value, item.label])
);

// 历史议题模板的中文名，保证老数据仍能正确显示
const LEGACY_TEMPLATE_LABELS: Record<string, string> = {
  elevator: "加装电梯",
  parking: "停车位",
  pet: "宠物管理",
  noise: "噪音",
  public_space: "公共空间",
  property_fee: "物业费",
};

export function templateLabel(value: string): string {
  return TEMPLATE_LABELS[value] ?? LEGACY_TEMPLATE_LABELS[value] ?? value;
}

/** 议见分身：价值偏好标签（最多 5 个） */
export const VALUE_TAG_OPTIONS = [
  "务实",
  "公平优先",
  "程序正义",
  "邻里互助",
  "风险谨慎",
  "效率优先",
  "长者友好",
] as const;

/** 议见分身：关注领域 */
export const CONCERN_DOMAIN_OPTIONS = [
  "车位与资源",
  "养宠与噪音",
  "公共维修",
  "公共资金",
  "邻里关系",
  "环境与安全",
] as const;

/** 议见分身：表达风格 */
export const EXPRESSION_STYLE_OPTIONS = [
  { value: "direct", label: "直接简洁" },
  { value: "gentle", label: "温和委婉" },
  { value: "facts_first", label: "先讲事实" },
  { value: "feelings_first", label: "先讲感受" },
] as const;

/** 与 negotiation_profiles / /api/me 返回一致的画像结构 */
export interface PersonaProfile {
  display_name: string;
  value_tags: string[];
  concern_domains: string[];
  expression_style: string;
  proxy_signal_enabled: boolean;
  /** 所属楼栋（微观网格议事用），空字符串表示未绑定 */
  building?: string;
  /** 产权状态：业主 / 租户 / 家属；未设置时按业主处理 */
  ownership?: OwnershipStatus | null;
}

/** 进入 /me 时的占位初始值，真实数据由 /api/me 从 negotiation_profiles 加载覆盖 */
export const DEFAULT_PERSONA: PersonaProfile = {
  display_name: "居民",
  value_tags: [],
  concern_domains: [],
  expression_style: "facts_first",
  proxy_signal_enabled: false,
  building: "",
  ownership: null,
};

/** 首页 / 治理台议题列表项：与 /api/issues、/api/admin/overview 返回对齐 */
export interface IssueListItem {
  id: string;
  title: string;
  description: string;
  template_type: string;
  current_stage: IssueStage;
  member_count: number;
  updated_at: string;
  pending_action: string;
  archived?: boolean;
  closure_type?: string | null;
  scope?: "community" | "building";
  buildings?: string[];
  /** 快速表态分布（议题广场卡片的支持 / 反对比例） */
  stance_support?: number;
  stance_oppose?: number;
  stance_abstain?: number;
  /** 议题热度：消息数 / 附件数 */
  message_count?: number;
  attachment_count?: number;
}

/** 治理台知识库审核条目：与 /api/admin/overview 返回对齐 */
export interface KbReviewItem {
  id: string;
  layer: "normative" | "case" | "procedural";
  title: string;
  content?: string;
  source_ref: string;
  community_id?: string | null;
  submitted_by: string;
  submitted_at: string;
  review_status?: "pending" | "approved" | "rejected";
}
