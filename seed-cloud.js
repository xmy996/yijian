/* eslint-disable no-console */
const fs = require("node:fs");
const path = require("node:path");
const { createClient } = require("@supabase/supabase-js");

function loadEnvFile(filename) {
  const filePath = path.join(process.cwd(), filename);
  if (!fs.existsSync(filePath)) return;

  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    process.env[match[1]] = value;
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) {
  console.error("缺少 NEXT_PUBLIC_SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY，请在 .env.local 中配置后重试。");
  process.exit(1);
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const IDS = {
  demoIssue: "10000000-0000-4000-8000-000000000001",
  practiceIssue: "10000000-0000-4000-8000-000000000002",
  demoRoom: "20000000-0000-4000-8000-000000000001",
  practiceRoom: "20000000-0000-4000-8000-000000000002",
  framing: "30000000-0000-4000-8000-000000000001",
  divergence: "30000000-0000-4000-8000-000000000002",
  card1: "40000000-0000-4000-8000-000000000001",
  card2: "40000000-0000-4000-8000-000000000002",
  bundle1: "50000000-0000-4000-8000-000000000001",
  bundle2: "50000000-0000-4000-8000-000000000002",
};

const PASSWORD = "123456";
const ACCOUNTS = [
  { email: "test1@yijian.com", displayName: "测试居民一", role: "facilitator" },
  { email: "test2@yijian.com", displayName: "测试居民二", role: "resident" },
];

async function findUser(email) {
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const user = data.users.find((item) => item.email?.toLowerCase() === email.toLowerCase());
    if (user) return user;
    if (data.users.length < 200) return null;
    page += 1;
  }
}

async function ensureUser(account) {
  const existing = await findUser(account.email);
  if (existing) {
    const { data, error } = await admin.auth.admin.updateUserById(existing.id, {
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { ...existing.user_metadata, display_name: account.displayName },
    });
    if (error) throw error;
    return data.user;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: account.email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: account.displayName },
  });
  if (error) throw error;
  return data.user;
}

async function insertIfMissing(table, id, values) {
  const { data, error } = await admin.from(table).select("id").eq("id", id).maybeSingle();
  if (error) throw error;
  if (data) return false;
  const { error: insertError } = await admin.from(table).insert({ id, ...values });
  if (insertError && insertError.code !== "23505") throw insertError;
  return true;
}

async function ensureIssue({ id, title, description, createdBy }) {
  const existing = await insertIfMissing("issues", id, {
    title,
    description,
    template_type: "elevator",
    created_by: createdBy,
    current_stage: "DRAFT",
    consensus_threshold: 0.7,
  });
  const { data, error } = await admin.from("issues").select("*").eq("id", id).single();
  if (error) throw error;
  return { ...data, isNew: existing };
}

async function ensureMemberships(issueId, users) {
  for (const user of users) {
    const { error } = await admin.from("issue_members").upsert(
      { issue_id: issueId, user_id: user.id, stakeholder_type: "resident" },
      { onConflict: "issue_id,user_id" }
    );
    if (error) throw error;
  }
}

async function advance(issueId, nextStage, actorId) {
  const { error } = await admin.rpc("advance_issue_stage", {
    p_issue_id: issueId,
    p_next_stage: nextStage,
    p_actor: actorId,
    p_metadata: { source: "seed-cloud" },
  });
  if (error) throw error;
}

