/**
 * 第七十六阶段：演示案例沙盘（翠芳小区 · 演示）。
 * 不新增表：静态种子数据在本文件，角色体验的交互事件只写入 audit_logs（action 前缀 demo_sandbox_），
 * 真实社区接口与 room_messages 不接收任何演示数据。
 */

export const DEMO_COMMUNITY_ID = "demo:cuifang";
export const DEMO_COMMUNITY_NAME = "翠芳小区（演示）";
export const DEMO_ACTION_EVENT = "demo_sandbox_event";
export const DEMO_ACTION_RESET = "demo_sandbox_reset";
export const DEMO_TARGET_TYPE = "demo_cuifang";

export type DemoRoleId = "resident" | "tenant" | "property" | "director" | "visitor";

export interface DemoRole {
  id: DemoRoleId;
  label: string;
  actor_name: string;
  identity: string;
  can_do: string[];
}

export const DEMO_ROLES: DemoRole[] = [
  { id: "resident", label: "居民", actor_name: "张大爷", identity: "3号楼业主 · 家属同住", can_do: ["发消息", "@小议", "看议题群", "提交建议"] },
  { id: "tenant", label: "租户", actor_name: "租户小刘", identity: "5号楼租户", can_do: ["发消息", "@小议", "看议题群", "提交建议"] },
  { id: "property", label: "物业", actor_name: "物业王师傅", identity: "物业服务中心", can_do: ["发消息", "@小议", "回复维修", "看履约台账"] },
  { id: "director", label: "主任", actor_name: "王主任", identity: "居委会主任 · 主持人", can_do: ["审批加入", "催办", "动作卡", "BYOK 配置演示"] },
  { id: "visitor", label: "访客", actor_name: "访客", identity: "只读体验 · 可提问", can_do: ["看公开演示", "@小议提问"] },
];

export interface DemoMember {
  id: string;
  name: string;
  identity: string;
  role: "主持人" | "物业" | "业主" | "租户" | "家属";
  building: string;
  tag: string;
}

export const DEMO_MEMBERS: DemoMember[] = [
  { id: "m1", name: "张大爷", identity: "3号楼1单元101", role: "业主", building: "3号楼", tag: "低层业主 · 退休" },
  { id: "m2", name: "李阿姨", identity: "3号楼2单元502", role: "业主", building: "3号楼", tag: "高层业主 · 楼长" },
  { id: "m3", name: "小陈", identity: "5号楼1单元602", role: "业主", building: "5号楼", tag: "年轻业主 · 上班族" },
  { id: "m4", name: "王主任", identity: "居委会", role: "主持人", building: "居委会", tag: "主持人 · 主任台" },
  { id: "m5", name: "物业王师傅", identity: "物业服务中心", role: "物业", building: "物业", tag: "维修主管" },
  { id: "m6", name: "租户小刘", identity: "5号楼2单元201", role: "租户", building: "5号楼", tag: "租户代表" },
  { id: "m7", name: "赵师傅", identity: "3号楼1单元301", role: "业主", building: "3号楼", tag: "中层业主" },
  { id: "m8", name: "周奶奶", identity: "3号楼2单元601", role: "家属", building: "3号楼", tag: "独居长者家属" },
  { id: "m9", name: "孙姐", identity: "2号楼1单元402", role: "业主", building: "2号楼", tag: "养宠居民" },
  { id: "m10", name: "老吴", identity: "1号楼2单元202", role: "业主", building: "1号楼", tag: "热心邻居" },
  { id: "m11", name: "陈律师", identity: "4号楼1单元301", role: "业主", building: "4号楼", tag: "法律志愿顾问" },
  { id: "m12", name: "何姐", identity: "5号楼1单元401", role: "家属", building: "5号楼", tag: "外墙渗水住户" },
  { id: "m13", name: "小周", identity: "1号楼1单元503", role: "租户", building: "1号楼", tag: "租户 · 车位使用人" },
  { id: "m14", name: "值班员小许", identity: "居委会值班室", role: "主持人", building: "居委会", tag: "今日值班" },
];

export type DemoStage = "FRAMING" | "POSITIONING" | "HYBRIDIZING" | "CONSOLIDATING" | "CLOSED" | "EMERGENCY";

export const DEMO_STAGE_LABEL: Record<DemoStage, string> = {
  FRAMING: "议题塑形",
  POSITIONING: "立场表达",
  HYBRIDIZING: "方案杂交",
  CONSOLIDATING: "共识固化",
  CLOSED: "已结案",
  EMERGENCY: "紧急直通车",
};

export interface DemoPost {
  id: string;
  kind: "公告" | "邻里互助" | "金点子" | "内容安全提醒" | "审批提醒" | "议题发起";
  author: string;
  author_role: string;
  body: string;
  at: string;
  tag: "演示";
}

export const DEMO_BIG_GROUP_POSTS: DemoPost[] = [
  { id: "p1", kind: "公告", author: "王主任", author_role: "主持人", body: "【演示公告】本周六上午 9:00 在翠芳小区中心广场开展消防演练，请大家留意楼道疏散通道，不要堆放杂物。", at: "12-19 08:30", tag: "演示" },
  { id: "p2", kind: "邻里互助", author: "老吴", author_role: "业主", body: "谁家有闲置的折叠梯？3号楼楼道灯罩松了，我想借来处理一下，用完就还。", at: "12-19 09:05", tag: "演示" },
  { id: "p3", kind: "金点子", author: "小陈", author_role: "业主", body: "建议在每栋楼入口放一个共享雨伞架，物业统一编号，居民扫码登记借用。", at: "12-19 09:40", tag: "演示" },
  { id: "p4", kind: "审批提醒", author: "小议", author_role: "系统主持", body: "有 2 位邻居提交了加入申请，等待王主任在主任台审批；申请人在候客厅可以查看进度。", at: "12-19 10:00", tag: "演示" },
  { id: "p5", kind: "内容安全提醒", author: "小议", author_role: "系统主持", body: "最近出现“加微信领优惠券”的广告引流，已进入待审队列。请勿在群里发手机号、身份证号或转账。", at: "12-19 10:15", tag: "演示" },
  { id: "p6", kind: "议题发起", author: "李阿姨", author_role: "业主", body: "@小议 帮我把“3号楼加装电梯费用怎么分摊”发成议题。", at: "12-19 10:30", tag: "演示" },
  { id: "p7", kind: "公告", author: "物业王师傅", author_role: "物业", body: "【维修提醒】5号楼外墙排查发现两处空鼓，抢修围挡设在单元门西侧，请绕行。", at: "12-19 11:10", tag: "演示" },
  { id: "p8", kind: "邻里互助", author: "周奶奶", author_role: "家属", body: "谢谢小陈帮我把米面搬上楼，远亲不如近邻。", at: "12-19 11:35", tag: "演示" },
  { id: "p9", kind: "金点子", author: "孙姐", author_role: "业主", body: "遛狗区可以加两个宠物便袋箱，志愿者轮值补充，比单靠劝导管用。", at: "12-19 12:02", tag: "演示" },
];

