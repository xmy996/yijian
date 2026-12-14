import type { createAdminClient } from "@/lib/supabase/admin";
import type { ProcurementQuote, ProcurementRequest } from "@/lib/procurement";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 不新增表：采买需求、报价、居民支持全部落在 audit_logs。
 * - procurement_request：metadata 存需求说明书；audit 行 id 即供应商临时填报 token
 * - procurement_quote：metadata 存报价；request_id 关联
 * - procurement_support：metadata.quote_id；同一人对同一报价只计一次
 */
export const PROCUREMENT_REQUEST_ACTION = "procurement_request";
export const PROCUREMENT_QUOTE_ACTION = "procurement_quote";
export const PROCUREMENT_SUPPORT_ACTION = "procurement_support";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function createProcurementRequest(
  admin: Admin,
  input: {
    issueId: string;
    actorId: string;
    communityId: string;
    title: string;
    scope: string;
    budget: number;
    deadline: string | null;
  }
): Promise<ProcurementRequest> {
  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: input.actorId,
      action: PROCUREMENT_REQUEST_ACTION,
      target_type: "issue",
      target_id: input.issueId,
      metadata: {
        community_id: input.communityId,
        title: input.title,
        scope: input.scope,
        budget: input.budget,
        deadline: input.deadline,
      },
    })
    .select("id, created_at")
    .single();
  if (error) throw error;
  return {
    id: data.id as string,
    issue_id: input.issueId,
    title: input.title,
    scope: input.scope,
    budget: input.budget,
    deadline: input.deadline,
    created_at: data.created_at as string,
  };
}

export async function listProcurementRequests(admin: Admin, issueId: string): Promise<ProcurementRequest[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", PROCUREMENT_REQUEST_ACTION)
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((row) => {
    const metadata = record(row.metadata);
    return {
      id: row.id as string,
      issue_id: issueId,
      title: typeof metadata.title === "string" ? metadata.title : "采买需求",
      scope: typeof metadata.scope === "string" ? metadata.scope : "",
      budget: typeof metadata.budget === "number" ? metadata.budget : 0,
      deadline: typeof metadata.deadline === "string" ? metadata.deadline : null,
      created_at: row.created_at as string,
    };
  });
}

/** 供应商凭链接进来：token 就是需求记录 id，不暴露议题内其他数据 */
export async function getProcurementRequest(
  admin: Admin,
  token: string
): Promise<{ request: ProcurementRequest; communityId: string } | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("id, target_id, metadata, created_at")
    .eq("action", PROCUREMENT_REQUEST_ACTION)
    .eq("id", token)
    .maybeSingle();
  if (!data) return null;
  const metadata = record(data.metadata);
  return {
    request: {
      id: data.id as string,
      issue_id: data.target_id as string,
      title: typeof metadata.title === "string" ? metadata.title : "采买需求",
      scope: typeof metadata.scope === "string" ? metadata.scope : "",
      budget: typeof metadata.budget === "number" ? metadata.budget : 0,
      deadline: typeof metadata.deadline === "string" ? metadata.deadline : null,
      created_at: data.created_at as string,
    },
    communityId: typeof metadata.community_id === "string" ? metadata.community_id : "",
  };
}

export async function addProcurementQuote(
  admin: Admin,
  input: {
    requestId: string;
    issueId: string;
    communityId: string;
    quote: Omit<ProcurementQuote, "id" | "request_id" | "created_at">;
  }
): Promise<ProcurementQuote> {
  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: null,
      action: PROCUREMENT_QUOTE_ACTION,
      target_type: "procurement_request",
      target_id: input.requestId,
      metadata: {
        community_id: input.communityId,
        issue_id: input.issueId,
        ...input.quote,
      },
    })
    .select("id, created_at")
    .single();
  if (error) throw error;
  return {
    id: data.id as string,
    request_id: input.requestId,
    created_at: data.created_at as string,
    ...input.quote,
  };
}

export async function listProcurementQuotes(admin: Admin, requestId: string): Promise<ProcurementQuote[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", PROCUREMENT_QUOTE_ACTION)
    .eq("target_id", requestId)
    .order("created_at", { ascending: true });
  return (data ?? []).map((row) => {
    const metadata = record(row.metadata);
    return {
      id: row.id as string,
      request_id: requestId,
      vendor_name: typeof metadata.vendor_name === "string" ? metadata.vendor_name : "供应商",
      contact: typeof metadata.contact === "string" ? metadata.contact : null,
      amount: typeof metadata.amount === "number" ? metadata.amount : 0,
      duration_days: typeof metadata.duration_days === "number" ? metadata.duration_days : 0,
      qualifications: typeof metadata.qualifications === "string" ? metadata.qualifications : null,
      note: typeof metadata.note === "string" ? metadata.note : null,
      created_at: row.created_at as string,
    };
  });
}

export async function addProcurementSupport(
  admin: Admin,
  input: { issueId: string; actorId: string; quoteId: string }
): Promise<{ created: boolean; count: number }> {
  const { data: existing } = await admin
    .from("audit_logs")
    .select("id")
    .eq("action", PROCUREMENT_SUPPORT_ACTION)
    .eq("actor_id", input.actorId)
    .eq("target_id", input.quoteId)
    .limit(1)
    .maybeSingle();
  if (!existing) {
    await admin.from("audit_logs").insert({
      actor_id: input.actorId,
      action: PROCUREMENT_SUPPORT_ACTION,
      target_type: "procurement_quote",
      target_id: input.quoteId,
      metadata: { issue_id: input.issueId },
    });
  }
  const { count } = await admin
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("action", PROCUREMENT_SUPPORT_ACTION)
    .eq("target_id", input.quoteId);
  return { created: !existing, count: count ?? 0 };
}

export async function listProcurementSupports(
  admin: Admin,
  issueId: string
): Promise<Array<{ quote_id: string; user_id: string }>> {
  const { data } = await admin
    .from("audit_logs")
    .select("actor_id, target_id")
    .eq("action", PROCUREMENT_SUPPORT_ACTION)
    .contains("metadata", { issue_id: issueId });
  return (data ?? []).map((row) => ({ quote_id: row.target_id as string, user_id: row.actor_id as string }));
}
