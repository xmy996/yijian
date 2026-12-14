import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { addProcurementSupport, listProcurementQuotes } from "@/lib/server/procurement-store";

/** 居民对某家报价表态支持；只计人数，不改变票数，也不代表最终中标 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; quoteId: string }> }
) {
  const { id, quoteId } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  const quotes = await listProcurementQuotes(admin, quoteId);
  // 报价必须属于本议题的某个需求，防止跨议题刷支持
  const owner = quotes[0];
  if (owner) {
    const { data: requestRow } = await admin
      .from("audit_logs")
      .select("target_id")
      .eq("id", owner.request_id)
      .maybeSingle();
    if ((requestRow?.target_id as string | undefined) !== id) {
      return NextResponse.json({ error: "QUOTE_NOT_IN_ISSUE" }, { status: 400 });
    }
  }
  const result = await addProcurementSupport(admin, {
    issueId: id,
    actorId: context.userId,
    quoteId,
  });
  return NextResponse.json({
    ...result,
    message: result.created ? "已记录你的支持；这只是意向，不是中标结果。" : "你已经支持过这家报价。",
  });
}