export interface DemoMessage {
  id: string;
  author: string;
  author_role: string;
  kind: "text" | "card" | "pause" | "proposal" | "system" | "xiaoyi";
  body: string;
  at: string;
  tag: "演示";
}

export interface DemoPositionCard {
  author: string;
  identity: string;
  position: string;
  reasons: string;
  boundary: string;
}

export interface DemoIssue {
  id: string;
  title: string;
  stage: DemoStage;
  stage_note: string;
  summary: string;
  tags: string[];
  indicators: Array<{ label: string; value: string }>;
  cross_note?: string;
  messages: DemoMessage[];
  position_cards?: DemoPositionCard[];
  pause_report?: { trigger: string; reached: string[]; unresolved: string[]; missing: string };
  proposals?: Array<{ id: string; label: string; satisfies: string[]; unmet: string[] }>;
  blind_review?: Array<{ author: string; bundle: string; rating: "可接受" | "可讨论" | "不可接受"; reason: string }>;
  minority_opinions?: Array<{ party: string; opinion: string; reason: string }>;
  citations?: Array<{ layer: "规范" | "案例" | "程序"; title: string; source_ref: string; verified: boolean }>;
  compliance?: { redline: string; risk: string; pending_precedent?: string };
  emergency?: { lane: string; filing: string; steps: string[] };
  consensus_card?: {
    confirmed_at: string;
    items: string[];
    minority: Array<{ party: string; opinion: string; reason: string }>;
    tasks: Array<{ desc: string; assignee: string; due: string; status: "已完成" | "进行中" | "逾期" }>;
    fulfillment_proof: string;
  };
}

