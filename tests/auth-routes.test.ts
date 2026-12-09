import test from "node:test";
import assert from "node:assert/strict";
import { isProtectedPath, loginUrlFor, safeRedirectPath } from "../src/lib/auth-routes.ts";

test("路由守卫：/me 与 /console 需要登录", () => {
  assert.equal(isProtectedPath("/me"), true);
  assert.equal(isProtectedPath("/me/tasks"), true);
  assert.equal(isProtectedPath("/console/admin"), true);
  assert.equal(isProtectedPath("/console/issue/abc/covenant"), true);
});

test("路由守卫：公开页面与相似前缀不误伤", () => {
  assert.equal(isProtectedPath("/"), false);
  assert.equal(isProtectedPath("/kb"), false);
  assert.equal(isProtectedPath("/issue/abc/room"), false);
  assert.equal(isProtectedPath("/membership"), false);
  assert.equal(isProtectedPath("/consoleish"), false);
});

test("路由守卫：登录回跳只允许站内路径，防开放重定向", () => {
  assert.equal(safeRedirectPath("/console/admin"), "/console/admin");
  assert.equal(safeRedirectPath("/issue/abc/room?tab=1"), "/issue/abc/room?tab=1");
  assert.equal(safeRedirectPath("https://evil.example.com"), "/");
  assert.equal(safeRedirectPath("//evil.example.com"), "/");
  assert.equal(safeRedirectPath("/login?redirectTo=/me"), "/");
  assert.equal(safeRedirectPath(null), "/");
});

test("路由守卫：登录链接携带编码后的原路径", () => {
  assert.equal(loginUrlFor("/console/admin"), "/login?redirectTo=%2Fconsole%2Fadmin");
  assert.equal(
    loginUrlFor("/issue/abc/room", "?from=share"),
    "/login?redirectTo=%2Fissue%2Fabc%2Froom%3Ffrom%3Dshare"
  );
});
