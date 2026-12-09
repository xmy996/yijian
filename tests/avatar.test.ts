import test from "node:test";
import assert from "node:assert/strict";
import {
  AVATAR_ACCESSORY_OPTIONS,
  AVATAR_BG_OPTIONS,
  AVATAR_EXPRESSION_OPTIONS,
  AVATAR_FACE_OPTIONS,
  AVATAR_HAIRSTYLE_OPTIONS,
  AVATAR_SKIN_OPTIONS,
  DEFAULT_AVATAR,
  avatarFromSeed,
  isValidAvatarInput,
  normalizeAvatar,
  resolveAvatar,
} from "../src/lib/avatar.ts";

const valid = {
  face: "round",
  hairstyle: "long",
  skin: "tan",
  expression: "happy",
  accessory: "glasses",
  bg: "teal",
} as const;

test("非法或残缺头像配置回落到默认值，不抛错", () => {
  assert.deepEqual(normalizeAvatar(null), DEFAULT_AVATAR);
  assert.deepEqual(
    normalizeAvatar({ face: "alien", hairstyle: "mohawk", skin: "blue", expression: "angry", accessory: "crown", bg: "black" }),
    DEFAULT_AVATAR
  );
  assert.equal(normalizeAvatar(valid).face, "round");
});

test("旧版 base/hair/bg 头像自动迁移到新结构，历史用户不丢形象", () => {
  const elder = normalizeAvatar({ base: "elder", hair: "gray", bg: "teal" });
  assert.equal(elder.hairstyle, "bun");
  assert.equal(elder.accessory, "reading_glasses");
  assert.equal(elder.bg, "teal");

  const worker = normalizeAvatar({ base: "worker", hair: "black", bg: "sky" });
  assert.equal(worker.accessory, "helmet");
  assert.equal(worker.face, "square");

  const committee = normalizeAvatar({ base: "committee", hair: "black", bg: "orange" });
  assert.equal(committee.accessory, "red_vest");
});

test("保存校验要求六个维度都是白名单枚举", () => {
  assert.equal(isValidAvatarInput(valid), true);
  assert.equal(isValidAvatarInput({ ...valid, accessory: "crown" }), false);
  assert.equal(isValidAvatarInput({ base: "elder", hair: "gray", bg: "teal" }), false);
  assert.equal(isValidAvatarInput({ ...valid, face: undefined }), false);
});

test("官方身份自动覆盖配饰，居民不能靠自选配饰冒充官方标识", () => {
  const resident = resolveAvatar(valid, "resident");
  assert.equal(resident.accessory, "glasses");
  assert.equal(resolveAvatar(valid, "committee").accessory, "red_vest");
  assert.equal(resolveAvatar(valid, "property_management").accessory, "helmet");
});

test("默认头像由 user id 稳定生成，所有维度都落在可选范围内", () => {
  const first = avatarFromSeed("user-123");
  const second = avatarFromSeed("user-123");
  assert.deepEqual(first, second);

  const faces = AVATAR_FACE_OPTIONS.map((item) => item.value as string);
  const hairs = AVATAR_HAIRSTYLE_OPTIONS.map((item) => item.value as string);
  const skins = AVATAR_SKIN_OPTIONS.map((item) => item.value as string);
  const expressions = AVATAR_EXPRESSION_OPTIONS.map((item) => item.value as string);
  const accessories = AVATAR_ACCESSORY_OPTIONS.map((item) => item.value as string);
  const bgs = AVATAR_BG_OPTIONS.map((item) => item.value as string);

  assert.equal(faces.includes(first.face), true);
  assert.equal(hairs.includes(first.hairstyle), true);
  assert.equal(skins.includes(first.skin), true);
  assert.equal(expressions.includes(first.expression), true);
  assert.equal(accessories.includes(first.accessory), true);
  assert.equal(bgs.includes(first.bg), true);
});

test("捏脸维度数量满足产品要求：脸型 3 / 发型 5 / 肤色 4 / 表情 3 / 配饰 5", () => {
  assert.equal(AVATAR_FACE_OPTIONS.length, 3);
  assert.equal(AVATAR_HAIRSTYLE_OPTIONS.length, 5);
  assert.equal(AVATAR_SKIN_OPTIONS.length, 4);
  assert.equal(AVATAR_EXPRESSION_OPTIONS.length, 3);
  assert.equal(AVATAR_ACCESSORY_OPTIONS.length, 5);
});
