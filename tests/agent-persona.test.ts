import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_PROFILES, AGENT_ORDER } from "../src/lib/agent-router.ts";
import {
  CONCIERGE_PROFILE,
  WAITER_ORDER,
  WAITER_PROFILES,
  getWaiterProfile,
  greetingForScene,
  sceneForPath,
  sceneForLocation,
  sceneLabel,
  serviceWaiterFor,
  shouldShowServiceDock,
  waiterForScene,
  type ServiceScene,
} from "../src/lib/agent-persona.ts";

test("七个岗位齐全：WAITER_ORDER 与 WAITER_PROFILES 一一对应", () => {
  assert.equal(WAITER_ORDER.length, 7);
  assert.equal(new Set(WAITER_ORDER).size, 7);
  for (const id of WAITER_ORDER) {
    assert.ok(WAITER_PROFILES[id], `缺少岗位 ${id}`);
    assert.equal(WAITER_PROFILES[id].id, id);
  }
  assert.deepEqual([...WAITER_ORDER].sort(), Object.keys(WAITER_PROFILES).sort());
});

test("议管家是独立门迎岗位：不属于 AgentId 六元联合类型", () => {
  assert.equal(CONCIERGE_PROFILE.id, "concierge");
  assert.equal(WAITER_PROFILES.concierge.name, "议管家");
  assert.equal(WAITER_PROFILES.concierge.post, "门迎 / 领位");
  assert.equal(Object.prototype.hasOwnProperty.call(AGENT_PROFILES, "concierge"), false);
  assert.equal((AGENT_ORDER as string[]).includes("concierge"), false);
  // 门迎的三条硬约束必须写死在岗位里
  assert.ok(CONCIERGE_PROFILE.forbidden.includes("替用户表态"));
  assert.ok(CONCIERGE_PROFILE.forbidden.includes("替用户创建议题"));
  assert.match(CONCIERGE_PROFILE.opening, /你今天想办哪件事/);
});

test("六个现有服务员与 AGENT_PROFILES 完全一致（name/title/mission/capabilities/forbidden）", () => {
  for (const id of AGENT_ORDER) {
    const agent = AGENT_PROFILES[id];
    const waiter = WAITER_PROFILES[id];
    assert.equal(waiter.name, agent.name, `${id} 显示名不一致`);
    assert.equal(waiter.title, agent.title, `${id} 岗位名称不一致`);
    assert.equal(waiter.mission, agent.mission, `${id} 使命不一致`);
    assert.equal(waiter.emoji, agent.emoji, `${id} 头像不一致`);
    assert.deepEqual(waiter.capabilities, agent.capabilities, `${id} 能力不一致`);
    assert.deepEqual(waiter.forbidden, agent.forbidden, `${id} 禁止能力不一致`);
  }
});

test("每个岗位都有可展示的站位、一句服务范围与职责说明", () => {
  for (const id of WAITER_ORDER) {
    const waiter = getWaiterProfile(id);
    assert.ok(waiter.station.length > 0, `${id} 缺站位`);
    assert.ok(waiter.dutyLine.length >= 8, `${id} 一句服务范围太短`);
    assert.ok(waiter.dutyDetail.length >= 20, `${id} 职责说明太短`);
    assert.ok(waiter.tone.length > 0, `${id} 缺口吻`);
    assert.ok(waiter.scenes.length > 0, `${id} 缺场景标签`);
    assert.ok(waiter.capabilities.length > 0, `${id} 缺能力`);
    assert.ok(waiter.forbidden.length > 0, `${id} 缺禁止能力`);
  }
});

test("getWaiterProfile 对未知 id 兜底议管家，不抛错", () => {
  assert.equal(getWaiterProfile("concierge").id, "concierge");
  assert.equal(getWaiterProfile("xiaoyi").id, "xiaoyi");
  const fallback = getWaiterProfile("nobody" as never);
  assert.equal(fallback.id, "concierge");
});

test("sceneForPath 覆盖大厅 / 议事厅 / 公开议题 / 议事桌 / 资料室 / 我的 / 值班室 / 沙盘 / 登记处", () => {
  const cases: Array<[string, ServiceScene]> = [
    ["/", "lobby"],
    ["/messages", "messages"],
    ["/messages?c=community", "messages"],
    ["/issues", "issues"],
    ["/issue/abc/room", "issue"],
    ["/kb", "kb"],
    ["/kb?layer=case", "kb"],
    ["/me", "me"],
    ["/me/companion", "me"],
    ["/console", "console"],
    ["/console/admin", "console"],
    ["/demo", "demo"],
    ["/login", "login"],
    ["/practices", "other"],
    ["", "lobby"],
  ];
  for (const [path, scene] of cases) {
    assert.equal(sceneForPath(path), scene, `${path} 场景判断错误`);
  }
  assert.equal(sceneForPath(null), "lobby");
});

