import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeKeyboardOffset } from "../src/lib/use-keyboard-offset.ts";

describe("键盘遮挡判定 computeKeyboardOffset", () => {
  it("无键盘时返回 0", () => {
    assert.equal(computeKeyboardOffset(720, 720, 0), 0);
  });

  it("软键盘弹起时返回被遮住的高度", () => {
    assert.equal(computeKeyboardOffset(720, 380, 0), 340);
  });

  it("地址栏收缩（小于 80px）被忽略，不误判为键盘", () => {
    assert.equal(computeKeyboardOffset(720, 660, 0), 0);
    assert.equal(computeKeyboardOffset(720, 641, 0), 0);
  });

  it("恰好 80px 不触发，81px 触发", () => {
    assert.equal(computeKeyboardOffset(720, 640, 0), 0);
    assert.equal(computeKeyboardOffset(720, 639, 0), 81);
  });

  it("考虑 visualViewport 偏移量", () => {
    assert.equal(computeKeyboardOffset(720, 500, 100), 120);
  });
});
