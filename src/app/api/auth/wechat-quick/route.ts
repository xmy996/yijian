import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity, setUserCommunity } from "@/lib/server/community-store";
import { isWeChatUA, normalizePhoneTail, wechatAccountEmail } from "@/lib/wechat";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { resolveDisplayName } from "@/lib/privacy";


/**
 * 微信环境极速体验（模拟，不接真实微信 SDK）：
 * 昵称 + 手机尾号四位，生成/复用一个 wx-xxxx@wechat.yijian.local 账号，
 * 返回邮箱与一次性密码，由前端用 Supabase Auth 正常登录。
 */
export async function POST(request: Request) {
  const userAgent = request.headers.get("user-agent") ?? "";
  const demoHeader = request.headers.get("x-yijian-wechat-demo");
  if (!isWeChatUA(userAgent) && demoHeader !== "1") {
    return NextResponse.json(
      { error: "WECHAT_ONLY", message: "极速体验仅限微信内打开；普通浏览器请使用邮箱登录。" },
      { status: 403 }
    );
  }

  let body: { nickname?: unknown; phone_tail?: unknown; issue_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const nickname = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 20) : "";
  const phoneTail = normalizePhoneTail(body.phone_tail);
  if (!nickname) {
    return NextResponse.json({ error: "NICKNAME_REQUIRED", message: "请填写一个称呼，例如“张大爷”。" }, { status: 400 });
  }
  if (!phoneTail) {
    return NextResponse.json(
      { error: "PHONE_TAIL_INVALID", message: "请填写手机号后四位（用于区分同名居民）。" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const email = wechatAccountEmail(phoneTail);
  const password = `wx-${crypto.randomUUID()}`;

  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 500 });
  const existing = list?.users.find((item) => item.email?.toLowerCase() === email);

  let userId = existing?.id ?? null;
  if (userId) {
    const { data: updated, error } = await admin.auth.admin.updateUserById(userId, {
      password,
      user_metadata: { display_name: nickname },
    });
    if (error) {
      return NextResponse.json({ error: "WECHAT_ACCOUNT_FAILED", message: error.message }, { status: 500 });
    }
    userId = updated.user.id;
  } else {
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: nickname },
    });
    if (error || !created.user) {
      return NextResponse.json(
        { error: "WECHAT_ACCOUNT_FAILED", message: error?.message ?? "创建极速体验账号失败" },
        { status: 500 }
      );
    }
    userId = created.user.id;
  }

  await admin
    .from("profiles")
    .upsert({ id: userId, display_name: nickname, role: "resident" }, { onConflict: "id" });

  let issueId: string | null = null;
  if (typeof body.issue_id === "string" && /^[0-9a-fA-F-]{36}$/.test(body.issue_id)) {
    const { data: issue } = await admin.from("issues").select("id").eq("id", body.issue_id).maybeSingle();
    if (issue) {
      issueId = issue.id;
      // 一步直达：跟随议题所属社区；只有已通过该小区大群审批的用户才可直接进议题群
      const map = await getIssueCommunityMap(admin, [issue.id]);
      const targetCommunity = resolveIssueCommunity(issue.id, map);
      await setUserCommunity(admin, userId, targetCommunity);
      const membership = await getCommunityMembership(admin, userId, targetCommunity);
      if (membership === "joined") {
        const { data: joined, error: joinError } = await admin
          .from("issue_members")
          .upsert(
            { issue_id: issue.id, user_id: userId, stakeholder_type: "resident" },
            { onConflict: "issue_id,user_id", ignoreDuplicates: true }
          )
          .select("user_id");
        if (!joinError && (joined?.length ?? 0) > 0) {
          await admin.from("room_messages").insert({
            issue_id: issue.id,
            sender_id: userId,
            message_type: "system",
            body: `『${resolveDisplayName(nickname, userId)}』加入了议题。`,
          });
        }
      }
    }
  }

  // 第六十九阶段：不再默认自动加入阳光花园；极速进入后需在消息工作区选择小区并申请加入

  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: "wechat_quick_join",
    target_type: "profile",
    target_id: userId,
    metadata: { nickname, phone_tail: phoneTail, issue_id: issueId },
  });

  return NextResponse.json({
    email,
    password,
    display_name: nickname,
    issue_id: issueId,
    is_new: !existing,
  });
}
