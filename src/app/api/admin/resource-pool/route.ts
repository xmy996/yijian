import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { getIssueBudgets, getCommunityPool, setCommunityPool } from "@/lib/server/resource-store";
import {
  getIssueCommunityMap,
  getUserCommunity,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { computePoolUsage, type PoolIssue } from "@/lib/resource-pool";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null } as const;
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) return { user: null } as const;
  return { user, admin } as const;
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.user) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  const { admin, user } = auth;

  const communityId = await getUserCommunity(admin, user.id);
  const [{ data: issueRows }, pool] = await Promise.all([
    admin.from("issues").select("id, title, current_stage, closure_type"),
    getCommunityPool(admin, communityId),
  ]);

  const rows = issueRows ?? [];
  const communityMap = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  const budgets = await getIssueBudgets(admin, rows.map((row) => row.id as string));

  const issues: PoolIssue[] = rows
    .filter((row) => resolveIssueCommunity(row.id as string, communityMap) === communityId)
    .map((row) => ({
      id: row.id as string,
      title: row.title as string,
      current_stage: row.current_stage as string,
      closure_type: (row.closure_type as string | null) ?? null,
      budget: budgets.get(row.id as string) ?? 0,
    }));

  return NextResponse.json({
    community_id: communityId,
    community_name: communityName(communityId),
    pool,
    usage: computePoolUsage(pool.total, issues),
    issues: issues
      .filter((issue) => issue.budget > 0)
      .sort((a, b) => b.budget - a.budget)
      .map((issue) => ({
        id: issue.id,
        title: issue.title,
        budget: issue.budget,
        stage: issue.current_stage,
        closure_type: issue.closure_type,
      })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.user) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  const { admin, user } = auth;

  let body: { total?: unknown; year?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const total = Number(body.total);
  const year = Number(body.year ?? new Date().getFullYear());
  if (!Number.isFinite(total) || total < 0 || total > 100000000) {
    return NextResponse.json({ error: "INVALID_TOTAL", message: "资源池金额需为 0 至 1 亿元之间的数字" }, { status: 400 });
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: "INVALID_YEAR" }, { status: 400 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  await setCommunityPool(admin, communityId, user.id, { total: Math.round(total), year });

  return NextResponse.json({ ok: true, community_id: communityId, total: Math.round(total), year });
}
