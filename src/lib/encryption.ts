import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * 服务端字段级加密：AES-256-GCM。
 * 仅用于加密 community_model_configs 中的 API Key，绝不下发前端。
 * 密钥来自环境变量 ENCRYPTION_KEY（64 个十六进制字符 = 32 字节）。
 * 生成方式：openssl rand -hex 32
 */

const ENC_ALGO = "aes-256-gcm";
const IV_BYTES = 12; // GCM 推荐 IV 长度
const TAG_BYTES = 16;

function getEncryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw) {
    throw new Error("缺少 ENCRYPTION_KEY 环境变量（64 位十六进制，用 openssl rand -hex 32 生成）");
  }
  const cleaned = raw.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(cleaned)) {
    throw new Error("ENCRYPTION_KEY 必须是 64 位十六进制字符串（32 字节）");
  }
  return Buffer.from(cleaned, "hex");
}

/** 密文格式：base64(iv):base64(authTag):base64(ciphertext) */
export function encrypt(plaintext: string): string {
  if (!plaintext) return "";
  const key = getEncryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ENC_ALGO, key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${authTag.toString("base64")}:${ciphertext.toString("base64")}`;
}

export function decrypt(ciphertext: string): string {
  if (!ciphertext) return "";
  const parts = ciphertext.split(":");
  if (parts.length !== 3) {
    throw new Error("密文格式损坏");
  }
  const key = getEncryptionKey();
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = createDecipheriv(ENC_ALGO, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/**
 * 生成可安全展示的密钥掩码：前 4 位 + … + 后 4 位。
 * 短密钥直接返回 ****，避免泄漏。
 * 纯函数，不读环境变量，可单测。
 */
export function maskKey(plaintext: string | null | undefined): string {
  if (!plaintext) return "";
  const text = String(plaintext);
  if (text.length <= 8) return "****";
  return `${text.slice(0, 4)}…${text.slice(-4)}`;
}

/** 判断字符串是否看起来是掩码形态而非真实密钥（防止把掩码当真实 key 存回去） */
export function looksMasked(value: string | null | undefined): boolean {
  if (!value) return false;
  return /…|\.\.\./.test(value) || /^\*+$/.test(value);
}
