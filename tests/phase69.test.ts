import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanCommunityName,
  communityCreatedMessage,
  communityNameCheck,
  joinSubmittedMessage,
  validateEmailInput,
  validatePasswordInput,
} from "../src/lib/onboarding.ts";
import { BUILTIN_COMMUNITY_REGIONS, REGION_TREE, regionLabel } from "../src/lib/community-regions.ts";
import { buildWechatReply } from "../src/lib/wechat-embed.ts";

test("前台管家邮箱校验：错误提示说人话，不靠用户猜", () => {
  assert.match(validateEmailInput("").message, /还没填/);
  assert.equal(validateEmailInput("xiaoming").message, "这个邮箱好像不太对，是不是少了个@？");
  assert.match(validateEmailInput("a@@b.com").message, /只能有一个@/);
  assert.match(validateEmailInput("a@").message, /@ 后面还没写完整/);
  assert.match(validateEmailInput("a@b").message, /\.com/);
  assert.match(validateEmailInput("a b@c.com").message, /空格/);
  assert.equal(validateEmailInput("xiaoming@example.com").ok, true);
});

test("前台管家密码校验与小区名称校验", () => {
  assert.match(validatePasswordInput("").message, /还没设密码/);
  assert.match(validatePasswordInput("12345").message, /至少 6 位/);
  assert.equal(validatePasswordInput("123456").ok, true);
  assert.equal(cleanCommunityName("  桂花苑   小区 "), "桂花苑 小区");
  assert.match(communityNameCheck("").message, /还没写/);
  assert.match(communityNameCheck("桂").message, /至少 2 个字/);
  assert.equal(communityNameCheck("桂花苑小区").ok, true);
});

test("加入/创建小区的下一步话术：待审批明确告知，不等同已加入", () => {
  const pendingText = joinSubmittedMessage("阳光花园小区", true);
  assert.match(pendingText, /已提交/);
  assert.match(pendingText, /管理员审批/);
  const joinedText = joinSubmittedMessage("桂花苑小区", false);
  assert.match(joinedText, /已经是/);
  const createdText = communityCreatedMessage("桂花苑小区");
  assert.match(createdText, /首任管理员/);
});

test("省市区字典与内置社区区域：可级联选择与搜索", () => {
  assert.ok(REGION_TREE.length >= 4);
  const gd = REGION_TREE.find((item) => item.province === "广东省");
  assert.ok(gd && gd.cities.some((city) => city.city === "深圳市" && city.districts.includes("南山区")));
  assert.equal(regionLabel(BUILTIN_COMMUNITY_REGIONS.sunshine_garden), "广东省 · 深圳市 · 南山区");
});

test("大群 @小议 发起议题：确认卡文案明确说明先确认再创建议题群并邀请邻居", () => {
  const reply = buildWechatReply({ channel: "group_bot", text: "@小议 帮我把加装电梯这件事发成议题" });
  assert.equal(reply.command, "suggest_issue");
  assert.ok(reply.card);
  assert.match(reply.card!.title, /是否把这句话整理为议题草稿/);
  assert.match(reply.card!.detail, /创建议题群/);
  assert.match(reply.card!.detail, /邀请相关邻居加入/);
  assert.match(reply.reply, /不会自动把全小区拉进来/);
  assert.equal(reply.card!.primary?.action, "create_issue_from_wechat");
});
