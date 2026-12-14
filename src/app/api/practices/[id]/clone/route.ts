import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { TEMPLATE_TYPES } from "@/lib/types/db";
import { getUserCommunity, setIssueCommunity } from "@/lib/server/community-store";
import { communityName } from "@/lib/community";
import {
  buildCloneDescription,
  validatePracticePack,
} from "@/lib/practice-library";

const PUBLISH_ACTION = "practice_published";

/** 一键复刻：只复制结构、指标默认值与阶段玩法，不复制任何立场、投票或共识结论。 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: log }, { data: profile }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, action, metadata, target_id")
      .eq("id", id)
      .maybeSingle(),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);

  if (!log || log.action !== PUBLISH_ACTION) {
    return NextResponse.json({ error: "PRACTICE_NOT_FOUND" }, { status: 404 });
  }
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会 / 物业可以一键复刻到本小区" },
      { status: 403 }
    );
  }

  const parsed = validatePracticePack(log.metadata);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "PRACTICE_PACK_INVALID", message: parsed.errors.join("；") },
      { status: 422 }
    );
  }
  const pack = parsed.pack;
  if (pack.template_type === "quick_poll") {
    return NextResponse.json(
      { error: "PRACTICE_TYPE_UNSUPPORTED", message: "极简表决类案例的选项配置无法脱敏复刻，请手动发起表决" },
      { status: 409 }
    );
  }
  if (!(TEMPLATE_TYPES as readonly string[]).includes(pack.template_type)) {
    return NextResponse.json({ error: "PRACTICE_TYPE_UNSUPPORTED" }, { status: 409 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  const communityLabel = communityName(communityId);
  const title = `【复刻】${pack.title}`.slice(0, 120);
  const description = buildCloneDescription(pack, pack.community_label || "其他社区");

  const { data: issue, error } = await admin
    .from("issues")
    .insert({
      title,
      description,
      template_type: pack.template_type,
      created_by: user.id,
      current_stage: "DRAFT",
      consensus_threshold: Math.min(0.95, Math.max(0.5, pack.consensus_threshold)),
    })
    .select("id, title, current_stage")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const [memberResult, roomResult] = await Promise.all([
    admin.from("issue_members").insert({ issue_id: issue.id, user_id: user.id, stakeholder_type: "resident" }),
    admin.from("meeting_rooms").insert({ issue_id: issue.id, room_type: "main" }),
  ]);
  if (memberResult.error || roomResult.error) {
    return NextResponse.json(
      { error: (memberResult.error ?? roomResult.error)?.message ?? "FAILED_TO_CLONE_PRACTICE" },
      { status: 500 }
    );
  }

  await setIssueCommunity(admin, issue.id, user.id, communityId);

  const seedMessages: Array<Record<string, unknown>> = [
    {
      issue_id: issue.id,
      sender_id: user.id,
      message_type: "system",
      body: [
        `本议题由 ${communityLabel} 的主持人从「全国优秀协商案例」一键复刻。`,
        "复刻内容仅包含阶段设置、讨论框架与量化指标默认值，不包含其他小区的立场卡、投票结果或共识结论。",
        "所有结论都必须由本小区相关方重新表达、盲评并逐项确认。",
      ].join("\n"),
      payload: {
        kind: "practice_briefing",
        author_name: "居委会 · 跨社区案例",
        host_ai: false,
        practice_id: id,
        practice_title: pack.title,
      },
    },
  ];
  if (pack.metrics.length > 0) {
    seedMessages.push({
      issue_id: issue.id,
      sender_id: user.id,
      message_type: "system",
      body: `已从公开案例预置 ${pack.metrics.length} 个可量化指标，进入立场表达阶段后请滑动到本小区真实底线。`,
      payload: {
        kind: "interest_metrics",
        author_name: "小议 · 跨社区案例",
        host_ai: true,
        source: "practice_clone",
        practice_id: id,
        metrics: pack.metrics,
      },
    });
  }
  const seed = await admin.from("room_messages").insert(seedMessages);
  if (seed.error) {
    console.error("[practices/clone] seed failed", seed.error.message);
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "practice_cloned",
    target_type: "issue",
    target_id: issue.id,
    metadata: {
      practice_id: id,
      template_type: pack.template_type,
      community_id: communityId,
      metric_count: pack.metrics.length,
    },
  });

  return NextResponse.json(
    {
      issue: {
        id: issue.id,
        title: issue.title,
        current_stage: issue.current_stage,
        community_id: communityId,
      },
    },
    { status: 201 }
  );
}
