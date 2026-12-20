/**
 * 第六十三阶段：行为智能（纯函数，零运行时依赖，可单测）。
 *
 * 只做透明的规则识别，不读心、不裁判：
 * 1) 群聊：重复争论 / 情绪升级 / 偏题 / 沉默过久 → 小议主动给台阶与提醒；
 * 2) 个人：犹豫 / 被怼 / 不知道怎么写 → 议小伴私下递话术与模板（仅用户自己可见，不自动发送）；
 * 3) 所有介入文案都必须经人类确认后才发出。
 */

export interface BehaviorTurn {
  id?: string;
  sender_id?: string | null;
  sender_name?: string | null;
  body: string | null;
  created_at?: string | null;
  /** 小议/系统自身的消息不参与信号统计 */
  is_host?: boolean;
}

export type GroupSignalKind = "repeat_loop" | "emotion_escalation" | "off_topic" | "long_silence";

export interface BehaviorNudge {
  kind: GroupSignalKind;
  severity: "low" | "medium" | "high";
  title: string;
  detail: string;
  /** 小议准备说的台阶/提醒话术，必须经确认后才发出 */
  suggested_line: string;
  agent: "xiaoyi";
  requires_confirmation: true;
  evidence: string[];
}

export interface GroupSignalOptions {
  now?: Date;
  issueTitle?: string | null;
  templateType?: string | null;
  /** 只看最近 N 条有效发言，默认 12 */
  windowSize?: number;
  /** 沉默超过多少小时算“沉默过久”，默认 72 */
  silenceHours?: number;
}

const EXTREME_WORDS = [
  "绝对不行",
  "必须",
  "滚",
  "没得谈",
  "不可能",
  "少废话",
  "闭嘴",
  "绝交",
  "凭什么",
  "闹到底",
  "告到底",
  "投诉到底",
  "神经病",
  "有病",
];

const OFF_TOPIC_WORDS = [
  "团购",
  "拼单",
  "快递",
  "外卖",
  "球赛",
  "天气",
  "旅游",
  "股票",
  "基金",
  "彩票",
  "八卦",
  "追剧",
  "演唱会",
  "打牌",
];

const TEMPLATE_TOPIC_WORDS: Record<string, string[]> = {
  public_repair: ["维修", "外墙", "电梯", "漏水", "施工", "基金", "报价", "维修基金"],
  public_funds: ["资金", "预算", "费用", "分摊", "公共收益", "维修基金", "钱"],
  resource_allocation: ["车位", "停车", "分配", "场地", "充电桩", "空间"],
  behavior_norms: ["宠物", "狗", "噪音", "遛狗", "牵绳", "楼道", "垃圾", "规约"],
  elevator: ["电梯", "加装", "费用", "分摊", "低层", "高层"],
  parking: ["车位", "停车", "充电", "分配", "费"],
  quick_poll: ["表决", "同意", "反对", "投票"],
};

function normalize(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[\s，。！？、,.!?:：;；"'“”‘’（）()【】\[\]…—\-~]/g, "")
    .trim();
}

function bigrams(value: string): Set<string> {
  const chars = Array.from(value);
  const set = new Set<string>();
  if (chars.length < 2) {
    if (chars.length === 1) set.add(chars[0]);
    return set;
  }
  for (let i = 0; i < chars.length - 1; i += 1) set.add(chars[i] + chars[i + 1]);
  return set;
}

/** 两个中文短句的字面相似度（bigram Jaccard），用于识别“换着说法重复同一句” */
export function textSimilarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const sa = bigrams(na);
  const sb = bigrams(nb);
  if (sa.size === 0 || sb.size === 0) return 0;
  let overlap = 0;
  for (const gram of sa) if (sb.has(gram)) overlap += 1;
  return overlap / (sa.size + sb.size - overlap);
}

function sortedTurns(turns: BehaviorTurn[]): BehaviorTurn[] {
  return turns
    .filter((turn) => turn && !turn.is_host && typeof turn.body === "string" && (turn.body as string).trim().length > 0)
    .slice()
    .sort((a, b) => {
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
      return ta - tb;
    });
}

function topicWords(issueTitle?: string | null, templateType?: string | null): string[] {
  const words: string[] = [];
  if (templateType && TEMPLATE_TOPIC_WORDS[templateType]) words.push(...TEMPLATE_TOPIC_WORDS[templateType]);
  const title = (issueTitle ?? "").trim();
  if (title) {
    // 用 2 字切片做粗粒度主题词，避免依赖分词器
    const clean = normalize(title);
    for (let i = 0; i < clean.length - 1; i += 1) words.push(clean.slice(i, i + 2));
  }
  return [...new Set(words)].filter((word) => word.length >= 1);
}

