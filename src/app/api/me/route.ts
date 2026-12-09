import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getIssueCommunityMap,
  getUserCommunity,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { BUILDING_OPTIONS } from "@/lib/grid";
import { getUserBuilding, setUserBuilding } from "@/lib/server/grid-store";

function stringArray(value: unknown, maxItems: number) {
  if (!Array.isArray(value)) return null;
  const cleaned = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
  if (cleaned.length !== value.length || cleaned.length > maxItems || cleaned.some((item) => item.length > 40)) {
    return null;
  }
  return [...new Set(cleaned)];
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  // 并发：档案、画像、楼栋、社区、议题成员关系互不依赖
  const [
    { data: profile, error: profileError },
    { data: negotiation, error: negotiationError },
    building,
    communityId,
    { data: memberships },
  ] = await Promise.all([
    admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    admin
      .from("negotiation_profiles")
      .select("value_tags, concern_domains, expression_style, proxy_signal_enabled")
      .eq("user_id", user.id)
      .maybeSingle(),
    getUserBuilding(admin, user.id),
    getUserCommunity(admin, user.id),
    admin.from("issue_members").select("issue_id").eq("user_id", user.id),
  ]);
  const error = profileError ?? negotiationError;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // 我的议事档案：按当前社区隔离，分为“已达成共识 / 暂时休会 / 进行中”
  const issueIds = [...new Set((memberships ?? []).map((row) => row.issue_id as string))];

  let archive: {
    consensus: Array<Record<string, unknown>>;
    paused: Array<Record<string, unknown>>;
    watching: Array<Record<string, unknown>>;
  } = { consensus: [], paused: [], watching: [] };

  if (issueIds.length > 0) {
    const [{ data: issues }, communityMap] = await Promise.all([
      admin
        .from("issues")
        .select("id, title, current_stage, closure_type, updated_at")
        .in("id", issueIds)
        .order("updated_at", { ascending: false }),
      getIssueCommunityMap(admin, issueIds),
    ]);
    const rows = issues ?? [];
    const visible = rows.filter((row) => resolveIssueCommunity(row.id as string, communityMap) === communityId);
    const toItem = (row: (typeof visible)[number]) => ({
      id: row.id,
      title: row.title,
      current_stage: row.current_stage,
      closure_type: row.closure_type,
      updated_at: row.updated_at,
    });
    archive = {
      consensus: visible
        .filter((row) => row.current_stage === "CLOSED" && row.closure_type === "closed_with_consensus")
        .slice(0, 10)
        .map(toItem),
      paused: visible
        .filter((row) => row.current_stage === "PAUSED" || row.current_stage === "PAUSED_REPORT")
        .slice(0, 10)
        .map(toItem),
      watching: visible
        .filter(
          (row) =>
            row.current_stage !== "CLOSED" &&
            row.current_stage !== "PAUSED" &&
            row.current_stage !== "PAUSED_REPORT"
        )
        .slice(0, 10)
        .map(toItem),
    };
  }

  // 我的印记：发起数 / 参与表决数 / 被采纳的立场卡数 / 社区贡献值
  const [
    { count: initiatedCount },
    { data: evaluationRows },
    { data: stanceRows },
    { data: myCards },
    { data: thresholdRows },
  ] = await Promise.all([
    admin.from("issues").select("id", { count: "exact", head: true }).eq("created_by", user.id),
    admin.from("bundle_evaluations").select("id").eq("user_id", user.id),
    admin
      .from("room_messages")
      .select("payload")
      .eq("sender_id", user.id)
      .eq("message_type", "position_card")
      .limit(2000),
    admin.from("position_cards").select("id").eq("user_id", user.id).eq("status", "published"),
    admin
      .from("audit_logs")
      .select("target_id, metadata")
      .eq("action", "consensus_threshold_checked")
      .eq("target_type", "proposal_bundle")
      .limit(2000),
  ]);

  const quickStanceCount = (stanceRows ?? []).filter(
    (row) => (row.payload as Record<string, unknown> | null)?.quick_stance === true
  ).length;
  const votes = (evaluationRows?.length ?? 0) + quickStanceCount;

  const adoptedBundleIds = (thresholdRows ?? [])
    .filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).applied === true)
    .map((row) => row.target_id as string);
  const ownedCardIds = new Set((myCards ?? []).map((row) => row.id as string));
  const { data: adoptedBundles } = adoptedBundleIds.length
    ? await admin.from("proposal_bundles").select("id, satisfies").in("id", adoptedBundleIds)
    : { data: [] as Array<{ id: string; satisfies: unknown }> };
  const adoptedCardIds = new Set<string>();
  for (const bundle of adoptedBundles ?? []) {
    const satisfies = Array.isArray(bundle.satisfies) ? bundle.satisfies : [];
    for (const raw of satisfies) {
      const cardId = (raw as Record<string, unknown> | null)?.card_id;
      if (typeof cardId === "string" && ownedCardIds.has(cardId)) adoptedCardIds.add(cardId);
    }
  }

  const initiated = initiatedCount ?? 0;
  const adoptedCards = adoptedCardIds.size;
  // 贡献值只统计真实发生的行为，不虚构名额或排名
  const points = initiated * 5 + (myCards?.length ?? 0) * 5 + adoptedCards * 10 + votes * 2;
  const identityTags: string[] = [];
  if (adoptedCards > 0) identityTags.push("方案促成者");
  if (initiated > 0) identityTags.push("议题发起人");
  if (votes >= 3) identityTags.push("积极参与者");
  if (points >= 30) identityTags.push("社区达人");
  if (identityTags.length === 0) identityTags.push("社区新邻居");

  return NextResponse.json({
    persona: {
      display_name: profile?.display_name ?? user.email?.split("@")[0] ?? "居民",
      value_tags: Array.isArray(negotiation?.value_tags) ? negotiation.value_tags : [],
      concern_domains: negotiation?.concern_domains ?? [],
      expression_style: negotiation?.expression_style ?? "facts_first",
      proxy_signal_enabled: negotiation?.proxy_signal_enabled ?? false,
      building,
    },
    archive,
    stats: { initiated, votes, adopted_cards: adoptedCards, points },
    identity_tags: identityTags.slice(0, 3),
  });
}

