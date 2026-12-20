import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { TEMPLATE_TYPES } from "@/lib/types/db";
import type { IssueStage } from "@/lib/stage-machine";
import {
  getIssueCommunityMap,
  getUserCommunity,
  resolveIssueCommunity,
  setIssueCommunity,
} from "@/lib/server/community-store";
import { setIssueBudget } from "@/lib/server/resource-store";
import {
  issueVisibleToBuilding,
  validateIssueScope,
  type IssueScope,
} from "@/lib/grid";
import { getIssueScopeMap, getUserBuilding, setIssueScope } from "@/lib/server/grid-store";
import { getCaseTemplate } from "@/lib/case-templates";
import { getUserLocationAddress } from "@/lib/server/location-store";
import { attachmentFromPayload } from "@/lib/attachments";
import { declareEmergency } from "@/lib/server/emergency-store";
import { emergencyNotice, emergencyReasonText } from "@/lib/emergency";
import { postIssueLaunchCard } from "@/lib/server/community-issue-card";
import { getCommunityMembership } from "@/lib/server/community-membership";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const admin = createAdminClient();
  // 成员关系、所属社区、定位地址互不依赖，先并发取回
  const [{ data: memberships, error: membershipError }, communityId, address] = await Promise.all([
    admin.from("issue_members").select("issue_id").eq("user_id", user.id),
    getUserCommunity(admin, user.id),
    getUserLocationAddress(admin, user.id),
  ]);
  if (membershipError) {
    return NextResponse.json({ error: membershipError.message }, { status: 500 });
  }

  const issueIds = (memberships ?? []).map((row) => row.issue_id as string);
  if (issueIds.length === 0) {
    // 新用户还没有议题时，也要返回所属小区、楼栋与完整地址，首页位置条才能正常显示
    return NextResponse.json({
      issues: [],
      community_id: communityId,
      community_name: address.community_name,
      user_building: address.building,
      location_short: address.location_short,
      location_full: address.location_full,
    });
  }

  const [issuesResult, membersResult, bundlesResult, messagesResult] = await Promise.all([
    admin.from("issues").select("*").in("id", issueIds).order("updated_at", { ascending: false }),
    admin.from("issue_members").select("issue_id").in("issue_id", issueIds),
    admin.from("proposal_bundles").select("issue_id").in("issue_id", issueIds),
    // 议题广场卡片：支持 / 反对比例、发言数、附件数都从消息流汇总
    admin
      .from("room_messages")
      .select("issue_id, message_type, payload")
      .in("issue_id", issueIds)
      .limit(5000),
  ]);
  const error =
    issuesResult.error ?? membersResult.error ?? bundlesResult.error ?? messagesResult.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // 多社区隔离：只返回当前用户所属社区的议题
  const issueRows = issuesResult.data ?? [];
  const [issueCommunityMap, scopeMap, userBuilding] = await Promise.all([
    getIssueCommunityMap(admin, issueRows.map((row) => row.id as string)),
    getIssueScopeMap(admin, issueRows.map((row) => row.id as string)),
    getUserBuilding(admin, user.id),
  ]);

  const issues = issueRows
    .map((issue) => {
      const stage = issue.current_stage as IssueStage;
      const bundleCount = (bundlesResult.data ?? []).filter((bundle) => bundle.issue_id === issue.id).length;
      const scopeRecord = scopeMap.get(issue.id as string);
      const scope: IssueScope = scopeRecord?.scope ?? "community";
      const buildings = scopeRecord?.buildings ?? [];
      // 支持 / 反对 / 弃权（只统计快速表态）+ 发言数 + 附件数
      const stanceTally = { support: 0, oppose: 0, abstain: 0 };
      let messageCount = 0;
      let attachmentCount = 0;
      for (const row of messagesResult.data ?? []) {
        if (row.issue_id !== issue.id) continue;
        messageCount += 1;
        const payload = row.payload as Record<string, unknown> | null;
        if (attachmentFromPayload(payload)) attachmentCount += 1;
        if (row.message_type !== "position_card" || payload?.quick_stance !== true) continue;
        if (payload.stance === "support") stanceTally.support += 1;
        else if (payload.stance === "oppose") stanceTally.oppose += 1;
        else if (payload.stance === "abstain") stanceTally.abstain += 1;
      }
      const pendingActionBase: Record<IssueStage, string> = {
        DRAFT: "待发起人确认议题塑形",
        FRAMING: "待补充事实与分歧",
        POSITIONING: "可提交并发布立场卡",
        HYBRIDIZING: `${bundleCount} 个方案包可查看与盲评`,
        CONSOLIDATING: "待逐项确认谈拢卡",
        PAUSED: "已暂停 · 查看阶段报告",
        PAUSED_REPORT: "阶段报告已生成",
        CLOSED: issue.closure_type === "closed_with_consensus" ? "已归档 · 有共识结案" : "已归档 · 无共识结案",
      };
      const pendingAction =
        issue.template_type === "quick_poll"
          ? stage === "CLOSED"
            ? issue.closure_type === "closed_with_consensus"
              ? "已结案 · 表决达成共识"
              : "已结案 · 表决未达成共识"
            : "表决进行中"
          : pendingActionBase[stage];
      return {
        ...issue,
        description: issue.description ?? "",
        member_count: (membersResult.data ?? []).filter((member) => member.issue_id === issue.id).length,
        pending_action: pendingAction,
        archived: stage === "CLOSED",
        community_id: resolveIssueCommunity(issue.id as string, issueCommunityMap),
        scope,
        buildings,
        stance_support: stanceTally.support,
        stance_oppose: stanceTally.oppose,
        stance_abstain: stanceTally.abstain,
        message_count: messageCount,
        attachment_count: attachmentCount,
      };
    })
    .filter((issue) => issue.community_id === communityId)
    .filter((issue) =>
      issueVisibleToBuilding({
        scope: issue.scope,
        buildings: issue.buildings,
        createdBy: (issue.created_by as string | null) ?? null,
        userId: user.id,
        userBuilding,
      })
    );

  return NextResponse.json({
    issues,
    community_id: communityId,
    community_name: address.community_name,
    user_building: userBuilding,
    location_short: address.location_short,
    location_full: address.location_full,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: {
    title?: unknown;
    description?: unknown;
    template_type?: unknown;
    consensus_threshold?: unknown;
    poll?: unknown;
    budget?: unknown;
    scope?: unknown;
    buildings?: unknown;
    case_template_id?: unknown;
    emergency?: unknown;
    emergency_reason?: unknown;
    conflict_acknowledgement?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const caseTemplateId = typeof body.case_template_id === "string" ? body.case_template_id.trim() : "";
  const caseTemplate = getCaseTemplate(caseTemplateId);
  if (caseTemplateId && !caseTemplate) {
    return NextResponse.json({ error: "INVALID_CASE_TEMPLATE", message: "案例模板不存在或已下线" }, { status: 400 });
  }

  const title = (typeof body.title === "string" ? body.title.trim() : "") || caseTemplate?.title || "";
  const template = caseTemplate?.template_type ?? (typeof body.template_type === "string" ? body.template_type : "");
  if (!title || title.length > 120) {
    return NextResponse.json({ error: "INVALID_TITLE" }, { status: 400 });
  }
  if (!TEMPLATE_TYPES.includes(template as (typeof TEMPLATE_TYPES)[number])) {
    return NextResponse.json({ error: "INVALID_TEMPLATE_TYPE" }, { status: 400 });
  }
  const threshold =
    typeof body.consensus_threshold === "number" && body.consensus_threshold > 0 && body.consensus_threshold <= 1
      ? body.consensus_threshold
      : caseTemplate?.consensus_threshold ??
        (template === "quick_poll" ? 0.5 : 0.7);
  const description =
    typeof body.description === "string" && body.description.trim()
      ? body.description.trim()
      : caseTemplate?.description ?? null;

  // 微观网格：全小区可见 / 指定楼栋可见；案例模板可自带默认范围
  const scopeCheck = validateIssueScope(
    body.scope ?? caseTemplate?.scope,
    body.buildings ?? caseTemplate?.buildings ?? []
  );
  if (!scopeCheck.ok) {
    return NextResponse.json({ error: scopeCheck.code, message: scopeCheck.message }, { status: 400 });
  }

  // 极简表决：校验投票配置，存入 room_messages.payload（不新增表/列）
  let pollConfig: { question: string; options: string[]; multi: boolean } | null = null;
  if (template === "quick_poll") {
    const raw = body.poll as { question?: unknown; options?: unknown; multi?: unknown } | undefined;
    const options = Array.isArray(raw?.options)
      ? (raw!.options as unknown[]).filter((o): o is string => typeof o === "string" && o.trim().length > 0)
      : [];
    if (options.length < 2 || options.length > 6) {
      return NextResponse.json({ error: "INVALID_POLL_OPTIONS" }, { status: 400 });
    }
    pollConfig = {
      question: typeof raw?.question === "string" && raw.question.trim() ? raw.question.trim() : title,
      options: options.slice(0, 6),
      multi: raw?.multi === true,
    };
  }

  // 第六十阶段：紧急直通车——跳过常规塑形，直接进入决断表态
  const emergency = body.emergency === true;
  const initialStage = emergency || template === "quick_poll" ? "POSITIONING" : "DRAFT";

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);
  const membership = await getCommunityMembership(admin, user.id, communityId);
  if (membership !== "joined") {
    return NextResponse.json(
      {
        error: "COMMUNITY_JOIN_REQUIRED",
        message: "请先选择小区并通过大群审批，再发起议题。",
        membership,
      },
      { status: 403 }
    );
  }
  const { data: issue, error } = await admin
    .from("issues")
    .insert({
      title,
      description,
      template_type: template,
      created_by: user.id,
      current_stage: initialStage,
      consensus_threshold: threshold,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // 发起人自动加入议题：主持人身份由 issues.created_by === user.id 判定（见 loadIssueContext），
  // stakeholder_type 只表示其在分歧中的利益相关方角色，枚举不含 facilitator，故默认为 resident。
  const memberInsert = admin
    .from("issue_members")
    .insert({ issue_id: issue.id, user_id: user.id, stakeholder_type: "resident" });
  const roomInsert = admin.from("meeting_rooms").insert({ issue_id: issue.id, room_type: "main" });
  const [memberResult, roomResult] = await Promise.all([memberInsert, roomInsert]);
  if (memberResult.error || roomResult.error) {
    return NextResponse.json(
      { error: (memberResult.error ?? roomResult.error)?.message ?? "FAILED_TO_INIT_ISSUE" },
      { status: 500 },
    );
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "issue_created",
    target_type: "issue",
    target_id: issue.id,
    metadata: { template_type: template, initial_stage: initialStage, case_template_id: caseTemplate?.id ?? null },
  });

  // 第六十一阶段：资源冲突确认留痕——用户点过“已知晓，仍要创建”后，把当时看到的冲突一并记录
  const acknowledgement = body.conflict_acknowledgement as
    | { conflicts?: unknown; pool_warning?: unknown }
    | undefined;
  if (acknowledgement && Array.isArray(acknowledgement.conflicts)) {
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "issue_conflict_acknowledged",
      target_type: "issue",
      target_id: issue.id,
      metadata: {
        conflicts: acknowledgement.conflicts.slice(0, 10),
        pool_warning:
          typeof acknowledgement.pool_warning === "string" ? acknowledgement.pool_warning.slice(0, 500) : null,
      },
    });
  }

  // 议题归属到发起人当前社区，保证多社区隔离
  await setIssueCommunity(admin, issue.id, user.id, communityId);
  // 在社区大群生成“议题已发起”卡片，感兴趣成员自行点击加入（不自动拉全小区）
  await postIssueLaunchCard(admin, { actorId: user.id, communityId, issue: { id: issue.id as string, title } });

  if (emergency) {
    const reason = emergencyReasonText(
      typeof body.emergency_reason === "string" ? body.emergency_reason : (description ?? "")
    );
    await declareEmergency(admin, {
      issueId: issue.id,
      actorId: user.id,
      communityId,
      title,
      reason,
      building: null,
    });
    // 高优先级红点：通知中心会把 emergency_declared 标成紧急类型
    await admin.from("room_messages").insert({
      issue_id: issue.id,
      sender_id: null,
      message_type: "system",
      body: emergencyNotice(title),
      payload: {
        kind: "emergency_declared",
        host_ai: true,
        author_name: "小议",
        urgency: "critical",
        reason,
      },
    });
  }

  // 议题可见范围：全小区 / 指定楼栋
  await setIssueScope(admin, {
    issueId: issue.id,
    actorId: user.id,
    scope: scopeCheck.scope,
    buildings: scopeCheck.buildings,
  });

  // 预算上限（可选）：用于方案包预算估算与资源池占用，写入 audit_logs 不新增列
  const budgetAmount = Number(body.budget ?? caseTemplate?.budget);
  if (Number.isFinite(budgetAmount) && budgetAmount > 0 && budgetAmount <= 100000000) {
    await setIssueBudget(admin, issue.id, user.id, Math.round(budgetAmount));
  }

  // 极简表决：把投票定义写入系统消息，供投票接口读取
  if (pollConfig) {
    await admin.from("room_messages").insert({
      issue_id: issue.id,
      sender_id: user.id,
      message_type: "system",
      body: `发起极简表决：${pollConfig.question}`,
      payload: {
        kind: "poll_definition",
        question: pollConfig.question,
        options: pollConfig.options,
        multi: pollConfig.multi,
        host_ai: false,
      },
    });
  }

  // 案例模板：写入开场说明与预设量化指标；不预置立场、投票或共识结论
  if (caseTemplate) {
    const { error: seedError } = await admin.from("room_messages").insert([
      {
        issue_id: issue.id,
        sender_id: user.id,
        message_type: "system",
        body: caseTemplate.briefing,
        payload: {
          kind: "case_template_briefing",
          author_name: "居委会 · 案例模板",
          host_ai: false,
          case_template_id: caseTemplate.id,
          template_title: caseTemplate.title,
        },
      },
      {
        issue_id: issue.id,
        sender_id: user.id,
        message_type: "system",
        body: `案例模板已预设 ${caseTemplate.metrics.length} 个可量化指标，进入立场表达阶段后可直接滑动到真实底线。`,
        payload: {
          kind: "interest_metrics",
          author_name: "小议 · 案例模板",
          host_ai: true,
          source: "case_template",
          case_template_id: caseTemplate.id,
          metrics: caseTemplate.metrics,
        },
      },
    ]);
    if (seedError) {
      console.error("[issues] case template seed failed", seedError.message);
    }
  }

  return NextResponse.json(
    {
      issue: {
        ...issue,
        community_id: communityId,
        scope: scopeCheck.scope,
        buildings: scopeCheck.buildings,
      },
      community_id: communityId,
    },
    { status: 201 }
  );
}