async function ensureDemoIssue(users) {
  const [host, resident] = users;
  let issue = await ensureIssue({
    id: IDS.demoIssue,
    title: "云端演示：3号楼加装电梯",
    description: "高层住户希望改善出行，低层住户关注费用、采光、噪音与后续维保。",
    createdBy: host.id,
  });
  await ensureMemberships(issue.id, users);
  await insertIfMissing("meeting_rooms", IDS.demoRoom, { issue_id: issue.id, room_type: "main" });

  if (issue.current_stage === "DRAFT") {
    await advance(issue.id, "FRAMING", host.id);
    issue.current_stage = "FRAMING";
  }

  if (issue.current_stage === "FRAMING") {
    await insertIfMissing("issue_framings", IDS.framing, {
      issue_id: issue.id,
      stage_version: 1,
      stakeholders: [
        { type: "high_floor_residents", label: "高层住户" },
        { type: "low_floor_residents", label: "低层住户" },
        { type: "property", label: "物业与业委会" },
      ],
      suggested_rules: {
        consensus_threshold: 0.7,
        minority_opinions_required: true,
        user_confirmation_required: true,
      },
      framing_summary: "围绕是否加装、费用与责任分配、工程信息核实展开；AI 不替任何相关方作决定。",
    });
    await insertIfMissing("divergence_maps", IDS.divergence, {
      issue_id: issue.id,
      stage_version: 1,
      nodes: [
        {
          description: "是否加装电梯，以及共同决策需要满足哪些程序条件",
          involved_parties: ["高层住户", "低层住户", "业主委员会"],
          divergence_type: "principle",
        },
        {
          description: "初装、补偿与后续维保费用如何在不同楼层之间分担",
          involved_parties: ["高层住户", "低层住户", "物业"],
          divergence_type: "distribution",
        },
        {
          description: "楼体结构、采光与噪音影响是否已有可核实的评估",
          involved_parties: ["全体住户", "物业", "专业评估机构"],
          divergence_type: "missing_info",
        },
      ],
    });
    await advance(issue.id, "POSITIONING", host.id);
    issue.current_stage = "POSITIONING";
  }

  const cards = [
    {
      id: IDS.card1,
      user: host,
      authorName: ACCOUNTS[0].displayName,
      position: "支持加装电梯，前提是费用按楼层受益系数分摊，并明确后续维保责任。",
      reasons: "高层住户出行需求较强，但费用和责任应在施工前说清楚，避免后续争议。",
      boundaries: [
        "建设与维保费用按楼层受益系数分摊",
        "施工前完成楼体结构与采光影响评估",
        "施工时段限定为工作日 8:30—17:30",
      ],
    },
    {
      id: IDS.card2,
      user: resident,
      authorName: ACCOUNTS[1].displayName,
      position: "不反对加装，但需要低层补偿方案，并确认采光、噪音和维保责任。",
      reasons: "低层使用需求较少，施工和运行可能影响采光与休息，相关成本不应转嫁给低层。",
      boundaries: [
        "低层住户不承担初装费用",
        "对受影响低层住户设置一次性补偿",
        "电梯维保费用不得从低层住户物业费中额外扣除",
      ],
    },
  ];

  if (issue.current_stage === "POSITIONING") {
    for (const card of cards) {
      await insertIfMissing("position_cards", card.id, {
        issue_id: issue.id,
        user_id: card.user.id,
        position: card.position,
        reasons: card.reasons,
        acceptable_boundaries: card.boundaries,
        status: "published",
        round_number: 1,
        confirmed_by_user_at: new Date().toISOString(),
      });
    }
    await advance(issue.id, "HYBRIDIZING", host.id);
    issue.current_stage = "HYBRIDIZING";
  }

  if (issue.current_stage !== "HYBRIDIZING") {
    throw new Error(`演示议题当前处于 ${issue.current_stage}，脚本不会绕过状态机强行重置。`);
  }

  const bundles = [
    {
      id: IDS.bundle1,
      bundle_label: "方案包 A：楼层系数分摊 + 低层补偿",
      satisfies: [
        { card_id: IDS.card1, condition: cards[0].boundaries[0] },
        { card_id: IDS.card2, condition: cards[1].boundaries[0] },
        { card_id: IDS.card2, condition: cards[1].boundaries[1] },
      ],
      unmet: [{ card_id: IDS.card1, condition: cards[0].boundaries[2] }],
    },
    {
      id: IDS.bundle2,
      bundle_label: "方案包 B：先评估施工影响 + 维保费用隔离",
      satisfies: [
        { card_id: IDS.card1, condition: cards[0].boundaries[1] },
        { card_id: IDS.card1, condition: cards[0].boundaries[2] },
        { card_id: IDS.card2, condition: cards[1].boundaries[2] },
      ],
      unmet: [{ card_id: IDS.card2, condition: cards[1].boundaries[1] }],
    },
  ];

  for (const bundle of bundles) {
    await insertIfMissing("proposal_bundles", bundle.id, {
      issue_id: issue.id,
      bundle_label: bundle.bundle_label,
      satisfies: bundle.satisfies,
      unmet: bundle.unmet,
      basis: [],
    });
  }

  const messages = [
    ["60000000-0000-4000-8000-000000000001", host.id, "system", "云端演示议题已建立，以下内容为可重复初始化的演示数据。", {}],
    ["60000000-0000-4000-8000-000000000002", host.id, "text", "我希望先把分摊规则和维保责任说明白，再讨论具体施工安排。", {}],
    ["60000000-0000-4000-8000-000000000003", resident.id, "text", "我关注低层采光和噪音，也愿意在影响可核实、责任可落实的前提下继续讨论。", {}],
  ];
  for (const card of cards) {
    messages.push([
      card.id === IDS.card1 ? "60000000-0000-4000-8000-000000000004" : "60000000-0000-4000-8000-000000000005",
      card.user.id,
      "position_card",
      card.position,
      {
        kind: "position_card",
        card_id: card.id,
        status: "published",
        position: card.position,
        reasons: card.reasons,
        acceptable_boundaries: card.boundaries,
        author_id: card.user.id,
        author_name: card.authorName,
      },
    ]);
  }
  for (const [index, bundle] of bundles.entries()) {
    messages.push([
      index === 0 ? "60000000-0000-4000-8000-000000000006" : "60000000-0000-4000-8000-000000000007",
      host.id,
      "proposal_bundle",
      bundle.bundle_label,
      { kind: "proposal_bundle", bundle_id: bundle.id, bundle_label: bundle.bundle_label, basis: [] },
    ]);
  }
  for (const [id, senderId, messageType, body, payload] of messages) {
    await insertIfMissing("room_messages", id, {
      issue_id: issue.id,
      sender_id: senderId,
      message_type: messageType,
      body,
      payload,
    });
  }

  return issue;
}