export async function PUT(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const valueTags = stringArray(body.value_tags, 5);
  const concernDomains = stringArray(body.concern_domains, 20);
  if (!valueTags || !concernDomains) {
    return NextResponse.json({ error: "INVALID_PROFILE_TAGS" }, { status: 400 });
  }
  if (typeof body.expression_style !== "string" || body.expression_style.length > 50) {
    return NextResponse.json({ error: "INVALID_EXPRESSION_STYLE" }, { status: 400 });
  }
  if (typeof body.proxy_signal_enabled !== "boolean") {
    return NextResponse.json({ error: "INVALID_PROXY_SIGNAL" }, { status: 400 });
  }
  const buildingValue = body.building;
  if (
    buildingValue !== undefined &&
    typeof buildingValue !== "string"
  ) {
    return NextResponse.json({ error: "INVALID_BUILDING" }, { status: 400 });
  }
  const building = typeof buildingValue === "string" ? buildingValue.trim() : undefined;
  if (building && !(BUILDING_OPTIONS as readonly string[]).includes(building)) {
    return NextResponse.json({ error: "INVALID_BUILDING" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.from("negotiation_profiles").upsert({
    user_id: user.id,
    value_tags: valueTags,
    concern_domains: concernDomains,
    expression_style: body.expression_style,
    proxy_signal_enabled: body.proxy_signal_enabled,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  if (building !== undefined) {
    try {
      await setUserBuilding(admin, user.id, building);
    } catch (reason) {
      return NextResponse.json(
        { error: reason instanceof Error ? reason.message : "BUILDING_SAVE_FAILED" },
        { status: 400 }
      );
    }
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "negotiation_profile_updated",
    target_type: "profile",
    target_id: user.id,
    metadata: {
      proxy_signal_enabled: body.proxy_signal_enabled,
      ...(building !== undefined ? { building } : {}),
    },
  });
  return NextResponse.json({ saved: true, building: building ?? null });
}
