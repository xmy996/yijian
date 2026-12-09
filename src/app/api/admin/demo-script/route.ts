import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity, setIssueCommunity } from "@/lib/server/community-store";

const DEMO_TITLE = "关于 3 号楼加装电梯的费用分摊争议";

/**
 * 一键注入演示剧本：只允许主持人/管理员，向当前社区写入一个完整的“加装电梯”争议议题。
 * 包含三个角色立场卡、AI 劝架、分歧地图、两个方案包、历史休会与待办。
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会主持人或管理员可以注入演示剧本" },
      { status: 403 }
    );
  }

  const { data: existing } = await admin
    .from("issues")
    .select("id")
    .eq("title", DEMO_TITLE)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) {
    return NextResponse.json({ issue_id: existing.id, existing: true });
  }

  const communityId = await getUserCommunity(admin, user.id);
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const test1 = users.users.find((item) => item.email === "test1@yijian.com");
  const test2 = users.users.find((item) => item.email === "test2@yijian.com");
  const highUserId = test1?.id ?? user.id;
  const lowUserId = test2?.id ?? user.id;

  // 第三个角色：物业服务中心。没有现成账号时创建一个演示账号，保证三张立场卡来自三个不同身份。
  let propertyUserId = users.users.find((item) => item.email === "demo.property@yijian.local")?.id;
  if (!propertyUserId) {
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: "demo.property@yijian.local",
      password: `demo-${crypto.randomUUID()}`,
      email_confirm: true,
      user_metadata: { display_name: "物业服务中心" },
    });
    if (createError || !created.user) {
      return NextResponse.json(
        { error: "DEMO_USER_FAILED", message: createError?.message ?? "创建演示物业账号失败" },
        { status: 500 }
      );
    }
    propertyUserId = created.user.id;
  }
  await admin.from("profiles").upsert(
    { id: propertyUserId, display_name: "物业服务中心", role: "resident" },
    { onConflict: "id" }
  );

  const { data: issue, error: issueError } = await admin
    .from("issues")
    .insert({
      title: DEMO_TITLE,
      description:
        "3 号楼共 6 层 12 户，建成于 2001 年，未设电梯。高层住户希望尽快加装电梯，低层住户担心采光、噪音与分摊不公；物业表示维修基金存在缺口，施工组织需要先行公示。",
      template_type: "public_repair",
      created_by: user.id,
      current_stage: "POSITIONING",
      consensus_threshold: 0.7,
    })
    .select("id")
    .single();
  if (issueError || !issue) {
    return NextResponse.json({ error: "DEMO_ISSUE_FAILED", message: issueError?.message }, { status: 400 });
  }
  const issueId = issue.id as string;

  await setIssueCommunity(admin, issueId, user.id, communityId);

  const memberRows = [
    { issue_id: issueId, user_id: user.id, stakeholder_type: "committee" },
    { issue_id: issueId, user_id: highUserId, stakeholder_type: "owner" },
    { issue_id: issueId, user_id: lowUserId, stakeholder_type: "owner" },
    { issue_id: issueId, user_id: propertyUserId, stakeholder_type: "property_management" },
  ].filter(
    (row, index, list) => list.findIndex((item) => item.user_id === row.user_id) === index
  );
  await admin.from("issue_members").insert(memberRows);

  const confirmedAt = new Date().toISOString();
  const { data: cards, error: cardError } = await admin
    .from("position_cards")
    .insert([
      {
        issue_id: issueId,
        user_id: lowUserId,
        position: "低层住户应先获得采光与噪音补偿，再谈施工",
        reasons:
          "电梯井紧贴 101、102 的北窗，施工期至少三个月；低层不使用电梯，却要承受采光、噪音和房价影响。",
        acceptable_boundaries: [
          { condition: "一次性补偿不低于每户 2 万元", tolerance: "可分两期支付" },
          { condition: "施工期间每日 12:00-14:00 停止高噪音作业" },
        ],
        status: "published",
        round_number: 1,
        confirmed_by_user_at: confirmedAt,
      },
      {
        issue_id: issueId,
        user_id: highUserId,
        position: "尽快启动加装电梯，建设费用按楼层系数分摊",
        reasons:
          "楼里 60 岁以上老人占一半，三楼以上已有两位老人半年没下过楼；再拖下去成本只会更高。",
        acceptable_boundaries: [
          { condition: "三层及以上按 0.8 / 1.0 / 1.2 系数分摊" },
          { condition: "一楼不承担建设费用" },
        ],
        status: "published",
        round_number: 1,
        confirmed_by_user_at: confirmedAt,
      },
      {
        issue_id: issueId,
        user_id: propertyUserId,
        position: "物业可负责施工组织与安全，但需先补齐维修基金缺口并公示",
        reasons:
          "目前维修基金余额约 18 万元，加装电梯后续维保每年约 1.2 万元；不先公示缺口，后面容易产生新的不信任。",
        acceptable_boundaries: [
          { condition: "先公示维修基金余额与缺口" },
          { condition: "施工方需购买第三者责任险" },
        ],
        status: "published",
        round_number: 1,
        confirmed_by_user_at: confirmedAt,
      },
    ])
    .select("id, user_id");

  if (cardError) {
    await admin.from("issues").delete().eq("id", issueId);
    return NextResponse.json(
      { error: "DEMO_CARDS_FAILED", message: cardError.message },
      { status: 500 }
    );
  }

  const cardIdByUser = new Map((cards ?? []).map((card) => [card.user_id, card.id]));
  const lowCardId = cardIdByUser.get(lowUserId);
  const highCardId = cardIdByUser.get(highUserId);
  const propertyCardId = cardIdByUser.get(propertyUserId);

  await admin.from("divergence_maps").insert({
    issue_id: issueId,
    stage_version: 1,
    nodes: [
      {
        description: "要不要加装电梯",
        involved_parties: ["高层住户", "低层住户", "物业"],
        divergence_type: "principle",
      },
      {
        description: "建设费用怎么分摊",
        involved_parties: ["高层住户", "低层住户"],
        divergence_type: "distribution",
      },
      {
        description: "采光与噪音如何补偿",
        involved_parties: ["低层住户", "物业"],
        divergence_type: "distribution",
      },
      {
        description: "维修基金缺口到底多少",
        involved_parties: ["物业", "业主委员会"],
        divergence_type: "missing_info",
      },
    ],
  });

  await admin.from("room_messages").insert([
    {
      issue_id: issueId,
      sender_id: highUserId,
      message_type: "text",
      body: "我们楼上老人真的等不起了。隔壁小区去年就装好了，为什么我们一直卡着？",
      payload: {},
    },
    {
      issue_id: issueId,
      sender_id: lowUserId,
      message_type: "text",
      body: "不是不让装，电梯井离我家窗户不到两米，采光和噪音谁负责？费用还让我们一楼出，这不合理。",
      payload: {},
    },
    {
      issue_id: issueId,
      sender_id: propertyUserId,
      message_type: "text",
      body: "物业先把维修基金余额和后续维保成本算清楚，再谈分摊，大家心里才有底。",
      payload: {},
    },
    {
      issue_id: issueId,
      sender_id: user.id,
      message_type: "system",
      body: "提示：两位在当前分歧上出现了重复争论。建议先暂时休会，或点一下下方“破冰案例”看看别人家是怎么解决的？",
      payload: { kind: "tension_intervention", author_name: "小议", host_ai: true },
    },
  ]);

  const { data: kbSample } = await admin
    .from("kb_entries")
    .select("id, layer, title")
    .limit(1)
    .maybeSingle();
  const kbBasis = kbSample
    ? [{ entry_id: kbSample.id, layer: kbSample.layer, summary: kbSample.title }]
    : [];

  const { error: bundleError } = await admin.from("proposal_bundles").insert([
    {
      issue_id: issueId,
      bundle_label: "方案 A：补偿 + 楼层系数分摊",
      satisfies: [
        { card_id: lowCardId, condition: "一次性补偿不低于每户 2 万元" },
        { card_id: highCardId, condition: "三层及以上按 0.8 / 1.0 / 1.2 系数分摊" },
        { card_id: lowCardId, condition: "施工期间每日 12:00-14:00 停止高噪音作业" },
      ],
      unmet: [{ card_id: propertyCardId, condition: "先公示维修基金余额与缺口" }],
      basis: kbBasis,
    },
    {
      issue_id: issueId,
      bundle_label: "方案 B：公共收益补贴 + 分期施工",
      satisfies: [
        { card_id: lowCardId, condition: "一次性补偿不低于每户 2 万元" },
        { card_id: propertyCardId, condition: "施工方需购买第三者责任险" },
        { card_id: lowCardId, condition: "施工期间每日 12:00-14:00 停止高噪音作业" },
      ],
      unmet: [{ card_id: highCardId, condition: "一楼不承担建设费用" }],
      basis: kbBasis,
    },
  ]);

  if (bundleError) {
    await admin.from("issues").delete().eq("id", issueId);
    return NextResponse.json(
      { error: "DEMO_BUNDLES_FAILED", message: bundleError.message },
      { status: 500 }
    );
  }

  await admin.from("issues").update({ current_stage: "HYBRIDIZING" }).eq("id", issueId);

  await admin.from("pause_reports").insert({
    issue_id: issueId,
    trigger_reason: "连续 3 轮围绕分摊比例重复争论，无新增有效信息",
    reached_consensus: [
      { condition: "都同意先由物业公示维修基金余额", supported_by: ["物业", "高层住户", "低层住户"] },
    ],
    unresolved: [{ description: "低层补偿金额与分摊系数仍未对齐" }],
    missing_info: "电梯公司正式报价、施工降噪方案、维修基金近三年流水",
    minority_opinions: [
      {
        opinion: "低层不应承担任何建设与维保费用",
        held_by: "低层住户",
        reason_not_adopted: "现行议事规则要求费用与受益相匹配，需业主大会另行表决",
      },
    ],
  });

  const due = (offsetDays: number) =>
    new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await admin.from("tasks").insert([
    {
      issue_id: issueId,
      assignee: propertyUserId,
      assignee_type: "物业",
      description: "公示维修基金余额、近三年流水与加装电梯维保成本测算",
      due_date: due(3),
      status: "pending",
    },
    {
      issue_id: issueId,
      assignee: lowUserId,
      assignee_type: "低层住户",
      description: "收齐 1 单元低层住户对补偿方案的书面意见",
      due_date: due(-2),
      status: "pending",
    },
    {
      issue_id: issueId,
      assignee: highUserId,
      assignee_type: "高层住户",
      description: "联系电梯公司出具施工降噪与采光影响说明",
      due_date: due(7),
      status: "in_progress",
    },
  ]);

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "demo_script_injected",
    target_type: "issue",
    target_id: issueId,
    metadata: {
      community_id: communityId,
      position_cards: 3,
      bundles: 2,
      tasks: 3,
    },
  });

  return NextResponse.json({ issue_id: issueId, existing: false }, { status: 201 });
}