async function ensurePracticeIssue(users) {
  const [host] = users;
  const issue = await ensureIssue({
    id: IDS.practiceIssue,
    title: "双端联调：电梯施工时段立场表达",
    description: "两个测试账号均为成员，可在此现场创建、确认并发布立场卡，验证 Realtime 双端同步。",
    createdBy: host.id,
  });
  await ensureMemberships(issue.id, users);
  await insertIfMissing("meeting_rooms", IDS.practiceRoom, { issue_id: issue.id, room_type: "main" });

  let stage = issue.current_stage;
  if (stage === "DRAFT") {
    await advance(issue.id, "FRAMING", host.id);
    stage = "FRAMING";
  }
  if (stage === "FRAMING") {
    await advance(issue.id, "POSITIONING", host.id);
    stage = "POSITIONING";
  }
  await insertIfMissing("room_messages", "60000000-0000-4000-8000-000000000101", {
    issue_id: issue.id,
    sender_id: host.id,
    message_type: "system",
    body: "双端联调议题已就绪：请分别登录 test1 和 test2，发送消息并发布各自的立场卡。",
    payload: { kind: "cloud_practice" },
  });
  return { ...issue, current_stage: stage };
}

async function main() {
  console.log("正在连接 Supabase 并初始化云端演示数据…");
  const users = [];
  for (const account of ACCOUNTS) {
    const user = await ensureUser(account);
    users.push(user);
    const { error: profileError } = await admin.from("profiles").upsert({
      id: user.id,
      display_name: account.displayName,
      role: account.role,
      age_mode: "standard",
    });
    if (profileError) throw profileError;
    const { error: negotiationError } = await admin.from("negotiation_profiles").upsert({
      user_id: user.id,
      value_tags: ["务实", "公平优先", "程序正义"],
      concern_domains: ["加装电梯", "公共空间"],
      expression_style: "facts_first",
      proxy_signal_enabled: false,
      updated_at: new Date().toISOString(),
    });
    if (negotiationError) throw negotiationError;
  }

  const demo = await ensureDemoIssue(users);
  const practice = await ensurePracticeIssue(users);
  await insertIfMissing("audit_logs", "70000000-0000-4000-8000-000000000001", {
    actor_id: users[0].id,
    action: "cloud_demo_seeded",
    target_type: "issue",
    target_id: demo.id,
    metadata: { demo_issue_id: demo.id, practice_issue_id: practice.id },
  });

  console.log("云端种子数据已就绪：");
  console.log(`  test1@yijian.com / ${PASSWORD}`);
  console.log(`  test2@yijian.com / ${PASSWORD}`);
  console.log(`  主演示议题（${demo.current_stage}）：/issue/${demo.id}/room`);
  console.log(`  立场卡联调议题（${practice.current_stage}）：/issue/${practice.id}/room`);
}

main().catch((error) => {
  console.error("云端种子初始化失败：", error.message || error);
  if (error.code === "42501" || String(error.message).includes("permission denied for table")) {
    console.error("请先在 Supabase SQL Editor 执行 supabase/migrations/0007_cloud_grants.sql，再重新运行本脚本。");
  }
  process.exitCode = 1;
});