export const DEMO_ISSUES: DemoIssue[] = [
  {
    id: "demo-issue-elevator",
    title: "3号楼加装电梯费用分摊",
    stage: "HYBRIDIZING",
    stage_note: "方案盲评中 · 方案 A/B 已生成 · 已收录少数意见",
    summary: "3号楼共 6 层 12 户，高层住户希望尽快加装，低层住户担心采光、噪音与分摊不公。",
    tags: ["费用分摊", "利益分配", "少数意见已记录"],
    indicators: [
      { label: "低层补偿期望", value: "1楼：2 万元/户起" },
      { label: "建设费分摊", value: "3楼 0.8 / 4楼 1.0 / 5楼 1.2" },
      { label: "维修基金缺口", value: "约 6 万元" },
      { label: "可交换条件", value: "施工时段 + 维保责任" },
    ],
    messages: [
      { id: "e1", author: "李阿姨", author_role: "业主", kind: "text", body: "楼里 60 岁以上老人占一半，3 楼以上有两位老人半年没下过楼，电梯不能再拖了。", at: "12-18 09:10", tag: "演示" },
      { id: "e2", author: "张大爷", author_role: "业主", kind: "text", body: "电梯井贴着我们 101 北窗，采光、噪音都是实打实的。不是反对，是要先把影响说清楚。", at: "12-18 09:22", tag: "演示" },
      { id: "e3", author: "张大爷", author_role: "业主", kind: "card", body: "立场卡已发布：低层住户应先获得采光与噪音补偿，再谈施工。条件边界：一次性补偿不低于每户 2 万元（可分两期）；施工期 12:00-14:00 停止高噪音作业。", at: "12-18 09:35", tag: "演示" },
      { id: "e4", author: "物业王师傅", author_role: "物业", kind: "card", body: "立场卡已发布：物业负责施工组织与安全，但需先公示维修基金缺口。条件边界：先公示余额与缺口；施工方购买第三者责任险。", at: "12-18 09:48", tag: "演示" },
      { id: "e5", author: "小议", author_role: "系统主持", kind: "pause", body: "休会报告：双方在“是否加装”上已无原则分歧，卡点集中在低层补偿金额与施工噪音。已达成：先公示维修基金、施工买保险。缺失：电梯井道采光影响测算。", at: "12-18 10:15", tag: "演示" },
      { id: "e6", author: "小议", author_role: "系统主持", kind: "proposal", body: "方案 A：建设费 3-6 楼按系数分摊，低层每户一次性补偿 1.5 万元 + 施工期降噪承诺。方案 B：低层不出建设费，由高层按系数共同承担，补偿降至 1 万元，低层同意电梯日常维保签字。", at: "12-18 14:20", tag: "演示" },
      { id: "e7", author: "小议", author_role: "系统主持", kind: "xiaoyi", body: "盲评进行中：请大家只评价方案，不评价邻居。当前方案 A 可接受 5 票、可讨论 2 票；方案 B 可接受 4 票、可讨论 3 票。尚未达到 70% 阈值。", at: "12-18 15:05", tag: "演示" },
    ],
    position_cards: [
      { author: "张大爷", identity: "1楼业主", position: "先补偿再施工", reasons: "电梯井紧贴北窗，施工至少三个月，低层不使用却承担采光噪音影响。", boundary: "补偿不低于 2 万元/户（可分两期）；午间停止高噪音作业。" },
      { author: "李阿姨", identity: "5楼业主", position: "尽快启动，按楼层系数分摊", reasons: "高层老人出行困难，再拖成本更高。", boundary: "一楼不出建设费；3-6 楼按 0.8/1.0/1.2/1.3 分摊。" },
      { author: "物业王师傅", identity: "物业", position: "物业负责施工组织，先补公示缺口", reasons: "维修基金余额约 18 万，缺口约 6 万，不公示容易产生新不信任。", boundary: "先公示余额与缺口；施工方购买第三者责任险。" },
      { author: "赵师傅", identity: "3楼业主", position: "可以加装，但费用方案要看明细", reasons: "中层使用频率一般，担心后期维保分摊不清。", boundary: "建设费与维保费分开列账；每年公示一次维保支出。" },
    ],
    pause_report: {
      trigger: "同一补偿金额分歧连续 3 轮无新增有效信息",
      reached: ["都认可加装有必要", "维修基金先公示再施工", "施工方购买第三者责任险"],
      unresolved: ["低层补偿是一次性 1.5 万还是 2 万", "电梯后期维保由谁签认"],
      missing: "电梯井道采光影响测算（需第三方下午实测）",
    },
    proposals: [
      { id: "A", label: "方案 A · 补偿优先", satisfies: ["低层噪音时段", "高层尽快开工", "公示维修基金"], unmet: ["低层补偿未到 2 万期望", "维保签认人未写死"] },
      { id: "B", label: "方案 B · 低层不出建设费", satisfies: ["一楼零建设费", "高层分摊系数", "施工保险"], unmet: ["低层现金补偿较低", "有住户担心开了先例"] },
    ],
    blind_review: [
      { author: "张大爷", bundle: "A", rating: "可讨论", reason: "补偿差 5000，但午间停工写进了方案。" },
      { author: "李阿姨", bundle: "A", rating: "可接受", reason: "金额接近，能尽快开工。" },
      { author: "赵师傅", bundle: "B", rating: "可讨论", reason: "分摊透明，但维保签字责任还要补。" },
      { author: "物业王师傅", bundle: "B", rating: "可接受", reason: "维修基金流程完整。" },
    ],
    minority_opinions: [
      { party: "张大爷（1楼）", opinion: "坚持低层每户 2 万元一次性补偿，不接受 1.5 万。", reason: "采光与噪音影响长期存在，且施工期家里有老人休养。" },
      { party: "周奶奶家属", opinion: "担心施工期噪音影响老人休息，希望施工期缩短到 2 个月。", reason: "老人有午休和心脏不适情况，已提供家属说明。" },
    ],
    citations: [
      { layer: "规范", title: "既有住宅加装电梯表决与公示要求（摘要）", source_ref: "demo://normative/elevator-vote", verified: true },
      { layer: "案例", title: "同街道 2 号楼加装电梯分摊案例（脱敏）", source_ref: "demo://case/elevator-2", verified: true },
    ],
  },
  {
    id: "demo-issue-parking",
    title: "地面车位怎么分",
    stage: "POSITIONING",
    stage_note: "资源分配 · 立场卡收集中 · 跨议题统筹提示",
    summary: "地面车位 86 个、登记车辆 127 辆。先到先得还是固定车位、租户是否同权，分歧进入立场表达阶段。",
    tags: ["资源分配", "租户同权", "跨议题统筹"],
    indicators: [
      { label: "车位/车辆", value: "86 / 127" },
      { label: "租户车辆", value: "约 31 辆" },
      { label: "业主诉求", value: "优先保障本楼住户" },
      { label: "可交换条件", value: "错峰共享 + 访客限时" },
    ],
    cross_note: "跨议题统筹提示：5号楼外墙维修期间西侧 12 个车位需临时围挡，车位分配方案应预留施工期临停与补偿安排，可与“5号楼外墙维修”同步评估。",
    messages: [
      { id: "pk1", author: "老吴", author_role: "业主", kind: "text", body: "每天下班回来绕三圈找不到车位，先到先得只会让早退的人占便宜。", at: "12-18 16:00", tag: "演示" },
      { id: "pk2", author: "小周", author_role: "租户", kind: "text", body: "租户也按月交物业费，不能一句“不是业主”就把我们排在最后。", at: "12-18 16:12", tag: "演示" },
      { id: "pk3", author: "小议", author_role: "系统主持", kind: "xiaoyi", body: "分歧地图（草案）：要不要收费 / 固定还是先到先得 / 租户与业主的优先级 / 访客与临停怎么管。资源分配类，需要把“谁承担、谁受益”写清。", at: "12-18 16:25", tag: "演示" },
      { id: "pk4", author: "王主任", author_role: "主持人", kind: "system", body: "已进入立场表达阶段。请提交完整立场卡（主张 + 理由 + 可接受边界），小议只做整理，不替任何一方表态。", at: "12-18 16:40", tag: "演示" },
    ],
    position_cards: [
      { author: "老吴", identity: "业主", position: "本楼业主优先，固定车位抽签", reasons: "地面车位占用公共空间，业主共有部分收益应优先本楼。", boundary: "每户最多登记 1 辆；租户可申请抽签剩余车位。" },
    ],
    citations: [
      { layer: "规范", title: "物业管理区域内车位使用与共有部分收益（摘要）", source_ref: "demo://normative/parking-shared", verified: true },
    ],
  },
  {
    id: "demo-issue-pets",
    title: "文明养宠公约",
    stage: "HYBRIDIZING",
    stage_note: "中立总结 · 方案盲评 · 判例引用",
    summary: "围绕遛狗牵绳、粪便清理、电梯避让与夜间吠叫，形成可执行的社区养宠公约。",
    tags: ["行为公约", "方案盲评", "判例引用"],
    indicators: [
      { label: "登记宠物", value: "23 只犬 / 6 只猫" },
      { label: "投诉热点", value: "粪便未清理 41%" },
      { label: "已有共识", value: "公共区域牵绳" },
      { label: "争点", value: "电梯是否必须错峰" },
    ],
    messages: [
      { id: "pt1", author: "孙姐", author_role: "业主", kind: "text", body: "大多数养宠人都会清理，但不能因为个别情况就在群里点名指责。", at: "12-18 19:00", tag: "演示" },
      { id: "pt2", author: "周奶奶", author_role: "家属", kind: "text", body: "老人小孩坐电梯看到不牵绳的大狗会害怕，希望电梯里能有个明确规则。", at: "12-18 19:12", tag: "演示" },
      { id: "pt3", author: "小议", author_role: "系统主持", kind: "xiaoyi", body: "中立总结：①牵绳和清便是共同底线，没有分歧；②分歧在电梯错峰是否强制、由谁提醒；③大家都不希望公开点名羞辱邻居。已生成两个公约方案供盲评。", at: "12-18 19:30", tag: "演示" },
      { id: "pt4", author: "小议", author_role: "系统主持", kind: "proposal", body: "方案甲：电梯“宠物错峰”自愿倡议 + 便袋箱两处；方案乙：电梯 7:30-9:00 必须怀抱或避让 + 志愿者劝导 + 年度文明养宠户公示。", at: "12-18 20:00", tag: "演示" },
    ],
    proposals: [
      { id: "甲", label: "方案甲 · 倡议 + 设施", satisfies: ["牵绳清便", "不公开点名", "便袋箱"], unmet: ["电梯高峰约束较弱"] },
      { id: "乙", label: "方案乙 · 高峰避让 + 劝导", satisfies: ["电梯高峰明确规则", "志愿劝导"], unmet: ["公示可能让养宠户觉得被针对"] },
    ],
    blind_review: [
      { author: "孙姐", bundle: "甲", rating: "可接受", reason: "先补设施比先罚人有效。" },
      { author: "周奶奶", bundle: "乙", rating: "可讨论", reason: "高峰规则好，但公示名单要谨慎。" },
    ],
    citations: [
      { layer: "规范", title: "养犬管理条例文明遛犬义务（摘要）", source_ref: "demo://normative/dog-leash", verified: true },
      { layer: "案例", title: "邻街道“宠物便袋箱 + 志愿轮值”案例（脱敏）", source_ref: "demo://case/pet-bag", verified: true },
      { layer: "程序", title: "公共行为公约表决与记录规则", source_ref: "demo://procedural/convention", verified: true },
    ],
  },
  {
    id: "demo-issue-wall",
    title: "5号楼外墙维修",
    stage: "CONSOLIDATING",
    stage_note: "合规红线拦截 · 双过半风险 · 待核实判例",
    summary: "5号楼外墙空鼓渗水，物业提出应急维修与维修基金使用方案，进入共识固化前被合规红线拦截。",
    tags: ["维修基金", "合规红线", "双过半风险"],
    indicators: [
      { label: "预算", value: "38 万元（含脚手架）" },
      { label: "已签字", value: "42 / 72 户" },
      { label: "双过半线", value: "户数≥36 且面积≥2/3" },
      { label: "风险", value: "面积占比尚未核验" },
    ],
    messages: [
      { id: "w1", author: "何姐", author_role: "家属", kind: "text", body: "我家北墙已经渗水起皮，下雨天要摆三个盆，真的等不起了。", at: "12-18 13:00", tag: "演示" },
      { id: "w2", author: "物业王师傅", author_role: "物业", kind: "text", body: "施工队报价 38 万，先拆保温层再补防水，工期 45 天。", at: "12-18 13:20", tag: "演示" },
      { id: "w3", author: "小议", author_role: "系统主持", kind: "system", body: "合规校验已拦截：①维修基金使用未完成“双过半”面积核验；②拟引用的外地判例来源待核实，暂不能作为表决依据。请补充后进入谈拢卡确认。", at: "12-18 14:05", tag: "演示" },
      { id: "w4", author: "陈律师", author_role: "业主", kind: "text", body: "先让物业出面积清册，再由居委会核验签字，两份表都公示 7 天。", at: "12-18 14:30", tag: "演示" },
    ],
    compliance: {
      redline: "维修基金使用必须完成户数与面积“双过半”核验，不能只按签字户数推进。",
      risk: "当前 42/72 户签字，但面积占比尚未核验，存在双过半风险。",
      pending_precedent: "一份网传“外地外墙维修全体同意”判例未找到可溯源原文，标记待核实，不作为依据。",
    },
    citations: [
      { layer: "规范", title: "住宅专项维修资金使用表决规则（摘要）", source_ref: "demo://normative/repair-fund", verified: true },
      { layer: "案例", title: "待核实：网传外地外墙维修判例", source_ref: "demo://pending/wall-precedent", verified: false },
    ],
    consensus_card: {
      confirmed_at: "尚未确认 · 待补面积核验",
      items: ["采用应急排查 + 分期维修，先处理渗水最重的北立面", "维修基金使用前公示 7 天并完成双过半核验"],
      minority: [{ party: "租户小刘", opinion: "租户不应承担外墙维修分摊，但应参与施工时段意见。", reason: "租户非产权人，费用应由产权人承担。" }],
      tasks: [{ desc: "出具 5号楼面积清册并公示", assignee: "物业王师傅", due: "12-21", status: "进行中" }],
      fulfillment_proof: "2026-12-19 已上传面积清册初稿（演示凭证）。",
    },
  },
  {
    id: "demo-issue-pipe",
    title: "紧急热水管道喷裂",
    stage: "EMERGENCY",
    stage_note: "紧急直通车 · 先处置后补流程 · 街道备案",
    summary: "2号楼地下热水主管喷裂，涉及 36 户停水与电梯井进水风险，启用紧急直通车，先处置再补议事流程。",
    tags: ["紧急直通车", "先处置后补流程", "街道备案"],
    indicators: [
      { label: "影响", value: "2号楼 36 户停热水" },
      { label: "风险点", value: "电梯井进水" },
      { label: "处置时限", value: "2 小时内关阀抢修" },
      { label: "备案", value: "已同步街道值班室" },
    ],
    messages: [
      { id: "ep1", author: "物业王师傅", author_role: "物业", kind: "text", body: "2号楼地下热水主管喷裂，已经关总阀，正在联系抢修队。", at: "12-19 06:40", tag: "演示" },
      { id: "ep2", author: "小议", author_role: "系统主持", kind: "system", body: "已触发紧急直通车：优先止损（关阀、围挡、防电梯井进水），合规智能体同步核对应急维修边界；主任行动卡已生成，街道备案同步发起。", at: "12-19 06:42", tag: "演示" },
      { id: "ep3", author: "王主任", author_role: "主持人", kind: "card", body: "主任行动卡：①物业 30 分钟内设围挡并停用受影响电梯；②抢修费用先走应急维修，48 小时内补公示；③受影响住户临时取水点设在 2 号楼门厅；④向街道值班室备案。", at: "12-19 06:50", tag: "演示" },
      { id: "ep4", author: "物业王师傅", author_role: "物业", kind: "text", body: "抢修队 7:10 到场，9:05 更换弯头并试压，10:00 恢复供水，已向街道补报处置记录。", at: "12-19 10:05", tag: "演示" },
    ],
    emergency: {
      lane: "紧急直通车（先处置后补流程）",
      filing: "已向街道备案（街道值班室回执 · 演示编号 CF-20261219-01）",
      steps: ["06:40 发现喷裂并关总阀", "06:42 触发紧急直通车 + 合规校验", "06:50 主任行动卡派发", "07:10 抢修到场", "09:05 试压恢复", "10:05 街道补报备案"],
    },
    citations: [
      { layer: "程序", title: "紧急维修直通车与事后追认规则", source_ref: "demo://procedural/emergency", verified: true },
    ],
  },
  {
    id: "demo-issue-access",
    title: "单元门禁改造费用分摊（已结案）",
    stage: "CLOSED",
    stage_note: "谈拢卡已确认 · 少数意见保留 · 履约凭证已上传",
    summary: "1号楼门禁改造总费用 4.8 万元，按户均摊，1 户逾期，已生成催办任务与履约凭证。",
    tags: ["已结案", "谈拢卡", "履约凭证", "逾期催办"],
    indicators: [
      { label: "总费用", value: "4.8 万元" },
      { label: "分摊", value: "60 户 × 800 元" },
      { label: "缴纳进度", value: "57 户已缴，2 户缓缴，1 户逾期" },
      { label: "履约凭证", value: "发票 + 门禁验收单" },
    ],
    messages: [
      { id: "ac1", author: "老吴", author_role: "业主", kind: "text", body: "1号楼门禁坏了半年，外卖和推销随便进，希望能换成人脸识别门禁。", at: "12-10 09:00", tag: "演示" },
      { id: "ac2", author: "小周", author_role: "租户", kind: "text", body: "租户也每天进出，费用如果按户平摊，房东可能不愿出。", at: "12-10 09:20", tag: "演示" },
      { id: "ac3", author: "小议", author_role: "系统主持", kind: "card", body: "谈拢卡已确认：1号楼 60 户每户 800 元，分两期缴纳；房东与租户自行协商，物业不代扣。任务：收费公示、门禁验收、逾期催办。", at: "12-12 15:00", tag: "演示" },
    ],
    minority_opinions: [
      { party: "小周（租户）", opinion: "租户应只承担门禁卡工本费，不承担设备改造费。", reason: "租户不拥有产权，且租期不确定；经协商由房东承担改造费、租户承担工本费。" },
    ],
    consensus_card: {
      confirmed_at: "2026-12-12 15:00（演示）",
      items: ["门禁改造总费用 4.8 万元，60 户每户 800 元，分两期缴纳", "改造范围：单元门、门禁主机、每户 2 张门禁卡", "缴费与验收结果在楼群和公告栏同步公示"],
      minority: [{ party: "小周（租户）", opinion: "租户只承担门禁卡工本费，不承担设备改造费。", reason: "租户非产权人且租期不确定；最终由房东承担改造费，租户承担 20 元工本费。" }],
      tasks: [
        { desc: "发布收费公示与缴费方式", assignee: "物业王师傅", due: "12-13", status: "已完成" },
        { desc: "收取 1号楼 60 户分摊费用", assignee: "楼长老吴", due: "12-17", status: "逾期" },
        { desc: "门禁安装与验收", assignee: "物业王师傅", due: "12-20", status: "进行中" },
        { desc: "上传发票与验收单履约凭证", assignee: "物业王师傅", due: "12-21", status: "进行中" },
      ],
      fulfillment_proof: "已上传：改造合同扫描件、发票（演示）、门禁验收单（演示）；逾期 1 户已进入履约催办。",
    },
  },
];

