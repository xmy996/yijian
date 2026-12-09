/**
 * 证据链指纹（纯函数）：
 * 对“操作者 + 时间 + 核心数据”做规范化序列化后计算 SHA-256，
 * 用于谈拢卡 / 红头纪要 / 社区公约 / 异议复议等法律级文件的防篡改校验。
 */

export type EvidenceScope = "minutes" | "covenant" | "consensus_card" | "dissent_memo";

export const EVIDENCE_ALGORITHM = "SHA-256" as const;

export interface EvidenceCore {
  scope: EvidenceScope;
  subject_id: string;
  actor_id: string;
  at: string;
  data: unknown;
}

export interface EvidenceInfo {
  scope: EvidenceScope;
  algorithm: typeof EVIDENCE_ALGORITHM;
  hash: string;
  at: string;
  actor_id: string;
  verified: boolean;
}

/** 稳定序列化：对象键递归排序，保证同一份数据在任何机器上得到相同字符串 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      output[key] = sortValue(source[key]);
    }
    return output;
  }
  return value ?? null;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest(EVIDENCE_ALGORITHM, encoder.encode(input));
  return toHex(digest);
}

/** 计算证据指纹（返回哈希与参与计算的规范文本，便于审计复核） */
export async function computeEvidence(input: EvidenceCore): Promise<{ hash: string; canonical: string }> {
  const canonical = canonicalJson({
    scope: input.scope,
    subject_id: input.subject_id,
    actor_id: input.actor_id,
    at: input.at,
    data: input.data,
  });
  return { hash: await sha256Hex(canonical), canonical };
}

/** 校验：用“当前数据”重算的哈希必须与入库哈希完全一致 */
export function verifyEvidenceHash(storedHash: string, currentHash: string): boolean {
  return Boolean(storedHash) && storedHash === currentHash;
}

export function shortHash(hash: string, length = 16): string {
  if (!hash) return "";
  return hash.length <= length ? hash : `${hash.slice(0, length)}…`;
}

export function formatEvidenceTime(value: string): string {
  try {
    return new Date(value).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return value;
  }
}
