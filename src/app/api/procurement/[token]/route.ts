import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  addProcurementQuote,
  getProcurementRequest,
  listProcurementQuotes,
  listProcurementSupports,
} from "@/lib/server/procurement-store";
import { compareCardText, normalizeProcurementQuote, supportLabels } from "@/lib/procurement";

/** 供应商免注册填报：凭链接 token 访问，只看到需求说明书与已收到的报价，不接触居民数据 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  const found = await getProcurementRequest(admin, token);
  if (!found) return NextResponse.json({ error: "NOT_FOUND", message: "链接无效或已过期。" }, { status: 404 });
  const quotes = await listProcurementQuotes(admin, token);
  return NextResponse.json({ request: found.request, quote_count: quotes.length });
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  const found = await getProcurementRequest(admin, token);
  if (!found) return NextResponse.json({ error: "NOT_FOUND", message: "链接无效或已过期。" }, { status: 404 });
  if (found.request.deadline) {
    const deadline = new Date(found.request.deadline);
    if (!Number.isNaN(deadline.getTime()) && deadline.getTime() < Date.now()) {
      return NextResponse.json(
        { error: "DEADLINE_PASSED", message: "该需求已过报价截止时间，暂不接受新报价。" },
        { status: 400 }
      );
    }
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const normalized = normalizeProcurementQuote(body);
  if (!normalized.ok || !normalized.value) {
    return NextResponse.json(
      { error: "INVALID_QUOTE", message: normalized.errors.join("；") },
      { status: 400 }
    );
  }

  const quote = await addProcurementQuote(admin, {
    requestId: token,
    issueId: found.request.issue_id,
    communityId: found.communityId,
    quote: normalized.value,
  });

  // 刷新公屏报价对比卡：只公开资质、报价、工期与居民支持数，不评优劣
  const quotes = await listProcurementQuotes(admin, token);
  const supports = await listProcurementSupports(admin, found.request.issue_id);
  const supportMap = new Map<string, number>();
  for (const row of supports) {
    supportMap.set(row.quote_id, (supportMap.get(row.quote_id) ?? 0) + 1);
  }
  const labelled = supportLabels(
    quotes,
    [...supportMap.entries()].map(([quote_id, count]) => ({ quote_id, count }))
  );
  const bodyText = compareCardText(found.request, quotes);
  const { data: existing } = await admin
    .from("room_messages")
    .select("id")
    .eq("issue_id", found.request.issue_id)
    .contains("payload", { kind: "procurement_compare", request_id: token })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const payload = {
    kind: "procurement_compare",
    host_ai: false,
    author_name: "小议",
    request_id: token,
    request: found.request,
    quotes: labelled,
  };
  if (existing) {
    await admin.from("room_messages").update({ body: bodyText, payload }).eq("id", existing.id);
  } else {
    await admin.from("room_messages").insert({
      issue_id: found.request.issue_id,
      sender_id: null,
      message_type: "system",
      body: bodyText,
      payload,
    });
  }

  return NextResponse.json({ quote, quotes: labelled }, { status: 201 });
}