export interface DemoTraceStep {
  id: string;
  chain: string;
  order: number;
  title: string;
  agent: "小议" | "议小伴" | "主任" | "知识判例" | "合规" | "履约" | "内容安全";
  input: string;
  output: string;
  needs_confirm: boolean;
  executed: boolean;
  source: "演示记录" | "实时交互 · 沙箱";
}

export const DEMO_TRACE_CHAINS: Array<{ id: string; title: string; steps: DemoTraceStep[] }> = [
  {
    id: "chain-issue",
    title: "链路 1 · 大群 @小议发起议题 → 确认卡 → 创建议题群 → 知识判例引用",
    steps: [
      { id: "t1-1", chain: "chain-issue", order: 1, title: "识别发起意图", agent: "小议", input: "李阿姨：@小议 帮我把“3号楼加装电梯费用怎么分摊”发成议题", output: "整理议题标题、模板与利益相关方，生成确认卡", needs_confirm: true, executed: false, source: "演示记录" },
      { id: "t1-2", chain: "chain-issue", order: 2, title: "用户确认并创建议题群", agent: "小议", input: "确认卡：李阿姨点击确认", output: "创建“3号楼加装电梯费用分摊”议题群，写入议题塑形记录", needs_confirm: false, executed: true, source: "演示记录" },
      { id: "t1-3", chain: "chain-issue", order: 3, title: "知识判例检索与引用", agent: "知识判例", input: "议题标题 + 关键词：加装电梯 / 费用分摊", output: "引用规范摘要 1 条、同街道脱敏案例 1 条，均带来源锚点", needs_confirm: false, executed: true, source: "演示记录" },
    ],
  },
  {
    id: "chain-position",
    title: "链路 2 · 居民发立场卡 → 合规校验 → 方案盲评 → 履约任务 → 逾期催办",
    steps: [
      { id: "t2-1", chain: "chain-position", order: 1, title: "居民确认立场卡", agent: "议小伴", input: "张大爷口语表达：采光噪音不能白受影响", output: "草稿立场卡（主张 + 理由 + 条件边界），标记待用户确认", needs_confirm: true, executed: false, source: "演示记录" },
      { id: "t2-2", chain: "chain-position", order: 2, title: "合规校验", agent: "合规", input: "立场卡条件：补偿不低于 2 万元/户", output: "校验通过；提示需与维修基金公示、施工保险一并写入方案", needs_confirm: false, executed: true, source: "演示记录" },
      { id: "t2-3", chain: "chain-position", order: 3, title: "生成方案包并盲评", agent: "小议", input: "4 张已发布立场卡的可接受边界", output: "方案 A / B；居民盲评结果写入，未达 70% 阈值不宣布谈拢", needs_confirm: false, executed: true, source: "演示记录" },
      { id: "t2-4", chain: "chain-position", order: 4, title: "生成履约任务", agent: "履约", input: "已确认的谈拢卡任务清单", output: "3 项任务派发到人，含截止日与凭证要求", needs_confirm: true, executed: true, source: "演示记录" },
      { id: "t2-5", chain: "chain-position", order: 5, title: "逾期催办", agent: "履约", input: "楼长老吴任务：12-17 截止未完成", output: "生成催办提醒并记录履约台账；不公开点名羞辱", needs_confirm: false, executed: true, source: "演示记录" },
    ],
  },
  {
    id: "chain-emergency",
    title: "链路 3 · 紧急直通车 → 合规 → 主任行动卡 → 街道备案",
    steps: [
      { id: "t3-1", chain: "chain-emergency", order: 1, title: "触发紧急直通车", agent: "小议", input: "物业王师傅：热水主管喷裂，36 户停水", output: "标记紧急，跳过常规排队，先止损后补流程", needs_confirm: false, executed: true, source: "演示记录" },
      { id: "t3-2", chain: "chain-emergency", order: 2, title: "应急合规校验", agent: "合规", input: "抢修范围 + 应急维修费用边界", output: "允许先处置；要求 48 小时内补公示、留存抢修凭证", needs_confirm: false, executed: true, source: "演示记录" },
      { id: "t3-3", chain: "chain-emergency", order: 3, title: "主任行动卡", agent: "主任", input: "紧急事件与合规边界", output: "派发 4 项行动：围挡停梯、应急抢修、临时取水点、街道备案", needs_confirm: true, executed: true, source: "演示记录" },
      { id: "t3-4", chain: "chain-emergency", order: 4, title: "街道备案", agent: "主任", input: "处置记录与时间线", output: "向街道值班室备案（演示编号 CF-20261219-01）", needs_confirm: false, executed: true, source: "演示记录" },
    ],
  },
];

