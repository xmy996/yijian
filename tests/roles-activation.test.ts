import test from "node:test";
import assert from "node:assert/strict";
import { canActivateTo, isManagementRole, roleLabel } from "../src/lib/roles.ts";
import { decideActivation, resolveActivationCode } from "../src/lib/server/activation.ts";

test("激活码：YJ-ADMIN-2026 → 居委会主任（admin）", () => {
  assert.equal(resolveActivationCode("YJ-ADMIN-2026")?.role, "admin");
});

test("激活码：YJ-PROPERTY-2026 → 物业协管员（facilitator）", () => {
  assert.equal(resolveActivationCode("YJ-PROPERTY-2026")?.role, "facilitator");
});

test("激活码：大小写不敏感、忽略首尾空白", () => {
  assert.equal(resolveActivationCode("  yj-admin-2026  ")?.role, "admin");
});

test("激活码：无效或空 → null（不误升权限）", () => {
  assert.equal(resolveActivationCode("YJ-ADMIN-2025"), null);
  assert.equal(resolveActivationCode(""), null);
  assert.equal(resolveActivationCode(null), null);
});

test("普通居民输入管理员暗号 → 升级为 admin", () => {
  const decision = decideActivation("resident", "YJ-ADMIN-2026");
  assert.equal(decision.ok, true);
  if (decision.ok) assert.equal(decision.role, "admin");
});

test("已是 admin 再输入物业码 → 不降级（ALREADY_HIGHER）", () => {
  const decision = decideActivation("admin", "YJ-PROPERTY-2026");
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.code, "ALREADY_HIGHER");
});

test("无效暗号 → INVALID_CODE", () => {
  const decision = decideActivation("resident", "随便输一个");
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.code, "INVALID_CODE");
});

test("canActivateTo：只能升级不能降级", () => {
  assert.equal(canActivateTo("resident", "admin"), true);
  assert.equal(canActivateTo("resident", "facilitator"), true);
  assert.equal(canActivateTo("facilitator", "admin"), true);
  assert.equal(canActivateTo("admin", "facilitator"), false);
  assert.equal(canActivateTo("admin", "admin"), false);
});

test("isManagementRole：只有 admin / facilitator 能进治理台", () => {
  assert.equal(isManagementRole("admin"), true);
  assert.equal(isManagementRole("facilitator"), true);
  assert.equal(isManagementRole("resident"), false);
  assert.equal(isManagementRole(null), false);
});

test("roleLabel：给出中文身份名", () => {
  assert.equal(roleLabel("admin"), "居委会主任");
  assert.equal(roleLabel("facilitator"), "物业 / 协管员");
  assert.equal(roleLabel("resident"), "普通居民");
});
