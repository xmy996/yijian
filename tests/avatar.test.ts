import test from "node:test";
import assert from "node:assert/strict";
import {
  AVATAR_BG_OPTIONS,
  AVATAR_EXPRESSION_OPTIONS,
  AVATAR_EYEWEAR_OPTIONS,
  AVATAR_FACE_OPTIONS,
  AVATAR_FACIAL_HAIR_OPTIONS,
  AVATAR_HAIRSTYLE_OPTIONS,
  AVATAR_HEADWEAR_OPTIONS,
  AVATAR_OUTFIT_OPTIONS,
  AVATAR_PROP_OPTIONS,
  AVATAR_SKIN_OPTIONS,
  AVATAR_WORN_OPTIONS,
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
  eyewear: "glasses",
  facial_hair: "none",
  outfit: "tshirt",
  headwear: "none",
  prop: "none",
  worn: "none",
  bg: "teal",
} as const;

test("非法或残缺头像配置回落到默认值，不抛错", () => {
  assert.deepEqual(normalizeAvatar(null), DEFAULT_AVATAR);
  assert.deepEqual(
    normalizeAvatar({
      face: "alien",
      hairstyle: "mohawk",
      skin: "blue",
      expression: "angry",
      eyewear: "crown",
      facial_hair: "beard9",
      outfit: "armor",
      headwear: "crown",
      prop: "sword",
      worn: "cape",
      bg: "black",
    }),
    DEFAULT_AVATAR
  );
  assert.equal(normalizeAvatar(valid).face, "round");
});

test("旧版 base/hair/bg 头像自动迁移，历史用户不丢形象", () => {
  const elder = normalizeAvatar({ base: "elder", hair: "gray", bg: "teal" });
  assert.equal(elder.hairstyle, "bun");
  assert.equal(elder.eyewear, "reading_glasses");
  assert.equal(elder.outfit, "taichi");
  assert.equal(elder.bg, "teal");

  const worker = normalizeAvatar({ base: "worker", hair: "black", bg: "sky" });
  assert.equal(worker.headwear, "helmet");
  assert.equal(worker.face, "square");

  const committee = normalizeAvatar({ base: "committee", hair: "black", bg: "orange" });
  assert.equal(committee.outfit, "red_vest");
  assert.equal(committee.worn, "armband");
});

test("第一代 accessory 头像迁移到 2.0 维度", () => {
  const migrated = normalizeAvatar({
    face: "round",
    hairstyle: "short",
    skin: "wheat",
    expression: "neutral",
    accessory: "red_vest",
    bg: "orange",
  });
  assert.equal(migrated.outfit, "red_vest");
  assert.equal(migrated.worn, "armband");

  const helmet = normalizeAvatar({ face: "square", hairstyle: "short", skin: "tan", expression: "serious", accessory: "helmet", bg: "sky" });
  assert.equal(helmet.headwear, "helmet");
});

test("保存校验要求十一个维度都是白名单枚举", () => {
  assert.equal(isValidAvatarInput(valid), true);
  assert.equal(isValidAvatarInput({ ...valid, outfit: "armor" }), false);
  assert.equal(isValidAvatarInput({ ...valid, prop: "sword" }), false);
  assert.equal(isValidAvatarInput({ base: "elder", hair: "gray", bg: "teal" }), false);
  assert.equal(isValidAvatarInput({ ...valid, face: undefined }), false);
});

test("官方身份自动覆盖服装与标识，居民不能冒充", () => {
  const resident = resolveAvatar(valid, "resident");
  assert.equal(resident.eyewear, "glasses");
  assert.equal(resident.outfit, "tshirt");

  const committee = resolveAvatar(valid, "committee");
  assert.equal(committee.outfit, "red_vest");
  assert.equal(committee.worn, "armband");

  const property = resolveAvatar(valid, "property_management");
  assert.equal(property.outfit, "security");
  assert.equal(property.headwear, "helmet");
});

test("默认头像由 user id 稳定生成，所有维度都落在可选范围内", () => {
  const first = avatarFromSeed("user-123");
  const second = avatarFromSeed("user-123");
  assert.deepEqual(first, second);

  const pools: Array<[string, readonly string[], string]> = [
    ["face", AVATAR_FACE_OPTIONS.map((item) => item.value), first.face],
    ["hairstyle", AVATAR_HAIRSTYLE_OPTIONS.map((item) => item.value), first.hairstyle],
    ["skin", AVATAR_SKIN_OPTIONS.map((item) => item.value), first.skin],
    ["expression", AVATAR_EXPRESSION_OPTIONS.map((item) => item.value), first.expression],
    ["eyewear", AVATAR_EYEWEAR_OPTIONS.map((item) => item.value), first.eyewear],
    ["facial_hair", AVATAR_FACIAL_HAIR_OPTIONS.map((item) => item.value), first.facial_hair],
    ["outfit", AVATAR_OUTFIT_OPTIONS.map((item) => item.value), first.outfit],
    ["headwear", AVATAR_HEADWEAR_OPTIONS.map((item) => item.value), first.headwear],
    ["prop", AVATAR_PROP_OPTIONS.map((item) => item.value), first.prop],
    ["worn", AVATAR_WORN_OPTIONS.map((item) => item.value), first.worn],
    ["bg", AVATAR_BG_OPTIONS.map((item) => item.value), first.bg],
  ];
  for (const [field, pool, value] of pools) {
    assert.ok((pool as string[]).includes(value), `${field} 取值应在可选范围内`);
  }
});

test("捏脸配件库满足第三十七阶段要求：脸型3/发型7/肤色4/眼型3/眼镜5/胡须3/服装6/头饰3/道具5/佩戴物4/背景8", () => {
  assert.equal(AVATAR_FACE_OPTIONS.length, 3);
  assert.equal(AVATAR_HAIRSTYLE_OPTIONS.length, 7);
  assert.equal(AVATAR_SKIN_OPTIONS.length, 4);
  assert.equal(AVATAR_EXPRESSION_OPTIONS.length, 3);
  assert.equal(AVATAR_EYEWEAR_OPTIONS.length, 5);
  assert.equal(AVATAR_FACIAL_HAIR_OPTIONS.length, 3);
  assert.equal(AVATAR_OUTFIT_OPTIONS.length, 6);
  assert.equal(AVATAR_HEADWEAR_OPTIONS.length, 3);
  assert.equal(AVATAR_PROP_OPTIONS.length, 5);
  assert.equal(AVATAR_WORN_OPTIONS.length, 4);
  assert.equal(AVATAR_BG_OPTIONS.length, 8);
});