export interface DemoChecklistItem {
  id: string;
  label: string;
  hint: string;
  target?: string;
}

export const DEMO_CHECKLIST: DemoChecklistItem[] = [
  { id: "big-group-clean", label: "大群只应有日常 + 公告 / 互助 / 金点子 + 发起议题", hint: "底部只保留“发起议题 / 问小议 / 发送”，不出现抽分歧 / 拉立场 / 推共识。", target: "big-group" },
  { id: "issue-stage", label: "议题群才有阶段 / 立场卡 / 方案 / 谈拢卡", hint: "切入任意议题群查看阶段条与阶段产出。", target: "issue-demo-issue-elevator" },
  { id: "director-one-card", label: "主任台首屏只突出 1 张行动卡，其余折叠", hint: "其余待办与工具层默认收起。", target: "console" },
  { id: "xiaoyi-same-face", label: "小议全站同一形象不空白", hint: "大群、议题群、候客厅、主任台使用同一 XiaoyiFace。", target: "big-group" },
  { id: "duty-vs-report", label: "值班 / 汇报板块区别明显", hint: "值班是当下动作，汇报是周期复盘与数据。", target: "console" },
  { id: "byok-failure", label: "BYOK 失败提示区分本社区 / 平台默认", hint: "本社区测试失败时明确提示回退平台默认，不混为一句报错。", target: "console" },
  { id: "invite-not-covering", label: "邀请面板不遮挡聊天流", hint: "邀请邻居用居中模态（移动端全屏），不挡顶部阶段栏。", target: "issue-demo-issue-elevator" },
  { id: "trace-marked-demo", label: "协同轨迹可见且标明演示", hint: "每条步骤带来源标记，预置链路标注“演示记录”。", target: "trace" },
];

