import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunity } from "@/lib/server/community-store";
import { computeContribution } from "@/lib/server/contribution";
import {
  MAX_REWARDS,
  computePointsBalance,
  remainingStock,
  validateRewardInput,
  type RedemptionRecord,
  type RedemptionStatus,
  type RewardItem,
} from "@/lib/points-mall";

const REWARD_CREATED = "points_reward_created";
const REWARD_UPDATED = "points_reward_updated";
const REDEMPTION_CREATED = "points_redemption_created";
const REDEMPTION_VERIFIED = "points_redemption_verified";
const REDEMPTION_CANCELLED = "points_redemption_cancelled";

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function loadState(admin: Admin, communityId: string) {
  const [{ data: rewardLogs }, { data: redemptionLogs }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, action, metadata, created_at")
      .in("action", [REWARD_CREATED, REWARD_UPDATED])
      .order("created_at", { ascending: true })
      .limit(600),
    admin
      .from("audit_logs")
      .select("id, action, actor_id, metadata, created_at")
      .in("action", [REDEMPTION_CREATED, REDEMPTION_VERIFIED, REDEMPTION_CANCELLED])
      .order("created_at", { ascending: true })
      .limit(1200),
  ]);

  const rewards = new Map<string, RewardItem>();
  for (const row of rewardLogs ?? []) {
    const metadata = record(row.metadata);
    if (metadata.community_id !== communityId) continue;
    if (row.action === REWARD_CREATED) {
      rewards.set(row.id as string, {
        id: row.id as string,
        title: typeof metadata.title === "string" ? metadata.title : "未命名奖品",
        cost: Number(metadata.cost) || 0,
        stock: Number(metadata.stock) || 0,
        description: typeof metadata.description === "string" ? metadata.description : "",
        active: true,
        created_at: row.created_at as string,
      });
    } else if (row.action === REWARD_UPDATED) {
      const rewardId = typeof metadata.reward_id === "string" ? metadata.reward_id : "";
      const reward = rewards.get(rewardId);
      if (reward) reward.active = metadata.active !== false;
    }
  }

  const redemptions = new Map<string, RedemptionRecord>();
  for (const row of redemptionLogs ?? []) {
    const metadata = record(row.metadata);
    if (metadata.community_id !== communityId) continue;
    if (row.action === REDEMPTION_CREATED) {
      redemptions.set(row.id as string, {
        id: row.id as string,
        reward_id: typeof metadata.reward_id === "string" ? metadata.reward_id : "",
        reward_title: typeof metadata.reward_title === "string" ? metadata.reward_title : "奖品",
        cost: Number(metadata.cost) || 0,
        code: typeof metadata.code === "string" ? metadata.code : "",
        status: "pending",
        created_at: row.created_at as string,
        verified_at: null,
        user_id: (row.actor_id as string | null) ?? "",
        user_name: typeof metadata.user_name === "string" ? metadata.user_name : "居民",
      });
    } else {
      const redemptionId = typeof metadata.redemption_id === "string" ? metadata.redemption_id : "";
      const redemption = redemptions.get(redemptionId);
      if (!redemption) continue;
      if (row.action === REDEMPTION_VERIFIED) {
        redemption.status = "verified";
        redemption.verified_at = row.created_at as string;
      } else {
        redemption.status = "cancelled";
      }
    }
  }

  return {
    rewards: Array.from(rewards.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    redemptions: Array.from(redemptions.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  const canManage = isManagementRole(profile?.role as string | undefined);

  const [{ rewards, redemptions }, contribution] = await Promise.all([
    loadState(admin, communityId),
    computeContribution(admin, user.id),
  ]);

  const myRedemptions = redemptions.filter((record) => record.user_id === user.id);
  const balance = computePointsBalance(contribution.points, myRedemptions);

  return NextResponse.json({
    community_id: communityId,
    can_manage: canManage,
    display_name: (profile?.display_name as string) ?? "居民",
    points_total: contribution.points,
    balance,
    rewards: rewards
      .filter((reward) => reward.active || canManage)
      .map((reward) => ({
        ...reward,
        remaining_stock: remainingStock(reward.stock, redemptions, reward.id),
      })),
    my_redemptions: myRedemptions.slice(0, 50),
    all_redemptions: canManage ? redemptions.slice(0, 100) : [],
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = typeof body.action === "string" ? body.action : "";

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  const canManage = isManagementRole(profile?.role as string | undefined);
  const displayName = (profile?.display_name as string) ?? "居民";

  if (["create_reward", "toggle_reward", "verify", "cancel_redemption"].includes(action) && !canManage) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会 / 物业可以管理积分商城与核销" },
      { status: 403 }
    );
  }

  const state = await loadState(admin, communityId);

  if (action === "create_reward") {
    if (state.rewards.length >= MAX_REWARDS) {
      return NextResponse.json({ error: "TOO_MANY_REWARDS", message: `最多配置 ${MAX_REWARDS} 个奖品` }, { status: 409 });
    }
    const validation = validateRewardInput(body);
    if (!validation.ok) {
      return NextResponse.json({ error: "INVALID_REWARD", message: validation.errors.join("；") }, { status: 400 });
    }
    const { data, error } = await admin
      .from("audit_logs")
      .insert({
        actor_id: user.id,
        action: REWARD_CREATED,
        target_type: "points_reward",
        metadata: { ...validation.value, community_id: communityId },
      })
      .select("id, created_at")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json(
      {
        reward: {
          id: data.id as string,
          ...validation.value,
          active: true,
          created_at: data.created_at as string,
          remaining_stock: validation.value.stock,
        },
      },
      { status: 201 }
    );
  }

  if (action === "toggle_reward") {
    const rewardId = typeof body.reward_id === "string" ? body.reward_id : "";
    const reward = state.rewards.find((item) => item.id === rewardId);
    if (!reward) return NextResponse.json({ error: "REWARD_NOT_FOUND" }, { status: 404 });
    const active = body.active === true;
    const { error } = await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: REWARD_UPDATED,
      target_type: "points_reward",
      target_id: rewardId,
      metadata: { reward_id: rewardId, active, community_id: communityId },
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, active });
  }

  if (action === "redeem") {
    const rewardId = typeof body.reward_id === "string" ? body.reward_id : "";
    const reward = state.rewards.find((item) => item.id === rewardId);
    if (!reward || !reward.active) {
      return NextResponse.json({ error: "REWARD_NOT_AVAILABLE", message: "该奖品已下架" }, { status: 404 });
    }
    if (remainingStock(reward.stock, state.redemptions, reward.id) <= 0) {
      return NextResponse.json({ error: "OUT_OF_STOCK", message: "该奖品已兑完" }, { status: 409 });
    }

    const contribution = await computeContribution(admin, user.id);
    const myRedemptions = state.redemptions.filter((record) => record.user_id === user.id);
    const balance = computePointsBalance(contribution.points, myRedemptions);
    if (balance < reward.cost) {
      return NextResponse.json(
        { error: "INSUFFICIENT_POINTS", message: `积分不足：还需 ${reward.cost - balance} 分` },
        { status: 409 }
      );
    }

    const existingCodes = new Set(state.redemptions.map((record) => record.code));
    let code = "";
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const candidate = `YJ${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
      if (!existingCodes.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) return NextResponse.json({ error: "CODE_GENERATION_FAILED" }, { status: 500 });

    const { data, error } = await admin
      .from("audit_logs")
      .insert({
        actor_id: user.id,
        action: REDEMPTION_CREATED,
        target_type: "points_redemption",
        metadata: {
          community_id: communityId,
          reward_id: reward.id,
          reward_title: reward.title,
          cost: reward.cost,
          code,
          user_name: displayName,
        },
      })
      .select("id, created_at")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json(
      {
        redemption: {
          id: data.id as string,
          reward_id: reward.id,
          reward_title: reward.title,
          cost: reward.cost,
          code,
          status: "pending" as RedemptionStatus,
          created_at: data.created_at as string,
          verified_at: null,
          user_id: user.id,
          user_name: displayName,
        },
        balance: balance - reward.cost,
      },
      { status: 201 }
    );
  }

  if (action === "verify") {
    const code = (typeof body.code === "string" ? body.code : "").trim().toUpperCase();
    const redemption = state.redemptions.find((record) => record.code === code);
    if (!redemption) return NextResponse.json({ error: "REDEMPTION_NOT_FOUND", message: "核销码不存在" }, { status: 404 });
    if (redemption.status === "verified") {
      return NextResponse.json({ error: "ALREADY_VERIFIED", message: "该核销码已使用" }, { status: 409 });
    }
    if (redemption.status === "cancelled") {
      return NextResponse.json({ error: "REDEMPTION_CANCELLED", message: "该兑换已取消" }, { status: 409 });
    }
    const { error } = await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: REDEMPTION_VERIFIED,
      target_type: "points_redemption",
      target_id: redemption.id,
      metadata: { redemption_id: redemption.id, code, community_id: communityId },
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, redemption: { ...redemption, status: "verified" } });
  }

  if (action === "cancel_redemption") {
    const redemptionId = typeof body.redemption_id === "string" ? body.redemption_id : "";
    const redemption = state.redemptions.find((record) => record.id === redemptionId);
    if (!redemption) return NextResponse.json({ error: "REDEMPTION_NOT_FOUND" }, { status: 404 });
    if (redemption.status !== "pending") {
      return NextResponse.json({ error: "NOT_CANCELLABLE", message: "只有待核销的兑换可以取消" }, { status: 409 });
    }
    const { error } = await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: REDEMPTION_CANCELLED,
      target_type: "points_redemption",
      target_id: redemption.id,
      metadata: { redemption_id: redemption.id, code: redemption.code, community_id: communityId, refunded: redemption.cost },
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, refunded: redemption.cost });
  }

  return NextResponse.json({ error: "UNSUPPORTED_ACTION" }, { status: 400 });
}
