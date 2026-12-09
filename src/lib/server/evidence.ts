import type { createAdminClient } from "@/lib/supabase/admin";
import {
  computeEvidence,
  EVIDENCE_ALGORITHM,
  verifyEvidenceHash,
  type EvidenceInfo,
  type EvidenceScope,
} from "@/lib/evidence";

type Admin = ReturnType<typeof createAdminClient>;

export const EVIDENCE_ACTION = "evidence_fingerprint";

interface StoredEvidence {
  hash: string;
  at: string;
  actor_id: string;
  scope: EvidenceScope;
}

function readMetadata(metadata: unknown): Record<string, unknown> {
  return metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {};
}

/** 读取某议题某类文件最近一次指纹（不新增表，复用 audit_logs） */
export async function latestEvidence(
  admin: Admin,
  issueId: string,
  scope: EvidenceScope
): Promise<StoredEvidence | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("actor_id, created_at, metadata")
    .eq("action", EVIDENCE_ACTION)
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .order("created_at", { ascending: false })
    .limit(30);
  for (const row of data ?? []) {
    const metadata = readMetadata(row.metadata);
    if (metadata.scope !== scope) continue;
    return {
      hash: typeof metadata.hash === "string" ? metadata.hash : "",
      at: typeof metadata.at === "string" ? metadata.at : (row.created_at as string),
      actor_id: (row.actor_id as string | null) ?? "",
      scope,
    };
  }
  return null;
}

/** 写入一条证据指纹：操作者 + 时间 + 核心数据 → SHA-256，存入 audit_logs */
export async function recordEvidence(
  admin: Admin,
  params: {
    issueId: string;
    scope: EvidenceScope;
    actorId: string;
    core: unknown;
    at?: string;
  }
): Promise<EvidenceInfo> {
  const at = params.at ?? new Date().toISOString();
  const { hash } = await computeEvidence({
    scope: params.scope,
    subject_id: params.issueId,
    actor_id: params.actorId,
    at,
    data: normalizeCore(params.core),
  });
  await admin.from("audit_logs").insert({
    actor_id: params.actorId,
    action: EVIDENCE_ACTION,
    target_type: "issue",
    target_id: params.issueId,
    metadata: {
      scope: params.scope,
      algorithm: EVIDENCE_ALGORITHM,
      hash,
      at,
      subject_id: params.issueId,
      core: normalizeCore(params.core),
    },
  });
  return {
    scope: params.scope,
    algorithm: EVIDENCE_ALGORITHM,
    hash,
    at,
    actor_id: params.actorId,
    verified: true,
  };
}

/**
 * 首次查看时固化指纹；之后每次查看都用“当前核心数据”重算并比对。
 * verified=false 说明核心数据在固化后被改动过。
 */
export async function ensureEvidence(
  admin: Admin,
  params: { issueId: string; scope: EvidenceScope; actorId: string; core: unknown }
): Promise<EvidenceInfo> {
  const core = normalizeCore(params.core);
  const existing = await latestEvidence(admin, params.issueId, params.scope);
  if (!existing || !existing.hash) {
    return recordEvidence(admin, { ...params, core });
  }
  const { hash: currentHash } = await computeEvidence({
    scope: params.scope,
    subject_id: params.issueId,
    actor_id: existing.actor_id,
    at: existing.at,
    data: core,
  });
  return {
    scope: params.scope,
    algorithm: EVIDENCE_ALGORITHM,
    hash: existing.hash,
    at: existing.at,
    actor_id: existing.actor_id,
    verified: verifyEvidenceHash(existing.hash, currentHash),
  };
}

function normalizeCore(core: unknown): unknown {
  if (core === undefined) return null;
  return core;
}
