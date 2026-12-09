export interface ScenarioGuide {
  label: string;
  /** 该场景最典型的分歧焦点（用于分歧地图与 AI 提示） */
  focus: string;
  stakeholders: string[];
  /** 建议的议事规则（轻量、可执行） */
  rules: string[];
  /** 破冰：别人家常见的折中做法 */
  icebreaker: string;
  /** 检索“实战妥协方案库”时用的关键词 */
  caseQuery: string;
}

const GENERIC: ScenarioGuide = {
  label: "社区议题",
  focus: "要不要做、怎么做、谁承担",
  stakeholders: ["支持方", "谨慎方", "社区工作者"],
  rules: ["先定原则，再谈细节", "把底线写成“如果…则…”的条件"],
  icebreaker: "很多社区先从小范围试点，再逐步推广。",
  caseQuery: "社区 议事 折中方案 案例",
};

export const SCENARIO_GUIDES: Record<string, ScenarioGuide> = {
  resource_allocation: {
    label: "资源分配",
    focus: "固定归属还是流动轮换；老住户与新车主谁优先；费用与使用时段如何分摊",
    stakeholders: ["老住户", "新车主", "无车业主", "物业"],
    rules: ["先定公平原则，再抠分配细节", "轮换与补偿并行，给受影响方留台阶"],
    icebreaker: "有的小区用“老住户优先抽签 + 新车主错峰停放”，另有小区实行单双号限停。",
    caseQuery: "车位 划分 错峰 单双号 老住户 新车主 案例",
  },
  behavior_norms: {
    label: "行为规约",
    focus: "安全与自由的边界；养宠/噪音方与受影响方；如何监督与弹性处理",
    stakeholders: ["养宠家庭", "受噪音影响住户", "不养宠住户", "物业"],
    rules: ["先明确安全与休息底线，再谈弹性", "约定提醒与监督方式，而非只靠处罚"],
    icebreaker: "有的小区设“安静时段 + 指定遛狗区”，首次提醒、再犯公示，投诉明显下降。",
    caseQuery: "养宠 噪音 安静时段 遛狗区 规约 案例",
  },
  public_repair: {
    label: "公共维修",
    focus: "修不修、怎么修、谁出钱；工期与日常生活影响如何安排",
    stakeholders: ["受影响住户", "全体业主", "物业", "施工方"],
    rules: ["先定安全底线，再比方案与报价", "明确工期与临时安置，减少扰民"],
    icebreaker: "有的小区按受益程度分摊维修费，并全程公示报价与工期进度。",
    caseQuery: "外墙漏水 下水管 维修 分摊 公示 案例",
  },
  public_funds: {
    label: "公共资金",
    focus: "用多少、先做哪项、谁来监督；账目如何公开透明",
    stakeholders: ["业主委员会", "全体业主", "物业", "社区工作者"],
    rules: ["先定用途优先级，再定额度", "全过程公开账目，重要支出留痕"],
    icebreaker: "有的小区设“维修基金公示栏”，每笔支出附票据与投票记录，争议明显减少。",
    caseQuery: "维修基金 使用 公示 监督 案例",
  },
  // 历史模板：给出对应场景提示，保证老议题也能获得合理引导
  elevator: {
    label: "加装电梯",
    focus: "高层与低层的利益平衡；费用分摊与采光噪音补偿",
    stakeholders: ["高层住户", "低层住户", "业主委员会", "物业"],
    rules: ["先谈补偿，再谈施工", "把费用与影响写成可交换条件"],
    icebreaker: "有的小区由高层承担大部分费用，并给低层一次性补偿或免缴物业费。",
    caseQuery: "加装电梯 低层补偿 费用分摊 案例",
  },
  parking: {
    label: "停车位",
    focus: "固定归属还是流动轮换；老住户与新车主谁优先",
    stakeholders: ["老住户", "新车主", "无车业主", "物业"],
    rules: ["先定公平原则，再抠分配细节"],
    icebreaker: "有的小区“老住户优先抽签 + 新车主错峰”，或实行单双号限停。",
    caseQuery: "车位 划分 错峰 单双号 案例",
  },
  pet: {
    label: "宠物管理",
    focus: "安全与自由的边界；养宠与不养宠住户如何共处",
    stakeholders: ["养宠家庭", "不养宠住户", "物业"],
    rules: ["先明确安全底线，再谈弹性"],
    icebreaker: "有的小区设“安静时段 + 指定遛狗区”，首违提醒、再犯公示。",
    caseQuery: "养宠 规约 遛狗区 案例",
  },
  noise: {
    label: "噪音管控",
    focus: "休息权与生活自由；装修、活动与宠物噪音如何约束",
    stakeholders: ["受噪音影响住户", "装修住户", "物业"],
    rules: ["先定安静时段，再定例外情形"],
    icebreaker: "有的小区约定装修限定时段，并设“提前打招呼”的邻里沟通机制。",
    caseQuery: "噪音 装修 安静时段 案例",
  },
  public_space: {
    label: "公共空间",
    focus: "公共空间优先满足谁、如何分时使用",
    stakeholders: ["活动团体", "安静需求住户", "物业"],
    rules: ["先定分时规则，再定申请流程"],
    icebreaker: "有的小区对广场舞、儿童活动实行分时段与音量约定。",
    caseQuery: "公共空间 分时使用 案例",
  },
  property_fee: {
    label: "物业费",
    focus: "服务标准与费用是否匹配；欠费与服务质量如何互相约束",
    stakeholders: ["业主", "物业", "业主委员会"],
    rules: ["先明确服务清单，再谈费用"],
    icebreaker: "有的小区把物业费与公开的服务清单、考核结果挂钩。",
    caseQuery: "物业费 服务标准 公示 案例",
  },
};

export function scenarioGuide(template: string | null | undefined): ScenarioGuide {
  return SCENARIO_GUIDES[template ?? ""] ?? GENERIC;
}
