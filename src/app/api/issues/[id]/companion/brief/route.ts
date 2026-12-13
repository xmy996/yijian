import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { buildCompanionBriefs } from "@/lib/companion-advisor";

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").slice(0, 8);
}

/**
 * “议小伴”的跨议题记忆简报：
 * 只读取当前用户自己的画像、参与过的议题与自己做过的让步，不泄露他人隐私。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }

  const admin = createAdminClient();
  const [{ data: issueRow }, { data: profileRow }, { data: memberRows }, { data: tradeRows }] =
    await Promise.all([
      admin.from("issues").select("id, title, template_type").eq("id", id).maybeSingle(),
      admin
        .from("negotiation_profiles")
        .select("value_tags, concern_domains")
        .eq("user_id", context.userId)
        .maybeSingle(),
      admin
        .from("issue_members")
        .select("issue_id")
        .eq("user_id", context.userId)
        .neq("issue_id", id)
        .limit(30),
      admin
        .from("trade_records")
        .select("issue_id, concession, exchange, created_at")
        .eq("from_user", context.userId)
        .order("created_at", { ascending: false })
        .limit(3),
    ]);

  const historyIds = (memberRows ?? [])
    .map((row) => row.issue_id as string)
    .filter((value): value is string => Boolean(value) && value !== id);

  let history: Array<{
    id: string;
    title: string;
    template_type: string | null;
    current_stage: string | null;
    updated_at: string | null;
  }> = [];

  if (historyIds.length > 0) {
    const { data } = await admin
      .from("issues")
      .select("id, title, template_type, current_stage, updated_at")
      .in("id", historyIds)
      .order("updated_at", { ascending: false })
      .limit(20);
    history = (data ?? []) as typeof history;
  }

  const briefs = buildCompanionBriefs({
    current: {
      id,
      title: (issueRow?.title as string | undefined) ?? "本议题",
      template_type: (issueRow?.template_type as string | undefined) ?? null,
    },
    concern_domains: stringList(profileRow?.concern_domains),
    value_tags: stringList(profileRow?.value_tags),
    history,
    concessions: (tradeRows ?? []).map((row) => ({
      issue_id: row.issue_id as string,
      concession: (row.concession as string | null) ?? "",
      exchange: (row.exchange as string | null) ?? null,
      created_at: (row.created_at as string | null) ?? null,
    })).filter((item) => item.concession),
  });

  return NextResponse.json({ briefs });
}
