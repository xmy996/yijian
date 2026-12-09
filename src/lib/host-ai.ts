export interface TensionMessage {
  sender_id: string;
  body: string | null;
  message_type: string;
  created_at: string;
}

const AGGRESSIVE_WORDS = [
  "闭嘴",
  "滚",
  "无耻",
  "刁民",
  "神经病",
  "傻",
  "蠢",
  "不要脸",
  "吵死",
  "烦死",
  "不讲理",
  "你懂什么",
  "胡搅蛮缠",
  "泼妇",
  "流氓",
];

/** 识别“吵起来”的信号：过激用语，或两位居民连续多轮互相反驳 */
export function detectTension(messages: TensionMessage[]): { trigger: boolean; reason: string } {
  const texts = messages.filter(
    (message) => message.message_type === "text" && typeof message.body === "string" && message.body.trim()
  );

  for (const message of texts.slice(-6)) {
    const body = message.body ?? "";
    if (AGGRESSIVE_WORDS.some((word) => body.includes(word))) {
      return { trigger: true, reason: "检测到过激用语" };
    }
  }

  const tail = texts.slice(-6);
  if (tail.length === 6) {
    const first = tail[0].sender_id;
    const second = tail[1].sender_id;
    if (
      first &&
      second &&
      first !== second &&
      tail.every((message, index) => message.sender_id === (index % 2 === 0 ? first : second))
    ) {
      return { trigger: true, reason: "两位居民连续多轮互相反驳" };
    }
  }

  return { trigger: false, reason: "" };
}

export function buildTensionMessage(reason: string): string {
  return `提示：${reason}。建议我们先暂时休会，或点一下下方的“破冰案例”，看看别人家是怎么解决的？`;
}

function shorten(value: string, max = 40): string {
  const text = value.trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 小议的“会议总结语”：给双方一个台阶，强调讨论有价值、事情在往前走 */
export function buildMeetingSummary(
  cards: Array<{ author_name: string; position: string; boundaries: string[] }>,
  stage: string
): string {
  if (cards.length === 0) {
    return "今天的讨论先记录在这里。大家有新的底线条件随时补充，我们下次继续。";
  }
  const parts = cards.slice(0, 3).map((card) => {
    const boundary = card.boundaries[0] ? `，并给出条件“${shorten(card.boundaries[0])}”` : "";
    return `${card.author_name}提出“${shorten(card.position)}”${boundary}`;
  });
  return `今天的讨论很有价值：${parts.join("；")}。我们先记录在这里，${
    stage === "PAUSED" ? "下次复会" : "下周"
  }继续。`;
}
