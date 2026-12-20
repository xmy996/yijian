/**
 * 第六十八阶段 T3 专项能力：冷启动助手（纯函数）。
 * 新社区/新用户空白、新议题无历史数据时，给出“第一句怎么开口”等可见引导，
 * 只给模板，不替用户发言、不自动发送。
 */

export function firstSentenceTemplates(input: {
  title?: string | null;
  templateType?: string | null;
}): string[] {
  const title = (input.title ?? "").trim() || "这件事";
  const type = input.templateType ?? "";
  if (type === "parking") {
    return [
      `各位邻居，我是本楼居民，关于「${title}」我想先问一下：现在最不方便的是哪个时段？`,
      `我先说事实：我每天看到的停车情况是……；我的需要是……，也想听听大家的难处。`,
      `能不能先不争方案，各自说一条“绝对不能接受”的底线，再一起找交集？`,
    ];
  }
  if (type === "pet" || type === "noise") {
    return [
      `各位邻居，关于「${title}」我不是来指责谁的，想先听听大家平时最受影响的时段。`,
      `我先说一件具体发生的事和我的感受，不评价人，也想听听另一方怎么想。`,
      `咱们能不能先约定几条彼此都做得到的边界，试两周再看？`,
    ];
  }
  if (type === "elevator") {
    return [
      `各位邻居，关于「${title}」我想先问清楚：大家最担心的是费用、施工还是后续维保？`,
      `关于「${title}」，我先摆一条我了解到的事实：……；也想知道这个数字对各家分摊意味着什么。`,
      `在谈「${title}」的方案之前，能不能先听听低楼层和高楼层各自最在意的一件事？`,
    ];
  }
  return [
    `各位邻居，关于「${title}」我想先问一件事：大家最想先解决的是哪一点？`,
    `我先说事实和我的需要，不替别人下结论：……`,
    `我们先别急着定方案，能不能各自说一条可接受的边界？`,
  ];
}

export interface ColdStartAction {
  key: string;
  label: string;
  hint: string;
}

export function communityColdStartActions(hasMessages: boolean, hasIssues: boolean): ColdStartAction[] {
  if (hasMessages) return [];
  const actions: ColdStartAction[] = [
    { key: "first_line", label: "用第一句模板", hint: "把“各位邻居好，我想先问一件事……”填进输入框" },
    { key: "first_announcement", label: "第一条公告模板", hint: "主持人可发：本群用来把小区分歧谈拢，不是吵架群" },
  ];
  if (!hasIssues) {
    actions.push({ key: "first_issue", label: "发起第一个议题", hint: "从停车、养宠、电梯里选一个最想谈的" });
  }
  return actions;
}
