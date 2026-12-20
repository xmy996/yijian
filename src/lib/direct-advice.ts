/**
 * 第六十八阶段：私聊里的议小伴话术建议（纯函数）。
 * 只根据对方公开身份（楼栋/角色/是否租户）和当前上下文给出私下建议，
 * 不评价对错、不自动发送。
 */

export interface DirectAdviceInput {
  peerName: string;
  building?: string;
  roleLabel: string;
  ownershipLabel?: string;
  question?: string;
  contextLabel?: string;
}

export interface DirectAdviceResult {
  text: string;
  tone: "gentle" | "facts" | "visit";
}

export function buildDirectAdvice(input: DirectAdviceInput): DirectAdviceResult {
  const { peerName, building, roleLabel, ownershipLabel, question = "", contextLabel = "社区大群私聊" } = input;
  const identity = [building || "楼栋未绑定", roleLabel, ownershipLabel].filter(Boolean).join(" · ");
  const q = question.trim();

  if (/费用|钱|物业费|分摊|维修基金|资金|账目/.test(q)) {
    return {
      tone: "facts",
      text: `私下跟${peerName}说：「${peerName}，我是${building || "同小区邻居"}的邻居。关于费用分摊我整理了几条公开账目，想先私下听听你的顾虑，不急着让你表态；如果方便，我把明细发你，你看哪块需要先核对？」\n（对方公开身份：${identity} · 当前上下文：${contextLabel}）`,
    };
  }
  if (/噪音|吵|宠物|狗|猫|停车|车位/.test(q)) {
    return {
      tone: "gentle",
      text: `私下跟${peerName}说：「${peerName}，我是${building || "同小区"}的邻居，最近有件事想先私下跟你商量一下，不想在群里说得太硬。我先把具体时间点和我的困扰说清楚，也想听听你这边的情况，咱们看能不能找到两边都方便的办法。」\n（对方公开身份：${identity} · 当前上下文：${contextLabel}）`,
    };
  }
  if (/约|见面|上门|电话|聊一聊/.test(q)) {
    return {
      tone: "visit",
      text: `私下跟${peerName}说：「${peerName}，我是${building || "同小区"}的邻居，有件事想当面/电话跟你聊十分钟，时间你定。我先说清楚只是想核对事实，不是来争论的；如果现在不方便，改天也行。」\n（对方公开身份：${identity} · 当前上下文：${contextLabel}）`,
    };
  }
  return {
    tone: "gentle",
    text: `私下跟${peerName}说：「${peerName}，我是${building || "同小区"}的邻居。关于${contextLabel}这件事，我只说我看到的具体事实和我的需要，不替你做判断，也想先听听你的想法。你什么时候方便，我们再细聊。」\n（对方公开身份：${identity} · 当前上下文：${contextLabel}）`,
  };
}

export function ownershipLabelOf(ownership: string | null | undefined): string {
  if (ownership === "tenant") return "租户";
  if (ownership === "owner") return "业主";
  if (ownership === "family") return "家属";
  return "";
}