const STEP_DOWN_LINES: Record<GroupSignalKind, string> = {
  repeat_loop:
    "我听到双方已经把同一个理由说了几轮，说明大家都听懂了，只是还没找到可交换的条件。要不我们先把【谁承担 / 什么时间 / 底线条件】写成三条清单，再逐条看能不能对上？",
  emotion_escalation:
    "先缓一缓，我看大家是太在意这件事本身了，不是针对彼此。我们先别评价人，回到具体问题：你刚才最担心的那一点是什么？我帮大家记下来。",
  off_topic:
    "这个话题挺有意思，不过和当前议题关系不大。我们先把刚才没聊完的那点收个尾，回头可以另开一个轻松的话题继续聊。",
  long_silence:
    "这个议题安静一阵子了，不知道大家是最近忙，还是觉得有些地方没想清楚。如果还在关注，回一句“我在”或者补一条你关心的点，我们就接着往下谈。",
};

export function buildStepDownLine(kind: GroupSignalKind): string {
  return STEP_DOWN_LINES[kind];
}

export interface GroupSignalResult {
  nudges: BehaviorNudge[];
  stats: {
    considered: number;
    repeat_pairs: number;
    extreme_hits: number;
    off_topic_hits: number;
    hours_since_last: number | null;
  };
}

/** 群聊行为信号检测：重复争论 / 情绪升级 / 偏题 / 沉默过久 */
export function detectGroupSignals(turns: BehaviorTurn[], options: GroupSignalOptions = {}): GroupSignalResult {
  const now = options.now ?? new Date();
  const windowSize = Math.max(2, options.windowSize ?? 12);
  const silenceHours = options.silenceHours ?? 72;
  const all = sortedTurns(turns);
  const recent = all.slice(-windowSize);
  const nudges: BehaviorNudge[] = [];

  // 1) 重复争论：最近 8 条里出现两对以上高度相似发言（不同发送者，或同一发送者反复强调）
  let repeatPairs = 0;
  const repeatBodies: string[] = [];
  const repeatWindow = recent.slice(-8);
  for (let i = 0; i < repeatWindow.length; i += 1) {
    for (let j = i + 1; j < repeatWindow.length; j += 1) {
      const sim = textSimilarity(repeatWindow[i].body ?? "", repeatWindow[j].body ?? "");
      if (sim >= 0.72) {
        repeatPairs += 1;
        const a = (repeatWindow[i].body ?? "").slice(0, 48);
        const b = (repeatWindow[j].body ?? "").slice(0, 48);
        if (!repeatBodies.includes(a)) repeatBodies.push(a);
        if (!repeatBodies.includes(b)) repeatBodies.push(b);
      }
    }
  }
  if (repeatPairs >= 2) {
    nudges.push({
      kind: "repeat_loop",
      severity: repeatPairs >= 4 ? "high" : "medium",
      title: "同一个理由已经重复几轮",
      detail: "最近的发言在同一个立场上来回重复，继续争下去只会消耗彼此。建议小议给个台阶，把争论转成可交换的条件。",
      suggested_line: buildStepDownLine("repeat_loop"),
      agent: "xiaoyi",
      requires_confirmation: true,
      evidence: repeatBodies.slice(0, 3),
    });
  }

  // 2) 情绪升级：最近 6 条出现极端词 / 攻击性表达
  const emotionWindow = recent.slice(-6);
  let extremeHits = 0;
  const emotionalBodies: string[] = [];
  for (const turn of emotionWindow) {
    const body = turn.body ?? "";
    const hits = EXTREME_WORDS.filter((word) => body.includes(word));
    if (hits.length > 0) {
      extremeHits += hits.length;
      emotionalBodies.push(body.slice(0, 48));
    }
  }
  if (extremeHits >= 2 || emotionalBodies.length >= 2) {
    nudges.push({
      kind: "emotion_escalation",
      severity: extremeHits >= 3 ? "high" : "medium",
      title: "情绪有点上头，建议小议先接住",
      detail: `最近 ${emotionWindow.length} 条发言中出现 ${extremeHits} 次过激表达。先降温，再回到具体问题，避免人身对呛。`,
      suggested_line: buildStepDownLine("emotion_escalation"),
      agent: "xiaoyi",
      requires_confirmation: true,
      evidence: emotionalBodies.slice(0, 3),
    });
  }

  // 3) 偏题：最近 3 条都出现闲聊关键词，且完全没提到议题主题词
  const offWindow = recent.slice(-3);
  const topics = topicWords(options.issueTitle, options.templateType);
  const offHits = offWindow.filter((turn) => {
    const body = turn.body ?? "";
    return OFF_TOPIC_WORDS.some((word) => body.includes(word));
  });
  const mentionsTopic = offWindow.some((turn) => {
    const body = turn.body ?? "";
    return topics.some((word) => word.length >= 2 && body.includes(word));
  });
  if (offWindow.length >= 2 && offHits.length >= 2 && !mentionsTopic) {
    nudges.push({
      kind: "off_topic",
      severity: "low",
      title: "话题有点跑偏",
      detail: "最近几条发言更像日常闲聊，和当前议题主题关系不大。小议可以温和地把话题拉回来。",
      suggested_line: buildStepDownLine("off_topic"),
      agent: "xiaoyi",
      requires_confirmation: true,
      evidence: offHits.map((turn) => (turn.body ?? "").slice(0, 48)).slice(0, 3),
    });
  }

  // 4) 沉默过久：最后一条人类发言距现在超过阈值
  let hoursSinceLast: number | null = null;
  if (all.length > 0) {
    const last = all[all.length - 1];
    const at = last.created_at ? new Date(last.created_at).getTime() : NaN;
    if (Number.isFinite(at)) {
      hoursSinceLast = Math.max(0, Math.round((now.getTime() - at) / 3600000));
      if (hoursSinceLast >= silenceHours) {
        nudges.push({
          kind: "long_silence",
          severity: hoursSinceLast >= silenceHours * 2 ? "medium" : "low",
          title: `已经安静约 ${hoursSinceLast} 小时`,
          detail: "很久没有新的发言了。沉默不一定代表不关心，也可能是不知道该从哪一句说起。",
          suggested_line: buildStepDownLine("long_silence"),
          agent: "xiaoyi",
          requires_confirmation: true,
          evidence: [(last.body ?? "").slice(0, 48)],
        });
      }
    }
  }

  return {
    nudges,
    stats: {
      considered: recent.length,
      repeat_pairs: repeatPairs,
      extreme_hits: extremeHits,
      off_topic_hits: offHits.length,
      hours_since_last: hoursSinceLast,
    },
  };
}

