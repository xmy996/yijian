/**
 * 社区案例模板库：把已经跑通过的议题预设成“拿来即用”的模板。
 *
 * 模板只提供议题结构、预算上限、共识阈值和量化指标默认值；
 * 不预置任何投票结果、立场卡或共识结论，避免把演示数据伪装成居民决议。
 */
import type { InterestMetric } from "@/lib/interest-metrics";

export interface CaseTemplate {
  id: string;
  title: string;
  /** 一句话说明这个模板解决什么问题 */
  subtitle: string;
  template_type: "resource_allocation" | "behavior_norms" | "public_funds";
  description: string;
  consensus_threshold: number;
  budget?: number;
  scope: "community" | "building";
  buildings?: string[];
  tags: string[];
  highlights: string[];
  /** 进入议见厅后作为第一条系统说明，帮助主持人快速开场 */
  briefing: string;
  metrics: InterestMetric[];
}

function metric(
  id: string,
  label: string,
  unit: InterestMetric["unit"],
  min: number,
  max: number,
  step: number,
  defaultValue: number,
  description: string
): InterestMetric {
  return { id, label, unit, min, max, step, default_value: defaultValue, description };
}

export const CASE_TEMPLATES: CaseTemplate[] = [
  {
    id: "elevator-cost-share",
    title: "6号楼加装电梯：费用分摊与低层补偿",
    subtitle: "老小区加装电梯的完美测算表，先把钱和采光说清楚。",
    template_type: "public_funds",
    description: [
      "背景：6号楼共 6 层 12 户，拟加装一部电梯，总预算约 68 万元（含井道、设备、管线迁移与首年维保）。",
      "预设测算：按楼层系数分摊，一层不承担建设费并设补偿区间；二层系数 0.5，三层 0.8，四层 1.0，五层 1.2，六层 1.4。",
      "需要谈拢的三件事：1）高层每户可承受的分摊上限；2）一层可接受的最低采光与噪音补偿；3）施工噪音期与后期维保年限。",
      "说明：以上只是居委会准备的测算底稿，不是居民决议。最终分摊与补偿必须由相关方在立场卡和谈拢卡中逐项确认。",
    ].join("\n"),
    consensus_threshold: 0.75,
    budget: 680000,
    scope: "building",
    buildings: ["6号楼"],
    tags: ["加装电梯", "费用分摊", "低层补偿"],
    highlights: [
      "按楼层系数自动展开分摊测算",
      "预置高层分摊上限与一层补偿滑块",
      "把施工噪音期、维保年限一起谈",
    ],
    briefing:
      "本议题由「老小区加装电梯」案例模板创建。\n居委会已准备 68 万元总预算和楼层分摊系数，但分摊上限、低层补偿、施工噪音期与维保年限仍需相关方逐项表达。\n请先补充本楼实际户数、管线迁移报价等事实，再进入立场表达。",
    metrics: [
      metric("high_share", "高层每户可承受分摊上限", "元", 0, 200000, 5000, 60000, "六楼住户愿意承担的一次性建设费用上限"),
      metric("low_compensation", "一层可接受的最低补偿", "元", 0, 100000, 2000, 30000, "一层住户因采光、噪音影响要求的最低补偿"),
      metric("noise_days", "可接受的施工噪音期", "天", 0, 180, 5, 45, "连续打孔、浇筑等高噪音阶段的天数"),
      metric("maintenance_years", "后期维保责任年限", "年", 1, 30, 1, 10, "电梯公司或物业承诺免费维保的年限"),
    ],
  },
  {
    id: "pet-covenant",
    title: "小区文明养宠公约（条款草案）",
    subtitle: "文明养宠公约的条款草案，把遛狗时间和电梯避让写成可执行规则。",
    template_type: "behavior_norms",
    description: [
      "背景：小区养宠家庭增多，电梯避让、夜间吠叫、公共区域粪便清理成为高频矛盾。",
      "预设条款草案：1）携犬出户必须束牵引绳，电梯内主动避让老人、儿童和怕犬居民；2）每日 22:00 至次日 7:00 为安静时段，不得在楼道、阳台放任犬只持续吠叫；3）宠物在公共区域排泄，主人须立即清理；4）大型犬进入儿童活动区须佩戴嘴套或绕行。",
      "需要谈拢的三件事：1）每日可放开牵引的活动时长与区域；2）夜间安静时段起点；3）违约公益金的额度与用途。",
      "说明：草案只是讨论起点，不替代居民表决；具体条款、例外情形和执罚方式须由相关方逐项确认。",
    ].join("\n"),
    consensus_threshold: 0.7,
    scope: "community",
    tags: ["文明养宠", "公约草案", "邻里关系"],
    highlights: [
      "4 条可直接讨论的公约草案",
      "预置安静时段与活动时长滑块",
      "违约公益金用途可谈",
    ],
    briefing:
      "本议题由「文明养宠公约」案例模板创建。\n草案已列出牵引绳、电梯避让、安静时段、排泄物清理和大型犬避让五类场景，但具体时段、公益金额度和例外情形仍待相关方确认。\n请先把本小区已有的养宠矛盾和物业现行规定补充进来，再逐条讨论。",
    metrics: [
      metric("off_leash_hours", "每日可放开牵引的活动时长", "小时", 0, 6, 0.5, 1, "在指定活动区域可不束牵引绳的每日累计时长"),
      metric("quiet_hour", "夜间安静时段起点", "小时", 18, 24, 1, 22, "晚上几点后不得放任犬只持续吠叫"),
      metric("fine_amount", "违约公益金", "元", 0, 2000, 100, 200, "首次违反公约时自愿缴纳的社区公益金"),
      metric("walk_days", "每周集中遛宠活动天数", "天", 0, 7, 1, 2, "物业或志愿者组织集中遛宠、宣传劝导的天数"),
    ],
  },
  {
    id: "parking-budget",
    title: "地面停车位改造：28 万元预算怎么分",
    subtitle: "停车位改造的预算分配模板，老住户优先与访客车位一起算。",
    template_type: "resource_allocation",
    description: [
      "背景：小区现有地面停车 32 个，拟投入 28 万元改造划线、监控、道闸与绿化迁移。",
      "预设预算：道闸与监控 9 万元，划线及地坪 6 万元，绿化迁移与补植 5 万元，照明与排水 4 万元，首年运维 4 万元。",
      "需要谈拢的三件事：1）每户可承受的月租上限；2）车位收益归全体业主的比例；3）固定车位中老住户优先比例与访客车位保留数量。",
      "说明：预算科目是居委会准备的测算底稿，不构成分配决定；租金、分成、优先比例均须由相关方确认。",
    ].join("\n"),
    consensus_threshold: 0.7,
    budget: 280000,
    scope: "community",
    tags: ["停车位", "预算分配", "老住户优先"],
    highlights: [
      "28 万元预算按科目拆开",
      "月租、收益分成、优先比例预设滑块",
      "访客车位数量一并谈",
    ],
    briefing:
      "本议题由「停车位改造预算」案例模板创建。\n28 万元预算已按道闸监控、划线地坪、绿化迁移、照明排水和首年运维拆分，但月租上限、公共收益分成、老住户优先比例和访客车位数量仍需相关方确认。\n请先补充现有车位数量、产权归属和物业收费现状，再进入立场表达。",
    metrics: [
      metric("monthly_fee", "每户可承受月租上限", "元", 0, 1000, 20, 150, "地面或地下车位的月租金上限"),
      metric("rent_share", "公共收益分成比例", "%", 0, 100, 5, 60, "车位收益归全体业主的比例（%）"),
      metric("old_priority", "老住户优先比例", "%", 0, 100, 5, 70, "固定车位中留给老住户抽签的比例（%）"),
      metric("visitor_spots", "访客车位保留数量", "个", 0, 100, 1, 8, "不参与固定分配、供临时访客使用的车位"),
    ],
  },
];

const TEMPLATE_MAP = new Map(CASE_TEMPLATES.map((item) => [item.id, item]));

export function getCaseTemplate(id: string | null | undefined): CaseTemplate | null {
  if (!id) return null;
  return TEMPLATE_MAP.get(id) ?? null;
}
