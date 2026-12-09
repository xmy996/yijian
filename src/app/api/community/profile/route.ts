import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { COMMUNITY_TAG_OPTIONS, communityName } from "@/lib/community";
import {
  getCommunityProfile,
  getUserCommunity,
  resolveCommunityName,
  setCommunityProfile,
} from "@/lib/server/community-store";

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0 && tag.length <= 20)
    )
  ).slice(0, 8);
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);
  const [profile, displayName] = await Promise.all([
    getCommunityProfile(admin, communityId),
    resolveCommunityName(admin, communityId),
  ]);
  return NextResponse.json({
    community_id: communityId,
    name: displayName,
    ...profile,
    tag_options: COMMUNITY_TAG_OPTIONS,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会主持人或管理员可以编辑社区名片" },
      { status: 403 }
    );
  }

  let body: { description?: unknown; tags?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length > 500) {
    return NextResponse.json(
      { error: "DESCRIPTION_TOO_LONG", message: "社区简介请控制在 500 字以内" },
      { status: 400 }
    );
  }
  const tags = normalizeTags(body.tags);

  const communityId = await getUserCommunity(admin, user.id);
  try {
    await setCommunityProfile(admin, communityId, user.id, { description, tags });
  } catch (error) {
    return NextResponse.json(
      { error: "SAVE_FAILED", message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }

  const saved = await getCommunityProfile(admin, communityId);
  return NextResponse.json({ community_id: communityId, name: communityName(communityId), ...saved });
}
