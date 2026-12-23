import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { loadOverdueTasks } from "@/lib/server/fidelity-store";
import { generateFidelityNudge } from "@/lib/server/fidelity-nudge";
import { overdueLevel, overdueLabel } from "@/lib/fidelity-ledger";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  if (!access.communityId) {
    return NextResponse.json({ overdue: [], needs_community: true });
  }
  const communityId = access.communityId;
  // 切换小区但尚未通过大群审批：不返回该小区履约台账
  const membership = await getCommunityMembership(admin, user.id, communityId);
  if (membership !== "joined") {
    return NextResponse.json({ overdue: [], needs_community: true, membership });
  }

  const { overdue } = await loadOverdueTasks(admin, communityId);
  // 履约催办话术：LLM 优先（走当前社区 BYOK / 平台默认），失败回落规则模板并明确来源
  const decorated = await Promise.all(
    overdue.slice(0, 10).map(async (row) => {
      const nudge = await generateFidelityNudge(admin, {
        communityId,
        issueId: row.issue_id,
        issueTitle: row.issue_title,
        description: row.description,
        daysOverdue: row.days_overdue,
        assigneeLabel: row.assignee_label,
      });
      return {
        ...row,
        level: overdueLevel(row.days_overdue),
        label: overdueLabel(overdueLevel(row.days_overdue)),
        nudge_draft: nudge.text,
        nudge_source: nudge.source,
        nudge_provider: nudge.provider,
        nudge_notice: nudge.notice,
      };
    })
  );
  return NextResponse.json({ overdue: decorated });
}