export type PersonalStruggleKind = "hesitating" | "attacked" | "stuck";

export interface CompanionWhisper {
  kind: PersonalStruggleKind;
  title: string;
  /** 只给用户自己看的私下安抚与建议 */
  whisper: string;
  /** 可直接改写的发言骨架；用户确认后才会发出 */
  templates: string[];
  agent: "companion";
  requires_confirmation: true;
}

const HESITATE_RE = /(不知道|不确定|拿不准|犹豫|算了|要不要|该不该|可能|随便|怕|是不是|说不好|万一)/;
const STUCK_RE = /(不会写|写不出|怎么开口|怎么说|不知道怎么表达|帮我想|帮我写|帮我说|模板|组织一下|捋一捋)/;
const ATTACK_RE = /(你懂什么|闭嘴|少说|别乱说|你算老几|滚|神经病|啰嗦|挑事|杠精|有病|关你什么事)/;

/** 议小伴私下识别的三种信号：犹豫、被怼、不知道怎么写 */
export function detectPersonalStruggle(draft: string, recentBodies: string[] = []): CompanionWhisper | null {
  const text = (draft ?? "").trim();

  // 被怼优先：对方的话里出现攻击性表达，不管用户自己写没写
  const attacked = recentBodies.some((body) => ATTACK_RE.test(body ?? ""));
  if (attacked) {
    return {
      kind: "attacked",
      title: "刚才那句话有点冲，不是你的问题",
      whisper: "先别急着反驳。被怼的时候最容易被带进“人对人”的争吵里。我们只回应具体问题，把对方的情绪挡在外面。",
      templates: [
        "我们先不针对人，我想把刚才那件事说清楚：我担心的是 ____，不是针对你。",
        "我理解你现在着急，我们先把事实对齐：____，然后再谈怎么处理。",
      ],
      agent: "companion",
      requires_confirmation: true,
    };
  }

  if (!text) return null;

  if (STUCK_RE.test(text)) {
    return {
      kind: "stuck",
      title: "不知道怎么写？我先给你两个骨架",
      whisper: "不用一次说得很完美。先选一个最接近你想法的骨架，把空填上，我再帮你检查有没有说清楚立场和底线。",
      templates: [
        "我先说一个我关心的点：____。具体怎么做我还没想好，想听听大家的意见。",
        "只要满足 ____ 这个条件，我愿意支持；如果做不到，我希望能先补充 ____。",
      ],
      agent: "companion",
      requires_confirmation: true,
    };
  }

  if (HESITATE_RE.test(text)) {
    return {
      kind: "hesitating",
      title: "拿不准就先不急着表态",
      whisper: "犹豫不代表你不关心，往往是因为某条信息还没落地。可以先把顾虑说出来，不必现在就站队。",
      templates: [
        "我先确认一下事实：____。这块如果核实清楚，我再表态。",
        "我原则上不反对，但想先弄清楚 ____，免得大家后面扯皮。",
      ],
      agent: "companion",
      requires_confirmation: true,
    };
  }

  return null;
}

/** 介入提示节流：同一类提醒在冷却时间内不重复打扰 */
export function shouldThrottleIntervention(
  lastAtMs: number,
  nowMs: number,
  cooldownMs = 10 * 60 * 1000
): boolean {
  return lastAtMs > 0 && nowMs - lastAtMs < cooldownMs;
}