export interface DemoByokState {
  configured: boolean;
  provider: string;
  masked: string;
  status: "未配置" | "已配置 · 待测试" | "已配置 · 连接正常" | "本社区配置测试失败";
  last_test_message: string;
}

export const DEMO_DIRECTOR = {
  community: {
    name: DEMO_COMMUNITY_NAME,
    address: "翠芳路 18 号（演示地址）",
    buildings: "6 栋 · 72 户 · 14 位演示成员",
    whitelist: "已导入 12 条预登记（演示）",
    pending_approvals: 2,
    overdue_tasks: 3,
    silent_groups: 2,
    compliance_redlines: 1,
    kb_pending: 1,
    points_pending: 1,
    silent_representatives: 3,
    precedents_pending: 1,
  },
  priority_action: {
    title: "先处理 5号楼外墙维修双过半风险",
    reason: "签字 42/72 户，面积占比未核验；未补清册前不能进入维修基金表决。",
    owner: "物业王师傅 · 12-21 前",
    actions: ["生成面积清册任务", "派发催办", "暂缓公示表决"],
  },
  pending_approvals: [
    { id: "join-1", name: "刘女士", detail: "5号楼2单元 · 手机尾号 6621（演示）", source: "白名单未命中 · 申请审批" },
    { id: "join-2", name: "赵先生", detail: "2号楼1单元 · 手机尾号 3308（演示）", source: "白名单命中 · 自动通过关闭" },
  ],
  overdue: [
    { id: "ov-1", title: "收取 1号楼 60 户分摊费用", owner: "楼长老吴", due: "12-17", status: "逾期 2 天" },
    { id: "ov-2", title: "上传外墙维修面积清册", owner: "物业王师傅", due: "12-21", status: "临期催办" },
    { id: "ov-3", title: "更新养宠公约便袋箱点位", owner: "孙姐", due: "12-18", status: "逾期 1 天" },
  ],
  silent: [
    { id: "s-1", title: "2号楼门禁意见征集", note: "72 小时无新增有效发言" },
    { id: "s-2", title: "4号楼公共晾晒区", note: "仅 1 人表达，尚未形成分歧地图" },
  ],
  silent_representatives: [
    { name: "周奶奶（家属代）", note: "长者 · 倾向语音/电话，可由家属代读" },
    { name: "租户小刘", note: "租户代表 · 晚 20:00 后方便" },
    { name: "陈律师", note: "专业意见者 · 可协助核对条款" },
  ],
  compliance: [
    { id: "red-1", title: "5号楼外墙维修双过半未核验", level: "红线拦截", detail: "面积占比未核验，表决结果不得生效。" },
  ],
  kb_pending: [{ id: "kb-1", title: "单元门禁改造费用分摊（脱敏案例）", note: "来自已结案议题沉淀，待审核" }],
  precedents_pending: [{ id: "pr-1", title: "网传外地外墙维修“全体同意”判例", note: "未找到可溯源原文，待核实，暂不引用" }],
  points_pending: [{ id: "pt-1", title: "张大爷 · 500 积分兑换折叠梯借用券", note: "待核销 · 演示" }],
  points_mall: ["500 积分 · 折叠梯借用券", "800 积分 · 便袋箱认领证书", "1200 积分 · 社区共享工具借阅"],
  knowledge_review: ["同街道加装电梯分摊案例（已通过）", "单元门禁改造费用分摊（待审核）"],
  precedent_library: ["加装电梯“补偿 + 系数”组合案例", "养宠公约便袋箱案例", "待核实：网传外墙维修判例"],
  fulfillment: [
    { task: "1号楼门禁改造收费", owner: "楼长老吴", status: "逾期", proof: "合同/发票/验收单（演示）" },
    { task: "外墙面积清册", owner: "物业王师傅", status: "进行中", proof: "面积清册初稿（演示）" },
    { task: "热水管抢修备案", owner: "物业王师傅", status: "已完成", proof: "街道备案回执 CF-20261219-01（演示）" },
  ],
  duty: {
    title: "今日值班台",
    subtitle: "当下要处理的事 · 值班员小许 · 演示",
    items: ["2 位加入申请待审批", "1 条内容安全中危待审", "1 件紧急直通车已备案", "30 分钟内响应热线 2 起"],
  },
  report: {
    title: "周度汇报大屏",
    subtitle: "周期数据与复盘 · 演示数据，不写真实社区",
    metrics: [
      { label: "本周议题", value: "6 个（含 1 个已结案）" },
      { label: "达成谈拢卡", value: "1 份" },
      { label: "履约完成率", value: "68%（演示）" },
      { label: "内容安全拦截", value: "高危 2 · 中危 3 · 低价放行 18" },
    ],
  },
  byok_default: { configured: false, provider: "", masked: "", status: "未配置", last_test_message: "当前使用平台默认模型（演示状态）" } as DemoByokState,
};

/** 生成掩码：只保留末尾 4 位，任何情况下不回显完整密钥 */
export function maskByokKey(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  const tail = text.slice(-4);
  const prefix = text.includes("-") ? text.split("-")[0].slice(0, 4) : "key";
  return `${prefix}-****${tail}`;
}

