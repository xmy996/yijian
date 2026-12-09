import test from "node:test";
import assert from "node:assert/strict";
import { isWeChatUA, isWechatAccountEmail, normalizePhoneTail, wechatAccountEmail } from "../src/lib/wechat.ts";

test("微信内置浏览器 UA 识别", () => {
  assert.equal(
    isWeChatUA("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) MicroMessenger/8.0.44"),
    true
  );
  assert.equal(isWeChatUA("Mozilla/5.0 (Windows NT 10.0) Chrome/120"), false);
  assert.equal(isWeChatUA(null), false);
});

test("手机尾号只保留后四位数字", () => {
  assert.equal(normalizePhoneTail("13800138000"), "8000");
  assert.equal(normalizePhoneTail("尾号 1234"), "1234");
  assert.equal(normalizePhoneTail("12"), null);
});

test("极速体验账号邮箱规则", () => {
  const email = wechatAccountEmail("5678");
  assert.equal(email, "wx-5678@wechat.yijian.local");
  assert.equal(isWechatAccountEmail(email), true);
  assert.equal(isWechatAccountEmail("test1@yijian.com"), false);
});
