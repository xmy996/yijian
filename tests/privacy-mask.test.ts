import test from "node:test";
import assert from "node:assert/strict";
import { maskPrivacyText, toGuestMessage } from "../src/lib/privacy-mask.ts";

test("访客脱敏：手机号中间四位掩码", () => {
  assert.equal(maskPrivacyText("有事打我电话 13812345678"), "有事打我电话 138****5678");
  assert.equal(maskPrivacyText("两个号码 13812345678 和 15900001111"), "两个号码 138****5678 和 159****1111");
});

test("访客脱敏：身份证号只保留首尾", () => {
  assert.equal(maskPrivacyText("身份证 330106199001011234"), "身份证 330106********1234");
});

test("访客脱敏：楼栋单元门牌掩码", () => {
  assert.equal(maskPrivacyText("我住3号楼2单元501"), "我住3号楼*单元***");
  assert.equal(maskPrivacyText("12栋3单元"), "12栋*单元***");
  assert.equal(maskPrivacyText("501室漏水了"), "***室漏水了");
});

test("访客脱敏：普通数字与年份不受影响", () => {
  assert.equal(maskPrivacyText("2025 年 3 月开了 2 次会"), "2025 年 3 月开了 2 次会");
});

test("访客消息：清空 sender_id 与 payload，正文掩码", () => {
  const guest = toGuestMessage({
    id: "m1",
    sender_id: "user-1",
    body: "我住3号楼2单元501，电话13812345678",
    payload: { phone: "13812345678" },
    message_type: "text",
  });
  assert.equal(guest.sender_id, null);
  assert.deepEqual(guest.payload, {});
  assert.equal(guest.body, "我住3号楼*单元***，电话138****5678");
  assert.equal(guest.message_type, "text");
});