test("waiterForScene：大厅归议管家，议事厅/议题归小议，资料室归知识判例，值班室归主任", () => {
  assert.equal(waiterForScene("lobby"), "concierge");
  assert.equal(waiterForScene("login"), "concierge");
  assert.equal(waiterForScene("messages"), "xiaoyi");
  assert.equal(waiterForScene("issues"), "xiaoyi");
  assert.equal(waiterForScene("issue"), "xiaoyi");
  assert.equal(waiterForScene("demo"), "xiaoyi");
  assert.equal(waiterForScene("kb"), "knowledge");
  assert.equal(waiterForScene("me"), "companion");
  assert.equal(waiterForScene("console"), "director");
  assert.equal(waiterForScene("other"), "concierge");
});

test("greetingForScene 与 sceneLabel 对每个场景都有非空文案", () => {
  const scenes: ServiceScene[] = [
    "lobby",
    "messages",
    "issues",
    "issue",
    "kb",
    "me",
    "console",
    "demo",
    "login",
    "other",
  ];
  const lines = new Set<string>();
  for (const scene of scenes) {
    const line = greetingForScene(scene);
    assert.ok(line.length >= 10, `${scene} 一句话太短`);
    assert.match(line, /[。？]$/, `${scene} 一句话应以句号或问号结尾`);
    assert.ok(sceneLabel(scene).length > 0, `${scene} 缺中文场景名`);
    lines.add(line);
  }
  // 每个场景的句子都不应重复，否则服务员换场景等于没换
  assert.equal(lines.size, scenes.length);
});

test("serviceWaiterFor：未登录固定议管家；已登录按场景换岗", () => {
  // 未登录：不管在哪一页都是议管家
  for (const path of ["/", "/login", "/messages", "/kb", "/me", "/demo"]) {
    assert.equal(serviceWaiterFor(path, false), "concierge", `${path} 未登录应显示议管家`);
  }
  // 已登录：跟场景走，不再一律小议
  assert.equal(serviceWaiterFor("/kb", true), "knowledge");
  assert.equal(serviceWaiterFor("/kb?layer=case", true), "knowledge");
  // /kb 实际会重定向到 /messages?tool=kb，此时仍应显示知识判例
  assert.equal(serviceWaiterFor("/messages", true, "kb"), "knowledge");
  assert.equal(sceneForLocation("/messages", "kb"), "kb");
  assert.equal(sceneForLocation("/messages?c=companion&tool=kb", "kb"), "kb");
  assert.equal(sceneForLocation("/messages", null), "messages");
  assert.equal(serviceWaiterFor("/me", true), "companion");
  assert.equal(serviceWaiterFor("/me/companion", true), "companion");
  assert.equal(serviceWaiterFor("/messages", true), "xiaoyi");
  assert.equal(serviceWaiterFor("/issues", true), "xiaoyi");
  assert.equal(serviceWaiterFor("/issue/abc/room", true), "xiaoyi");
  assert.equal(serviceWaiterFor("/demo", true), "xiaoyi");
  assert.equal(serviceWaiterFor("/console", true), "director");
  // 没有明确岗位的场景由小议接
  assert.equal(serviceWaiterFor("/login", true), "xiaoyi");
  assert.equal(serviceWaiterFor("/practices", true), "xiaoyi");
});

test("shouldShowServiceDock：大厅与登记处自带议管家，不再重复挂悬浮窗", () => {
  // 这两页本身已有议管家接待 / 登记面板，避免同屏两个议管家、两套对话记录
  assert.equal(shouldShowServiceDock("/"), false);
  assert.equal(shouldShowServiceDock("/login"), false);
  assert.equal(shouldShowServiceDock("/messages"), true);
  assert.equal(shouldShowServiceDock("/issues"), true);
  assert.equal(shouldShowServiceDock("/kb"), true);
  assert.equal(shouldShowServiceDock("/me"), true);
  assert.equal(shouldShowServiceDock("/demo"), true);
  // 议题页由服务窗承担统一入口（点击直达既有小议抽屉），打印/导出页仍不打扰
  assert.equal(shouldShowServiceDock("/issue/abc/room"), true);
  assert.equal(shouldShowServiceDock("/console"), false);
  assert.equal(shouldShowServiceDock("/console/admin"), false);
  // 打印/导出页不打扰
  assert.equal(shouldShowServiceDock("/issue/abc/minutes"), false);
  assert.equal(shouldShowServiceDock("/console/report"), false);
  // 带查询串也按路径判断
  assert.equal(shouldShowServiceDock("/?from=wechat"), false);
  assert.equal(shouldShowServiceDock("/login?redirectTo=%2Fmessages"), false);
});

test("服务员话术不越权：禁止能力逐岗非空且含关键约束", () => {
  assert.ok(WAITER_PROFILES.xiaoyi.forbidden.includes("替用户投票"));
  assert.ok(WAITER_PROFILES.compliance.forbidden.includes("判定方案合法有效"));
  assert.ok(WAITER_PROFILES.fidelity.forbidden.includes("自动判定违约"));
  assert.ok(WAITER_PROFILES.director.forbidden.includes("绕过人工直接处置"));
  assert.ok(WAITER_PROFILES.knowledge.forbidden.includes("无溯源时编造依据"));
  assert.ok(WAITER_PROFILES.companion.forbidden.includes("替用户发布立场"));
});
