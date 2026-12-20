/**
 * 第六十九阶段：前台管家分步引导的校验与话术（纯函数）。
 * 所有错误提示都要说人话，让居民不靠猜。
 */

export interface FieldCheck {
  ok: boolean;
  message: string;
}

export function validateEmailInput(raw: string): FieldCheck {
  const value = (raw ?? "").trim();
  if (!value) return { ok: false, message: "邮箱还没填呢，先写上你的邮箱，我帮你看看。" };
  if (/\s/.test(value)) return { ok: false, message: "邮箱里好像混进了空格，删掉空格再试一次。" };
  const atCount = (value.match(/@/g) ?? []).length;
  if (atCount === 0) return { ok: false, message: "这个邮箱好像不太对，是不是少了个@？" };
  if (atCount > 1) return { ok: false, message: "邮箱里只能有一个@，再检查一下？" };
  const [local, domain] = value.split("@");
  if (!local) return { ok: false, message: "@ 前面还没写名字，比如 xiaoming@example.com。" };
  if (!domain) return { ok: false, message: "@ 后面还没写完整，比如 example.com。" };
  if (!domain.includes(".")) return { ok: false, message: "邮箱域名好像少了 .com 这类后缀，再看看？" };
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return { ok: false, message: "邮箱域名里有两个点或点放错了位置，检查一下？" };
  }
  return { ok: true, message: "邮箱格式没问题，我记住了。" };
}

export function validatePasswordInput(raw: string): FieldCheck {
  const value = raw ?? "";
  if (!value) return { ok: false, message: "还没设密码。至少 6 位，可以用一句好记的话。" };
  if (value.length < 6) return { ok: false, message: "密码至少 6 位，再想一个更好记的。" };
  if (value.length > 72) return { ok: false, message: "密码太长了，控制在 72 位以内就好。" };
  return { ok: true, message: "密码长度够 6 位了，可以继续。" };
}

export function cleanCommunityName(raw: string): string {
  return (raw ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
}

export function communityNameCheck(raw: string): FieldCheck {
  const name = cleanCommunityName(raw);
  if (!name) return { ok: false, message: "小区名字还没写，比如“桂花苑小区”。" };
  if (name.length < 2) return { ok: false, message: "小区名字至少 2 个字，再补充一下？" };
  return { ok: true, message: "记下了，审核/创建后我把你带进去。" };
}

export function joinSubmittedMessage(communityName: string, pending: boolean): string {
  return pending
    ? `已提交，等「${communityName}」小区管理员审批，通过后我带你进大群。`
    : `你已经是「${communityName}」的成员，我现在带你进大群。`;
}

export function communityCreatedMessage(communityName: string): string {
  return `「${communityName}」已创建，你是首任管理员。先把楼栋和公告补上，再邀请邻居加入吧。`;
}