export function validateByokKey(raw: string): { ok: boolean; message: string } {
  const text = raw.trim();
  if (text.length < 8) return { ok: false, message: "密钥太短：至少 8 位。演示沙箱只保存掩码，不保存真实密钥。" };
  if (/[<>"'\s]/.test(text)) return { ok: false, message: "密钥格式不对：不能包含空格或引号。" };
  return { ok: true, message: "格式检查通过，已转成掩码展示。" };
}

export function buildDemoCoreState() {
  return {
    community_id: DEMO_COMMUNITY_ID,
    community_name: DEMO_COMMUNITY_NAME,
    demo: true as const,
    members: DEMO_MEMBERS,
    big_posts: DEMO_BIG_GROUP_POSTS,
    issues: DEMO_ISSUES,
    director: {
      ...DEMO_DIRECTOR,
      byok: DEMO_DIRECTOR.byok_default as DemoByokState,
    },
    traces: DEMO_TRACE_CHAINS,
    checklist: DEMO_CHECKLIST,
  };
}

export interface DemoEvent {
  id: string;
  at: string;
  kind: "message" | "xiaoyi_reply" | "confirm_card" | "issue_created" | "approval" | "remind" | "byok" | "byok_test";
  channel?: string;
  author?: string;
  author_role?: string;
  body?: string;
  issue_id?: string;
  issue_title?: string;
  action?: string;
  data?: Record<string, string | number | boolean>;
}

const KINDS = new Set<DemoEvent["kind"]>([
  "message",
  "xiaoyi_reply",
  "confirm_card",
  "issue_created",
  "approval",
  "remind",
  "byok",
  "byok_test",
]);

function clip(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

/** 服务端清洗事件：限制类型/长度；绝不接收原始密钥字段 */
export function sanitizeDemoEvent(raw: unknown): DemoEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const kind = String(input.kind ?? "") as DemoEvent["kind"];
  if (!KINDS.has(kind)) return null;
  const event: DemoEvent = {
    id: clip(input.id, 64) || `evt-${Date.now()}`,
    at: clip(input.at, 32) || new Date().toISOString(),
    kind,
    channel: clip(input.channel, 64) || undefined,
    author: clip(input.author, 24) || undefined,
    author_role: clip(input.author_role, 24) || undefined,
    body: clip(input.body, 400) || undefined,
    issue_id: clip(input.issue_id, 64) || undefined,
    issue_title: clip(input.issue_title, 60) || undefined,
    action: clip(input.action, 32) || undefined,
  };
  const data = input.data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const safe: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (/key|secret|token|password/i.test(key)) continue;
      if (typeof value === "string") safe[clip(key, 32)] = clip(value, 120);
      else if (typeof value === "number" && Number.isFinite(value)) safe[clip(key, 32)] = value;
      else if (typeof value === "boolean") safe[clip(key, 32)] = value;
    }
    if (Object.keys(safe).length > 0) event.data = safe;
  }
  if (kind === "byok") {
    const masked = clip(event.data?.masked, 40);
    if (!masked || !masked.includes("****")) return null;
    event.data = { masked, provider: clip(event.data?.provider, 24), configured: true };
  }
  if (kind === "message" || kind === "xiaoyi_reply") {
    if (!event.body) return null;
  }
  return event;
}

export interface DemoDerived {
  big_posts: Array<DemoPost & { realtime?: boolean }>;
  issue_messages: Record<string, DemoTraceStep[] | DemoMessage[]>;
  derived: {
    joined_count: number;
    approved_joins: number;
    rejected_joins: number;
    reminders: string[];
    byok: DemoByokState;
    traces: DemoTraceStep[];
    created_issues: Array<{ id: string; title: string; stage: DemoStage; stage_note: string }>;
    pending_messages: Array<{ channel: string; author: string; body: string; at: string }>;
  };
}

/** 把沙箱事件叠加到静态种子上（纯函数，便于测试） */
export function applyDemoEvents(events: DemoEvent[]) {
  const bigPosts: Array<DemoPost & { realtime?: boolean }> = DEMO_BIG_GROUP_POSTS.map((post) => ({ ...post }));
  const issueMessages: Record<string, DemoMessage[]> = {};
  for (const issue of DEMO_ISSUES) issueMessages[issue.id] = issue.messages.map((message) => ({ ...message }));
  const traces: DemoTraceStep[] = [];
  const reminders: string[] = [];
  const createdIssues: Array<{ id: string; title: string; stage: DemoStage; stage_note: string }> = [];
  let approved = 0;
  let rejected = 0;
  let byok: DemoByokState = { ...DEMO_DIRECTOR.byok_default };

  for (const event of events) {
    if (event.kind === "message") {
      const isBig = !event.channel || event.channel === "community";
      if (isBig) {
        bigPosts.push({
          id: event.id,
          kind: "邻里互助",
          author: event.author || "访客",
          author_role: event.author_role || "居民",
          body: `${event.body ?? ""}（沙箱实时）`,
          at: "刚刚",
          tag: "演示",
          realtime: true,
        });
      } else {
        const list = issueMessages[event.channel!] ?? [];
        list.push({
          id: event.id,
          author: event.author || "访客",
          author_role: event.author_role || "居民",
          kind: "text",
          body: `${event.body ?? ""}（沙箱实时）`,
          at: "刚刚",
          tag: "演示",
        });
        issueMessages[event.channel!] = list;
      }
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: `角色发声 · ${event.channel === "community" || !event.channel ? "社区大群" : "议题群"}`,
        agent: "内容安全",
        input: `${event.author || "访客"}：${event.body ?? ""}`.slice(0, 80),
        output: "低危：放行并审计；仅写入演示沙箱，不进真实社区",
        needs_confirm: false,
        executed: true,
        source: "实时交互 · 沙箱",
      });
    } else if (event.kind === "xiaoyi_reply") {
      const channel = event.channel || "community";
      if (channel === "community") {
        bigPosts.push({
          id: event.id,
          kind: event.action === "create_issue" ? "议题发起" : "金点子",
          author: "小议",
          author_role: "系统主持",
          body: event.body ?? "",
          at: "刚刚",
          tag: "演示",
          realtime: true,
        });
      } else {
        const list = issueMessages[channel] ?? [];
        list.push({ id: event.id, author: "小议", author_role: "系统主持", kind: "xiaoyi", body: event.body ?? "", at: "刚刚", tag: "演示" });
        issueMessages[channel] = list;
      }
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: event.action === "create_issue" ? "整理发起议题确认卡" : "回应角色提问",
        agent: "小议",
        input: (event.data?.input as string | undefined) || "角色在沙箱内 @小议",
        output: event.body ?? "已回复",
        needs_confirm: event.action === "create_issue",
        executed: event.action !== "create_issue",
        source: "实时交互 · 沙箱",
      });
    } else if (event.kind === "confirm_card") {
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: "等待用户确认确认卡",
        agent: "小议",
        input: event.body ?? "确认卡",
        output: "未确认前不创建议题、不写任何数据",
        needs_confirm: true,
        executed: false,
        source: "实时交互 · 沙箱",
      });
    } else if (event.kind === "issue_created") {
      const issueId = event.issue_id || `demo-issue-live-${createdIssues.length + 1}`;
      createdIssues.push({
        id: issueId,
        title: event.issue_title || "新议题（演示）",
        stage: "FRAMING",
        stage_note: "由大群确认卡创建 · 知识判例引用已生成",
      });
      issueMessages[issueId] = [
        { id: `${event.id}-m1`, author: "小议", author_role: "系统主持", kind: "system", body: "议题群已创建（演示沙箱）。已匹配规范摘要与脱敏案例，均带来源锚点；接下来进入议题塑形。", at: "刚刚", tag: "演示" },
      ];
      traces.push(
        {
          id: `trace-${event.id}-a`,
          chain: "realtime",
          order: traces.length + 1,
          title: "用户确认后创建议题群",
          agent: "小议",
          input: `确认卡：${event.issue_title || ""}`.slice(0, 80),
          output: "已创建演示议题群（FRAMING），未写入真实社区",
          needs_confirm: false,
          executed: true,
          source: "实时交互 · 沙箱",
        },
        {
          id: `trace-${event.id}-b`,
          chain: "realtime",
          order: traces.length + 2,
          title: "知识判例引用",
          agent: "知识判例",
          input: `${event.issue_title || ""}`.slice(0, 80),
          output: "引用演示规范 1 条、演示案例 1 条（带来源锚点）",
          needs_confirm: false,
          executed: true,
          source: "实时交互 · 沙箱",
        }
      );
    } else if (event.kind === "approval") {
      if (event.action === "approve") approved += 1;
      if (event.action === "reject") rejected += 1;
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: event.action === "approve" ? "主任通过加入申请" : "主任拒绝加入申请",
        agent: "主任",
        input: `${event.author || "王主任"} 处理待审批（演示沙箱）`,
        output: event.body || (event.action === "approve" ? "已通过并记入审计日志（演示）" : "已拒绝并记入审计日志（演示）"),
        needs_confirm: false,
        executed: true,
        source: "实时交互 · 沙箱",
      });
    } else if (event.kind === "remind") {
      reminders.push(event.body || "已提醒");
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: "催办 / 提醒",
        agent: "履约",
        input: event.author || "主任",
        output: event.body || "已发送催办提醒",
        needs_confirm: false,
        executed: true,
        source: "实时交互 · 沙箱",
      });
    } else if (event.kind === "byok") {
      byok = {
        configured: true,
        provider: String(event.data?.provider || "自定义"),
        masked: String(event.data?.masked || "key-****"),
        status: "已配置 · 待测试",
        last_test_message: "仅保存掩码，未保存真实密钥；当前仍走平台默认模型（演示）。",
      };
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: "配置 BYOK（仅掩码）",
        agent: "主任",
        input: `服务商：${byok.provider} · 掩码：${byok.masked}`,
        output: "配置已保存到演示沙箱，不显示真实密钥",
        needs_confirm: false,
        executed: true,
        source: "实时交互 · 沙箱",
      });
    } else if (event.kind === "byok_test") {
      const failed = event.action === "fail";
      byok = {
        ...byok,
        configured: true,
        status: failed ? "本社区配置测试失败" : "已配置 · 连接正常",
        last_test_message: failed
          ? "本社区自配 BYOK 连接测试失败（演示）；平台默认模型不受影响，当前自动回退平台默认模型。"
          : "本社区自配 BYOK 连接正常（演示）；平台默认模型仍作为兜底保留。",
      };
      traces.push({
        id: `trace-${event.id}`,
        chain: "realtime",
        order: traces.length + 1,
        title: "BYOK 连接测试",
        agent: "主任",
        input: `服务商：${byok.provider}`,
        output: failed ? "本社区配置测试失败 → 回退平台默认模型" : "本社区配置连接正常",
        needs_confirm: false,
        executed: true,
        source: "实时交互 · 沙箱",
      });
    }
  }

  return {
    big_posts: bigPosts,
    issue_messages: issueMessages,
    traces,
    reminders,
    created_issues: createdIssues,
    approved_joins: approved,
    rejected_joins: rejected,
    byok,
  };
}

