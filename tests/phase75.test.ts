import test from "node:test";
import assert from "node:assert/strict";
import {
  WHITELIST_MAX_ATTEMPTS,
  isAttemptLimited,
  matchWhitelistEntry,
  whitelistRoleToProfileRole,
  type WhitelistEntryInput,
} from "../src/lib/whitelist.ts";
import {
  canIssuePunishment,
  classifyContent,
  moderationUserMessage,
} from "../src/lib/content-safety.ts";
import { parseGridCsv } from "../src/lib/grid-import.ts";

const entries: WhitelistEntryInput[] = [
  {
    community_id: "sunshine_garden",
    name: "张大爷",
    building: "1号楼",
    room: "101",
    phone_tail: "1234",
    role: "resident",
    invite_code: "",
  },
  {
    community_id: "sunshine_garden",
    name: "李阿姨",
    building: "2号楼",
    room: "201",
    phone_tail: "5678",
    role: "facilitator",
    invite_code: "KEYS-201",
  },
];

test("白名单至少两要素匹配：姓名 + 手机尾号 或 姓名 + 邀请码", () => {
  const byPhone = matchWhitelistEntry(entries, {
    community_id: "sunshine_garden",
    name: "张大爷",
    building: "1号楼",
    room: "101",
    phone_tail: "1234",
  });
  assert.equal(byPhone.matched, true);
  assert.ok(byPhone.factors >= 2);

  const byCode = matchWhitelistEntry(entries, {
    community_id: "sunshine_garden",
    name: "李阿姨",
    invite_code: "keys-201",
  });
  assert.equal(byCode.matched, true);

  // 只有姓名或只有手机尾号都不算命中
  assert.equal(matchWhitelistEntry(entries, { community_id: "sunshine_garden", name: "张大爷" }).matched, false);
  assert.equal(matchWhitelistEntry(entries, { community_id: "sunshine_garden", phone_tail: "1234" }).matched, false);
  // 手机尾号错误不命中，也不暴露哪个要素错误
  assert.equal(
    matchWhitelistEntry(entries, { community_id: "sunshine_garden", name: "张大爷", phone_tail: "0000" }).matched,
    false
  );
  // 非当前小区不命中
  assert.equal(
    matchWhitelistEntry(entries, {
      community_id: "xingfu_li",
      name: "张大爷",
      building: "1号楼",
      room: "101",
      phone_tail: "1234",
    }).matched,
    false
  );
});

test("白名单角色映射与尝试次数限制", () => {
  assert.equal(whitelistRoleToProfileRole("主持人"), "facilitator");
  assert.equal(whitelistRoleToProfileRole("物业"), "committee");
  assert.equal(whitelistRoleToProfileRole("居民"), "resident");
  assert.equal(isAttemptLimited(WHITELIST_MAX_ATTEMPTS), true);
  assert.equal(isAttemptLimited(WHITELIST_MAX_ATTEMPTS - 1), false);
});

test("内容安全分级：高危拒绝、中危待审、低危放行", () => {
  const high = classifyContent("加我微信约炮，上门服务");
  assert.equal(high.level, "high");
  assert.equal(high.category, "sexual");
  const fraud = classifyContent("刷单返利稳赚不赔，先转账解冻");
  assert.equal(fraud.level, "high");
  assert.equal(fraud.category, "fraud");
  const privacy = classifyContent("手机号：13800138000，身份证号：110101199001011234");
  assert.equal(privacy.level, "high");
  assert.equal(privacy.category, "privacy");
  const abuse = classifyContent("你就是个傻逼，滚蛋");
  assert.equal(abuse.level, "high");
  assert.equal(abuse.category, "abuse");

  const medium = classifyContent("加我微信私聊，有优惠券可以领");
  assert.equal(medium.level, "medium");
  const rumor = classifyContent("听说下周小区要停水了");
  assert.equal(rumor.level, "medium");

  const low = classifyContent("周末楼道清扫，大家有空可以一起参加");
  assert.equal(low.level, "low");
  assert.match(moderationUserMessage(high), /拦截并记录/);
  assert.match(moderationUserMessage(medium), /待审队列/);
});

test("处罚分级：永久封禁必须人工复核，AI 不能直接封号", () => {
  assert.equal(canIssuePunishment("warning", false).ok, true);
  assert.equal(canIssuePunishment("mute", false).ok, true);
  assert.equal(canIssuePunishment("remove_waiting", false).ok, true);
  assert.equal(canIssuePunishment("ban", false).ok, false);
  assert.equal(canIssuePunishment("ban", true).ok, true);
  assert.equal(canIssuePunishment("unknown", true).ok, false);
});

test("批量导入 CSV 兼容角色与邀请码列", () => {
  const result = parseGridCsv("楼栋,单元,房号,户主姓名,手机尾号,角色,邀请码\n3号楼,1,302,王阿姨,8899,居民,KEY-8899\n");
  assert.equal(result.errors.length, 0);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].phone_tail, "8899");
  assert.equal(result.rows[0].role, "居民");
  assert.equal(result.rows[0].invite_code, "KEY-8899");
});
