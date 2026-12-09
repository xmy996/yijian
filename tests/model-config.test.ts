import test from "node:test";
import assert from "node:assert/strict";
import { encrypt, decrypt, maskKey, looksMasked } from "../src/lib/encryption.ts";
import { buildConfigPatch } from "../src/lib/model-config-pure.ts";

// 测试用 64 位十六进制密钥（32 字节），仅本测试进程生效，node --test 每文件独立进程，不污染其它用例
process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

test("encryption: encrypt/decrypt round-trip 还原明文", () => {
  const plain = "sk-test-secret-key-12345";
  const ct = encrypt(plain);
  assert.notEqual(ct, plain);
  assert.equal(ct.split(":").length, 3); // iv:tag:ciphertext
  assert.equal(decrypt(ct), plain);
});

test("encryption: 同一明文两次加密密文不同（随机 IV）", () => {
  const a = encrypt("hello");
  const b = encrypt("hello");
  assert.notEqual(a, b);
  assert.equal(decrypt(a), "hello");
  assert.equal(decrypt(b), "hello");
});

test("encryption: 用错误密钥解密抛错（GCM 认证失败）", () => {
  const ct = encrypt("secret");
  const saved = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
  assert.throws(() => decrypt(ct));
  if (saved) process.env.ENCRYPTION_KEY = saved;
});

test("encryption: 空串加解密都是空串", () => {
  assert.equal(encrypt(""), "");
  assert.equal(decrypt(""), "");
});

test("encryption: 密文格式损坏抛错", () => {
  assert.throws(() => decrypt("not-a-valid-ciphertext"), /密文格式损坏/);
});

test("maskKey: 正常密钥显示前4…后4", () => {
  assert.equal(maskKey("sk-abcdef123456"), "sk-a…3456");
});

test("maskKey: 长度≤8 只显示 ****，避免泄漏", () => {
  assert.equal(maskKey("short"), "****");
});

test("maskKey: 空/undefined/null 返回空串", () => {
  assert.equal(maskKey(""), "");
  assert.equal(maskKey(undefined), "");
  assert.equal(maskKey(null), "");
});

test("looksMasked: 识别 … 掩码", () => {
  assert.equal(looksMasked("sk-a…3456"), true);
});

test("looksMasked: 识别 ... 掩码", () => {
  assert.equal(looksMasked("sk...abcd"), true);
});

test("looksMasked: 识别全星号", () => {
  assert.equal(looksMasked("****"), true);
  assert.equal(looksMasked("***"), true);
});

test("looksMasked: 真实密钥/空值不是掩码", () => {
  assert.equal(looksMasked("sk-real-key-12345"), false);
  assert.equal(looksMasked(""), false);
  assert.equal(looksMasked(null), false);
});

test("buildConfigPatch: 空值/纯空白不进补丁（不覆盖旧值）", () => {
  const patch = buildConfigPatch({
    llm_base_url: "",
    llm_api_key: "   ",
    llm_model: "deepseek-chat",
  });
  assert.deepEqual(patch, { llm_model: "deepseek-chat" });
});

test("buildConfigPatch: 掩码形态的 key 被拒绝（防回显覆盖成无效密钥）", () => {
  const patch = buildConfigPatch({
    llm_api_key: "sk-a…3456",
    embedding_api_key: "****",
    llm_model: "gpt-4o-mini",
  });
  assert.deepEqual(patch, { llm_model: "gpt-4o-mini" });
  assert.equal("llm_api_key" in patch, false);
  assert.equal("embedding_api_key" in patch, false);
});

test("buildConfigPatch: 正常值全部进入补丁", () => {
  const patch = buildConfigPatch({
    llm_base_url: "https://api.deepseek.com/v1",
    llm_api_key: "sk-new-real-key",
    llm_model: "deepseek-chat",
    embedding_base_url: "https://api.deepseek.com/v1",
    embedding_api_key: "sk-embed-real",
    embedding_model: "bge-m3",
  });
  assert.deepEqual(patch, {
    llm_base_url: "https://api.deepseek.com/v1",
    llm_api_key: "sk-new-real-key",
    llm_model: "deepseek-chat",
    embedding_base_url: "https://api.deepseek.com/v1",
    embedding_api_key: "sk-embed-real",
    embedding_model: "bge-m3",
  });
});

test("buildConfigPatch: 首尾空白被 trim 后入库", () => {
  const patch = buildConfigPatch({ llm_model: "  deepseek-chat  " });
  assert.deepEqual(patch, { llm_model: "deepseek-chat" });
});

test("缺少 ENCRYPTION_KEY 时 encrypt 抛错", () => {
  const saved = process.env.ENCRYPTION_KEY;
  delete process.env.ENCRYPTION_KEY;
  assert.throws(() => encrypt("x"), /缺少 ENCRYPTION_KEY/);
  if (saved) process.env.ENCRYPTION_KEY = saved;
});

test("非法 ENCRYPTION_KEY（非 64 hex）抛错", () => {
  const saved = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = "tooshort";
  assert.throws(() => encrypt("x"), /64 位十六进制/);
  if (saved) process.env.ENCRYPTION_KEY = saved;
});
