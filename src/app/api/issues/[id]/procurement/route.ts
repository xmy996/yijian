import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  createProcurementRequest,
  listProcurementQuotes,
  listProcurementRequests,
  listProcurementSupports,
} from "@/lib/server/procurement-store";
import { canUseProcurement, normalizeProcurementRequest } from "@/lib/procurement";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  const requests = await listProcurementRequests(admin, id);
  const supports = await listProcurementSupports(admin, id);
  const withQuotes = await Promise.all(
    requests.map(async (request) => ({
      ...request,
      quotes: await listProcurementQuotes(admin, request.id),
    }))
  );
  return NextResponse.json({
    enabled: canUseProcurement(context.issue.template_type),
    is_host: context.isHost,
    requests: withQuotes,
    supports,
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isHost) {
    return NextResponse.json({ error: "HOST_ONLY", message: "只有主持人可以发布需求说明书。" }, { status: 403 });
  }
  if (!canUseProcurement(context.issue.template_type)) {
    return NextResponse.json(
      { error: "PROCUREMENT_NOT_ALLOWED", message: "阳光采买仅适用于公共维修 / 公共资金类议题。" },
      { status: 400 }
    );
  }

  let body: { title?: unknown; scope?: unknown; budget?: unknown; deadline?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const normalized = normalizeProcurementRequest(body);
  if (!normalized.ok || !normalized.value) {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: normalized.errors.join("；") },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const created = await createProcurementRequest(admin, {
    issueId: id,
    actorId: context.userId,
    communityId: context.communityId,
    ...normalized.value,
  });

  await admin.from("room_messages").insert({
    issue_id: id,
    sender_id: context.userId,
    message_type: "system",
    body: `【阳光采买】《${created.title}》需求说明书已发布，预算 ¥${created.budget.toLocaleString(
      "zh-CN"
    )}。供应商可通过专属链接填报，居民可在报价对比卡查看。`,
    payload: {
      kind: "procurement_request",
      host_ai: false,
      author_name: "主持人",
      request: {
        id: created.id,
        title: created.title,
        scope: created.scope,
        budget: created.budget,
        deadline: created.deadline,
      },
    },
  });

  return NextResponse.json({ request: created, token: created.id }, { status: 201 });
}