/** 大群 @小议 / 提问的规则版回应；只做演示，不伪造模型来源 */
export function buildDemoXiaoyiReply(
  text: string,
  channel: string
): { reply: string; confirm_issue_title?: string } {
  const input = text.trim();
  const titleMatch = input.match(/(?:发起议题|发成议题|发个议题|议题)[：:，,\s]*(.{2,40})/);
  const wantsIssue = /发起议题|发成议题|发个议题|帮我发/.test(input);
  if (wantsIssue) {
    const title = (titleMatch?.[1] ?? input.replace(/@小议/g, "").replace(/发起议题|发成议题|发个议题|帮我发/g, "").trim()) || "新议题（演示）";
    const cleanTitle =
      title
        .replace(/^帮我把|^帮我|^把/g, "")
        .replace(/[“”"'‘’]/g, "")
        .replace(/[。！!？?]$/, "")
        .trim()
        .slice(0, 30) || "新议题（演示）";
    return {
      reply: `（演示沙箱 · 小议）我可以帮你把「${cleanTitle}」整理成议题草稿：先确认标题和范围，确认后才会创建议题群并匹配规范/案例。请点下方确认卡，我不替你决定。`,
      confirm_issue_title: cleanTitle,
    };
  }
  if (/政策|依据|规定|红线/.test(input)) {
    return { reply: "（演示沙箱 · 小议）演示规范摘要：加装电梯需满足表决与公示要求；维修基金使用需核验户数与面积“双过半”。来源：demo://normative/elevator-vote（演示锚点，仅供演示核对）。" };
  }
  if (/判例|案例|别人怎么做/.test(input)) {
    return { reply: "（演示沙箱 · 小议）演示案例：同街道 2 号楼采用“楼层系数分摊 + 低层降噪承诺”，已达成谈拢卡。来源：demo://case/elevator-2（演示记录，非真实社区数据）。" };
  }
  if (/一句话|怎么开头|第一句/.test(input)) {
    return { reply: "（演示沙箱 · 小议）可以这样开头：“我想先说清我担心的是哪一点，也听听大家的条件边界，咱们不急着下结论。”你可以直接改成自己的话再发。" };
  }
  if (/审批|进度|多久/.test(input)) {
    return { reply: "（演示沙箱 · 小议）演示候客厅状态：你的加入申请在待审批队列，主任台显示 2 条待审批；通过后会无缝进入大群，未通过可以重新申请。" };
  }
  return {
    reply: `（演示沙箱 · 小议）收到你在${channel === "community" ? "社区大群" : "议题群"}的话。我先把它记到演示沙箱，不替任何一方表态；你可以继续补充事实、条件边界，或点“问小议”查依据。`,
  };
}

/** 导演模式跳转目标 */
export const DEMO_DIRECTOR_JUMPS = [
  { id: "big-group", label: "社区大群" },
  { id: "console", label: "主任台" },
  { id: "trace", label: "协同轨迹" },
  { id: "issue-demo-issue-elevator", label: "电梯 · HYBRIDIZING" },
  { id: "issue-demo-issue-parking", label: "车位 · POSITIONING" },
  { id: "issue-demo-issue-pets", label: "养宠 · HYBRIDIZING" },
  { id: "issue-demo-issue-wall", label: "外墙 · CONSOLIDATING" },
  { id: "issue-demo-issue-pipe", label: "热水 · 紧急直通车" },
  { id: "issue-demo-issue-access", label: "门禁 · 已结案" },
];
