/**
 * 微信内置浏览器的轻量识别与极速体验账号规则。
 * 不接真实微信 SDK：只用 UA 判断环境，用“昵称 + 手机尾号”生成一个可登录的模拟账号。
 */

export function isWeChatUA(userAgent: string | null | undefined): boolean {
  return /MicroMessenger/i.test(userAgent ?? "");
}

export function normalizePhoneTail(value: unknown): string | null {
  const text = String(value ?? "").replace(/\D/g, "").slice(-4);
  return text.length === 4 ? text : null;
}

export function wechatAccountEmail(phoneTail: string): string {
  return `wx-${phoneTail}@wechat.yijian.local`;
}

export function isWechatAccountEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.endsWith("@wechat.yijian.local"));
}
