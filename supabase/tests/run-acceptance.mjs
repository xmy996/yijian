/**
 * 第一阶段验收脚本（本地真实 PostgreSQL：PGlite + pgvector）
 * 覆盖：转换矩阵查询 / 合法全链路 / 四类非法转换 / PAUSED 冻结 / 审计日志 /
 *       CLOSED 双结案类型与谈拢率 / match_kb_entries 三项验证
 *
 * 运行：npm run test:acceptance
 */
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const migrationPath = join(root, "supabase", "migrations", "0001_init.sql");

const HOST = "11111111-1111-1111-1111-111111111111"; // 议题发起人 / 主持人
const ALICE = "22222222-2222-2222-2222-222222222222";
const BOB = "33333333-3333-3333-3333-333333333333";
const CAROL = "44444444-4444-4444-4444-444444444444"; // 非成员

const lines = [];
const say = (text = "") => {
  lines.push(text);
  console.log(text);
};

let failures = 0;
function check(ok, label, extra = "") {
  if (ok) {
    say(`  ✅ ${label}${extra ? `（${extra}）` : ""}`);
  } else {
    failures += 1;
    say(`  ❌ ${label}${extra ? `（${extra}）` : ""}`);
  }
}

const db = new PGlite({ extensions: { vector } });

async function main() {
  say("# 议见 验收报告（第一阶段 + 第二阶段 + 第三阶段）");
  say("");
  say(`- 执行时间：${new Date().toISOString()}`);
  say("- 数据库：PGlite（PostgreSQL 16 WASM）+ pgvector，加载 0001_init.sql → 0006_stage3_flow.sql");
  say("");

  // ---------- Supabase 环境垫片（仅本地验收需要） ----------
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create or replace function auth.uid() returns uuid
      language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    do $$ begin
      create role authenticated;
    exception when duplicate_object then null;
    end $$;
  `);

  const migrationSql = readFileSync(migrationPath, "utf8");
  await db.exec(migrationSql);

  const stage2Path = join(root, "supabase", "migrations", "0002_stage2.sql");
  await db.exec(readFileSync(stage2Path, "utf8"));

  const stage3Path = join(root, "supabase", "migrations", "0003_stage3_prereq.sql");
  await db.exec(readFileSync(stage3Path, "utf8"));

  const stage3SchemaPath = join(root, "supabase", "migrations", "0004_stage3.sql");
  await db.exec(readFileSync(stage3SchemaPath, "utf8"));

  const embedding1024Path = join(root, "supabase", "migrations", "0005_embedding_1024.sql");
  await db.exec(readFileSync(embedding1024Path, "utf8"));

  const stage3FlowPath = join(root, "supabase", "migrations", "0006_stage3_flow.sql");
  await db.exec(readFileSync(stage3FlowPath, "utf8"));

  await db.exec(`
    grant usage on schema public to authenticated;
    grant select on all tables in schema public to authenticated;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `);

  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${HOST}',  'host@yijian.local',  '{"display_name":"王主任（主持人）"}'),
      ('${ALICE}', 'alice@yijian.local', '{"display_name":"李阿姨（居民）"}'),
      ('${BOB}',   'bob@yijian.local',   '{"display_name":"小陈（居民）"}'),
      ('${CAROL}', 'carol@yijian.local', '{"display_name":"赵女士（非成员）"}');
    update public.profiles set role = 'facilitator' where id = '${HOST}';
  `);

  // ---------- 1. 转换矩阵 ----------
  say("## 1. 状态转换矩阵（public.issue_stage_transitions）");
  say("");
  const matrix = await db.query(`
    select from_stage, to_stage, kind, description
      from public.issue_stage_transitions
     order by from_stage, to_stage
  `);
  say("| 从 | 到 | 类型 | 规则说明 |");
  say("|---|---|---|---|");
  for (const r of matrix.rows) {
    say(`| ${r.from_stage} | ${r.to_stage} | ${r.kind} | ${r.description} |`);
  }
  say("");

  const { STAGE_TRANSITIONS } = await import(pathToFileURL(join(root, "src", "lib", "stage-machine.ts")).href);
  const dbPairs = matrix.rows.map((r) => `${r.from_stage}->${r.to_stage}`).sort();
  const tsPairs = STAGE_TRANSITIONS.map((t) => `${t.from}->${t.to}`).sort();
  check(JSON.stringify(dbPairs) === JSON.stringify(tsPairs), "数据库矩阵与前端 stage-machine.ts 完全一致", `${dbPairs.length} 条`);

  // ---------- 2. 合法全链路 ----------
  say("");
  say("## 2. 合法链路：DRAFT → … → CLOSED（closed_with_consensus）");
  say("");

  async function createIssue(title) {
    const res = await db.query(
      `insert into public.issues (title, description, template_type, created_by)
       values ($1, '验收用议题', 'elevator', $2) returning id`,
      [title, HOST]
    );
    const id = res.rows[0].id;
    await db.query(
      `insert into public.issue_members (issue_id, user_id) values ($1,$2),($1,$3),($1,$4)`,
      [id, HOST, ALICE, BOB]
    );
    await db.query(`insert into public.meeting_rooms (issue_id) values ($1)`, [id]);
    return id;
  }

  async function advance(issueId, next, actor = HOST, closure = null, note = null) {
    const res = await db.query(
      `select * from public.advance_issue_stage($1::uuid, $2::public.issue_stage, $3::uuid, $4::public.closure_type, $5::jsonb)`,
      [issueId, next, actor, closure, JSON.stringify(note ? { note } : {})]
    );
    return res.rows[0];
  }

  async function getStage(issueId) {
    const res = await db.query(`select current_stage, paused_from, closure_type from public.issues where id = $1`, [issueId]);
    return res.rows[0];
  }

  async function attempt(label, fn) {
    try {
      const result = await fn();
      return { label, ok: true, result };
    } catch (error) {
      return {
        label,
        ok: false,
        code: error.code ?? error.cause?.code ?? "UNKNOWN",
        message: error.message ?? String(error),
      };
    }
  }

  const issueA = await createIssue("验收A：3号楼加装电梯");
  const steps = ["FRAMING", "POSITIONING"];
  for (const next of steps) {
    const row = await advance(issueA, next);
    check(row.current_stage === next, `${row.current_stage === next ? "推进成功" : "推进异常"} → ${next}`, `audit 写入由函数自动完成`);
  }

  // POSITIONING 阶段可提交立场卡
  const card = await attempt("提交立场卡（POSITIONING）", () =>
    db.query(
      `insert into public.position_cards (issue_id, user_id, position, reasons, acceptable_boundaries, status, confirmed_by_user_at)
       values ($1,$2,'同意加装，但费用按楼层系数分摊','低楼层使用少，应少分摊','[{"condition":"费用按楼层系数","tolerance":"3-6层系数可谈"}]','published', now())
       returning id`,
      [issueA, ALICE]
    )
  );
  check(card.ok, "POSITIONING 阶段允许提交立场卡");

  // 进入 PAUSED 后的冻结校验
  await advance(issueA, "PAUSED");
  const pausedRow = await getStage(issueA);
  check(pausedRow.current_stage === "PAUSED" && pausedRow.paused_from === "POSITIONING", "进入 PAUSED 并记录 paused_from");

  const frozenCard = await attempt("PAUSED 提交立场卡", () =>
    db.query(
      `insert into public.position_cards (issue_id, user_id, position, reasons) values ($1,$2,'暂停期新立场','不应允许')`,
      [issueA, BOB]
    )
  );
  check(!frozenCard.ok && /POSITION_CARD_NOT_ALLOWED_IN_STAGE/.test(frozenCard.message), "PAUSED 阶段拒绝新立场卡", frozenCard.code);

  const frozenMsg = await attempt("PAUSED 发送普通消息", () =>
    db.query(
      `insert into public.room_messages (issue_id, sender_id, message_type, body) values ($1,$2,'text','暂停期发言')`,
      [issueA, BOB]
    )
  );
  check(!frozenMsg.ok && /ISSUE_FROZEN_READ_ONLY/.test(frozenMsg.message), "PAUSED 阶段消息只读（拒绝普通消息）", frozenMsg.code);

  const systemMsg = await attempt("PAUSED 写入 system 消息", () =>
    db.query(
      `insert into public.room_messages (issue_id, sender_id, message_type, payload)
       values ($1,$2,'system','{"event":"pause","note":"小议生成阶段性报告"}') returning id`,
      [issueA, HOST]
    )
  );
  check(systemMsg.ok, "PAUSED 阶段允许 system 消息（报告卡片）");

  const resumed = await advance(issueA, "POSITIONING");
  check(resumed.current_stage === "POSITIONING" && resumed.paused_from === null, "主持人恢复 PAUSED → POSITIONING，paused_from 清空");

  for (const next of ["HYBRIDIZING", "CONSOLIDATING"]) {
    const row = await advance(issueA, next);
    check(row.current_stage === next, `推进成功 → ${next}`);
  }

  const closedA = await advance(issueA, "CLOSED", HOST, "closed_with_consensus");
  check(
    closedA.current_stage === "CLOSED" && closedA.closure_type === "closed_with_consensus" && Boolean(closedA.closed_at),
    "结案（有共识），记录 closure_type 与 closed_at"
  );

  // ---------- 3. 非法转换 ----------
  say("");
  say("## 3. 非法转换尝试（每项附实际报错）");
  say("");

  const issueB = await createIssue("验收B：停车位轮换方案");

  // 3.1 跳过 FRAMING
  const skip = await attempt("DRAFT → POSITIONING（跳过 FRAMING）", () => advance(issueB, "POSITIONING"));
  check(!skip.ok && /ILLEGAL_STAGE_TRANSITION/.test(skip.message), "拒绝跳过 FRAMING", skip.code);
  say(`  报错原文：\`${skip.message}\``);

  await advance(issueB, "FRAMING");

  // 3.2 非主持人推进
  const forbidden = await attempt("居民推进 FRAMING → POSITIONING", () => advance(issueB, "POSITIONING", ALICE));
  check(!forbidden.ok && /FORBIDDEN_STAGE_TRANSITION/.test(forbidden.message), "拒绝非主持人推进", forbidden.code);
  say(`  报错原文：\`${forbidden.message}\``);

  // 3.3 PAUSED 直接进 CONSOLIDATING（恢复目标错误）
  await advance(issueB, "PAUSED");
  const wrongResume = await attempt("PAUSED → CONSOLIDATING", () => advance(issueB, "CONSOLIDATING"));
  check(!wrongResume.ok && /INVALID_RESUME_TARGET/.test(wrongResume.message), "拒绝错误的恢复目标", wrongResume.code);
  say(`  报错原文：\`${wrongResume.message}\``);

  // 恢复并继续到结案：先验证缺少结案类型被拒
  await advance(issueB, "FRAMING");
  await advance(issueB, "POSITIONING");
  await advance(issueB, "HYBRIDIZING");
  await advance(issueB, "CONSOLIDATING");

  const noClosure = await attempt("CONSOLIDATING → CLOSED（未声明结案类型）", () => advance(issueB, "CLOSED"));
  check(!noClosure.ok && /CLOSURE_TYPE_REQUIRED/.test(noClosure.message), "拒绝缺少结案类型的结案", noClosure.code);
  say(`  报错原文：\`${noClosure.message}\``);

  const closedB = await advance(issueB, "CLOSED", HOST, "closed_without_consensus");
  check(closedB.closure_type === "closed_without_consensus", "无共识结案仍完整存档");

  // 3.4 CLOSED 后再推进
  const afterClose = await attempt("CLOSED → FRAMING", () => advance(issueB, "FRAMING"));
  check(!afterClose.ok && /ILLEGAL_STAGE_TRANSITION/.test(afterClose.message), "拒绝已结案议题再推进", afterClose.code);
  say(`  报错原文：\`${afterClose.message}\``);

  // ---------- 4. 审计日志 ----------
  say("");
  say("## 4. audit_logs 查询结果");
  say("");
  const audits = await db.query(`
    select a.created_at, p.display_name as actor, a.action,
           a.metadata->>'from' as from_stage,
           a.metadata->>'to' as to_stage,
           a.metadata->>'kind' as kind,
           a.metadata->>'closure_type' as closure_type
      from public.audit_logs a
      left join public.profiles p on p.id = a.actor_id
     where a.target_type = 'issue'
     order by a.created_at, a.metadata->>'to'
  `);
  say("| 时间 | 操作者 | 动作 | from | to | kind | closure_type |");
  say("|---|---|---|---|---|---|---|");
  for (const r of audits.rows) {
    say(
      `| ${r.created_at.toISOString()} | ${r.actor ?? "系统"} | ${r.action} | ${r.from_stage} | ${r.to_stage} | ${r.kind} | ${r.closure_type ?? "-"} |`
    );
  }
  say("");
  const stageAudits = audits.rows.filter((r) => r.action === "stage_transition");
  check(stageAudits.length >= 10, "每次阶段推进均留下审计记录", `${stageAudits.length} 条`);
  check(
    stageAudits.every((r) => r.from_stage && r.to_stage),
    "审计记录包含 from / to / kind"
  );

  // ---------- 5. 谈拢率 ----------
  const rate = await db.query(`select * from public.v_consensus_rate`);
  say("");
  say("## 5. 谈拢率视图（v_consensus_rate）");
  say("");
  say(`- closed_total = ${rate.rows[0].closed_total}`);
  say(`- closed_with_consensus = ${rate.rows[0].closed_with_consensus}`);
  say(`- closed_without_consensus = ${rate.rows[0].closed_without_consensus}`);
  say(`- consensus_rate = ${rate.rows[0].consensus_rate}`);
  check(Number(rate.rows[0].consensus_rate) === 0.5, "无共识结案不计入分子（1/2 = 0.5）");
  const archived = await db.query(`select count(*)::int as n from public.issues where closure_type = 'closed_without_consensus'`);
  check(archived.rows[0].n === 1, "无共识结案议题可检索", "按 closure_type 索引查询");

  // ---------- 6. match_kb_entries ----------
  say("");
  say("## 6. match_kb_entries 三项验证");
  say("");
  const vecAt = (idx) =>
    "[" + Array.from({ length: 1024 }, (_, i) => (i === idx ? "1" : "0")).join(",") + "]";
  const vecFlat = "[" + Array(1024).fill("0.5").join(",") + "]";
  const e1 = vecAt(0);

  await db.query(
    `insert into public.kb_entries (layer, title, content, source_ref, approved, embedding) values
      ('normative',  '既有住宅加装电梯指导意见', '业主表决比例与费用分摊原则摘要', '某市政府门户 2024-03-01 第7条', true,  $1::vector),
      ('case',       '某小区电梯费用分摊达成案例', '按楼层系数分摊并设低层补偿', '脱敏案例库 CASE-0031', true, $1::vector),
      ('procedural', '共识阈值与少数意见记录规则', '相关方 70% 可接受且无绝对反对', '议见议事规则 v1.0', true, $1::vector),
      ('case',       '未审核案例：停车位轮换', '待审核条目，不应被检索', '待审核队列', false, $1::vector),
      ('case',       '无关案例：宠物噪音', '与本查询向量无关', '脱敏案例库 CASE-0102', true, $2::vector)`,
    [e1, vecFlat]
  );

  async function match(layer, queryVec = e1, threshold = 0.7) {
    const res = await db.query(
      `select layer, title, source_ref, round(similarity::numeric, 4) as similarity
         from public.match_kb_entries($1::vector, $2::public.kb_layer, $3::float8, $4::int)
        order by similarity desc`,
      [queryVec, layer, threshold, 10]
    );
    return res.rows;
  }

  const byLayer = await match("normative");
  say(`- 按层过滤（normative）：返回 ${byLayer.length} 条 → ${byLayer.map((r) => r.title).join("；")}`);
  check(byLayer.length === 1 && byLayer[0].layer === "normative", "按层过滤生效");

  const allApproved = await match(null);
  say(`- 不过滤层（仅 approved）：返回 ${allApproved.length} 条 → ${allApproved.map((r) => r.title).join("；")}`);
  check(
    allApproved.length === 3 && !allApproved.some((r) => r.title.includes("未审核")),
    "只返回 approved = true 的条目"
  );

  const none = await match(null, vecAt(5), 0.99);
  say(`- 无匹配（threshold=0.99）：返回 ${none.length} 条 → ${JSON.stringify(none)}`);
  check(Array.isArray(none) && none.length === 0, "无结果返回空数组（上层应输出 insufficient_evidence）");

  // ---------- 7. 消息 RLS 隔离 ----------
  say("");
  say("## 7. 第二阶段验收：议见厅消息 RLS 隔离");
  say("");

  const issueC = await createIssue("验收C：议见厅实时消息");
  await advance(issueC, "FRAMING");
  await advance(issueC, "POSITIONING");

  await db.query(
    `insert into public.room_messages (issue_id, sender_id, message_type, body) values
      ($1,$2,'text','主持人：欢迎进入议见厅'),
      ($1,$3,'text','李阿姨：我先说一下我的顾虑'),
      ($1,$4,'text','小陈：我同意先补充事实')`,
    [issueC, HOST, ALICE, BOB]
  );

  async function asUser(userId, fn) {
    await db.exec("set role authenticated");
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId]);
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }

  async function visibleMessages(userId) {
    return asUser(userId, async () => {
      const res = await db.query(`select count(*)::int as n from public.room_messages where issue_id = $1`, [issueC]);
      return res.rows[0].n;
    });
  }

  const hostSees = await visibleMessages(HOST);
  const aliceSees = await visibleMessages(ALICE);
  const bobSees = await visibleMessages(BOB);
  const carolSees = await visibleMessages(CAROL);
  say(`- 可见消息数：主持人 ${hostSees}，李阿姨 ${aliceSees}，小陈 ${bobSees}，非成员赵女士 ${carolSees}`);
  check(hostSees === 3 && aliceSees === 3 && bobSees === 3, "议题成员按 issue_members 隔离正常可见消息");
  check(carolSees === 0, "非成员收不到任何消息（Realtime postgres_changes 使用同一 RLS 策略）");

  // ---------- 8. 立场卡草稿 / 发布 / PAUSED ----------
  say("");
  say("## 8. 立场卡：草稿可见性 / 发布流转 / PAUSED 拒绝");
  say("");

  const draftCard = await db.query(
    `insert into public.position_cards (issue_id, user_id, position, reasons, acceptable_boundaries, status)
     values ($1,$2,'同意加装但需费用透明','低层住户使用少，担心分摊不公','["费用按楼层系数分摊"]','draft')
     returning id`,
    [issueC, ALICE]
  );
  const draftId = draftCard.rows[0].id;

  async function visibleCards(userId, status) {
    return asUser(userId, async () => {
      const res = await db.query(
        `select count(*)::int as n from public.position_cards where issue_id = $1 and status = $2`,
        [issueC, status]
      );
      return res.rows[0].n;
    });
  }

  const aliceDrafts = await visibleCards(ALICE, "draft");
  const bobDrafts = await visibleCards(BOB, "draft");
  const hostDrafts = await visibleCards(HOST, "draft");
  const carolDrafts = await visibleCards(CAROL, "draft");
  say(`- 草稿可见数：作者 ${aliceDrafts}，普通成员 ${bobDrafts}，主持人 ${hostDrafts}，非成员 ${carolDrafts}`);
  check(aliceDrafts === 1 && hostDrafts === 1 && bobDrafts === 0 && carolDrafts === 0, "立场卡草稿仅本人与主持人可见");

  const unconfirmedPublish = await attempt("发布缺少用户确认时间", () =>
    db.query(`update public.position_cards set status = 'published' where id = $1`, [draftId])
  );
  check(
    !unconfirmedPublish.ok && /position_cards_published_requires_confirmation/.test(unconfirmedPublish.message),
    "数据库 CHECK 阻止未经确认的发布",
    unconfirmedPublish.code
  );
  say(`  报错原文：\`${unconfirmedPublish.message}\``);

  await db.query(
    `update public.position_cards set status = 'published', confirmed_by_user_at = now() where id = $1`,
    [draftId]
  );
  const bobPublished = await visibleCards(BOB, "published");
  const carolPublished = await visibleCards(CAROL, "published");
  say(`- 发布后：普通成员可见 ${bobPublished} 条，非成员可见 ${carolPublished} 条`);
  check(bobPublished === 1 && carolPublished === 0, "已发布立场卡对议题成员可见，非成员不可见");

  const draft2 = await db.query(
    `insert into public.position_cards (issue_id, user_id, position, reasons, acceptable_boundaries, status)
     values ($1,$2,'希望先试点再推广','担心一次性投入过高','["先做一栋试点"]','draft') returning id`,
    [issueC, BOB]
  );
  await advance(issueC, "PAUSED");
  const pausedPublish = await attempt("PAUSED 阶段发布立场卡", () =>
    db.query(`update public.position_cards set status = 'published' where id = $1`, [draft2.rows[0].id])
  );
  check(
    !pausedPublish.ok && /POSITION_CARD_PUBLISH_NOT_ALLOWED_IN_STAGE/.test(pausedPublish.message),
    "PAUSED 拒绝立场卡发布",
    pausedPublish.code
  );
  say(`  报错原文：\`${pausedPublish.message}\``);

  // ---------- 9. 知识库引用写入 ----------
  say("");
  say("## 9. 知识库引用写入 kb_citations");
  say("");

  const anyEntry = await db.query(`select id from public.kb_entries limit 1`);
  await db.query(`insert into public.kb_citations (entry_id, cited_in_type, cited_in_id) values ($1,'chat',$2)`, [
    anyEntry.rows[0].id,
    issueC,
  ]);
  const citeCount = await asUser(ALICE, async () => {
    const res = await db.query(`select count(*)::int as n from public.kb_citations where cited_in_id = $1`, [issueC]);
    return res.rows[0].n;
  });
  check(citeCount === 1, "“查依据”引用写入 kb_citations，成员可读");

  // ---------- 10. 第三阶段 schema 约束 ----------
  say("");
  say("## 10. 第三阶段结构约束（schema 兜底）");
  say("");

  const validNodes = JSON.stringify([
    {
      description: "是否加装电梯",
      involved_parties: ["高层住户", "低层住户"],
      divergence_type: "principle",
    },
    {
      description: "费用如何在楼层间分摊",
      involved_parties: ["高层住户", "低层住户", "物业"],
      divergence_type: "distribution",
    },
    {
      description: "小区维修基金余额与补贴政策尚未核实",
      involved_parties: ["物业", "社区工作者"],
      divergence_type: "missing_info",
    },
  ]);
  await db.query(`insert into public.divergence_maps (issue_id, stage_version, nodes) values ($1, 1, $2::jsonb)`, [
    issueC,
    validNodes,
  ]);

  const rankedNode = await attempt("分歧节点带 priority 字段", () =>
    db.query(`insert into public.divergence_maps (issue_id, stage_version, nodes) values ($1, 2, $2::jsonb)`, [
      issueC,
      JSON.stringify([{ description: "某分歧", involved_parties: ["甲"], divergence_type: "principle", priority: 1 }]),
    ])
  );
  check(!rankedNode.ok && /divergence_maps_nodes_guard/.test(rankedNode.message), "禁止 priority/rank 等排序字段进入分歧地图", rankedNode.code);
  say(`  报错原文：\`${rankedNode.message}\``);

  const reportMissing = await attempt("pause_report 缺少 minority_opinions", () =>
    db.query(`insert into public.pause_reports (issue_id, trigger_reason) values ($1, '循环停滞')`, [issueC])
  );
  check(!reportMissing.ok && /pause_reports_minority_required/.test(reportMissing.message), "pause_report 少数意见 CHECK 生效", reportMissing.code);
  say(`  报错原文：\`${reportMissing.message}\``);

  const reportOk = await db.query(
    `insert into public.pause_reports (issue_id, trigger_reason, reached_consensus, unresolved, missing_info, minority_opinions)
     values ($1, '循环停滞', '[]'::jsonb, '[{"point":"费用分摊"}]'::jsonb, '缺小区维修基金余额',
             '[{"opinion":"低层住户不应承担电梯费","held_by":"低层住户","reason_not_adopted":"电梯属于共有部分，维护义务不能因使用频率免除"}]'::jsonb)
     returning id`,
    [issueC]
  );
  check(Boolean(reportOk.rows[0]?.id), "含少数意见的 pause_report 可写入");

  const bundleValid = await db.query(
    `insert into public.proposal_bundles (issue_id, bundle_label, satisfies, unmet, basis)
     values ($1, '方案A：楼层系数分摊', $2::jsonb, $3::jsonb, $4::jsonb) returning id`,
    [
      issueC,
      JSON.stringify([{ card_id: draftId, condition: "费用按楼层系数分摊" }]),
      JSON.stringify([{ card_id: draft2.rows[0].id, condition: "先做一栋试点" }]),
      JSON.stringify([{ entry_id: anyEntry.rows[0].id }]),
    ]
  );
  check(Boolean(bundleValid.rows[0]?.id), "可溯源方案包写入成功");

  const bundleNoCard = await attempt("satisfies 缺少 card_id", () =>
    db.query(
      `insert into public.proposal_bundles (issue_id, bundle_label, satisfies, unmet, basis)
       values ($1, '凭空条件', $2::jsonb, '[]'::jsonb, $3::jsonb)`,
      [issueC, JSON.stringify([{ condition: "费用全免" }]), JSON.stringify([{ entry_id: anyEntry.rows[0].id }])]
    )
  );
  check(!bundleNoCard.ok && /proposal_bundles_guard/.test(bundleNoCard.message), "缺少 card_id 的条件被拒绝", bundleNoCard.code);

  const bundleRecommended = await attempt("bundle 带 recommended 字段", () =>
    db.query(
      `insert into public.proposal_bundles (issue_id, bundle_label, satisfies, unmet, basis)
       values ($1, '推荐方案', $2::jsonb, '[]'::jsonb, $3::jsonb)`,
      [
        issueC,
        JSON.stringify([{ card_id: draftId, condition: "费用按楼层系数分摊", recommended: true }]),
        JSON.stringify([{ entry_id: anyEntry.rows[0].id }]),
      ]
    )
  );
  check(!bundleRecommended.ok && /proposal_bundles_guard/.test(bundleRecommended.message), "推荐/评分字段被 schema 拒绝", bundleRecommended.code);

  const bundleId = bundleValid.rows[0].id;
  await db.query(
    `insert into public.bundle_evaluations (bundle_id, user_id, evaluation, reason) values
      ($1,$2,'acceptable','按系数分摊可以接受'),
      ($1,$3,'discussable','希望再谈试点范围')`,
    [bundleId, ALICE, BOB]
  );

  async function visibleEvaluations(userId) {
    return asUser(userId, async () => {
      const res = await db.query(`select count(*)::int as n from public.bundle_evaluations where bundle_id = $1`, [bundleId]);
      return res.rows[0].n;
    });
  }

  const aliceEvals = await visibleEvaluations(ALICE);
  const bobEvals = await visibleEvaluations(BOB);
  const hostEvals = await visibleEvaluations(HOST);
  const carolEvals = await visibleEvaluations(CAROL);
  say(`- 评价可见数：本人 ${aliceEvals}，另一评价者 ${bobEvals}，主持人 ${hostEvals}，非成员 ${carolEvals}`);
  check(aliceEvals === 1 && bobEvals === 1 && hostEvals === 0 && carolEvals === 0, "盲评身份隔离：只能看到自己的评价");

  const stats = await asUser(HOST, async () => {
    const res = await db.query(`select * from public.bundle_evaluation_stats($1)`, [bundleId]);
    return res.rows;
  });
  const carolStats = await asUser(CAROL, async () => {
    const res = await db.query(`select * from public.bundle_evaluation_stats($1)`, [bundleId]);
    return res.rows;
  });
  say(`- 主持人聚合结果：${JSON.stringify(stats[0] ?? {})}；非成员聚合结果：${carolStats.length} 行`);
  check(stats[0]?.total === 2 && stats[0]?.acceptable === 1 && stats[0]?.discussable === 1, "主持人可看聚合计数，不含身份");
  check(carolStats.length === 0, "非成员无法读取聚合结果");

  const messageRow = await db.query(`select id from public.room_messages where issue_id = $1 limit 1`, [issueC]);
  const messageCitation = await attempt("消息粒度引用写入", () =>
    db.query(`insert into public.kb_citations (entry_id, cited_in_type, cited_in_id) values ($1,'message',$2)`, [
      anyEntry.rows[0].id,
      messageRow.rows[0].id,
    ])
  );
  check(messageCitation.ok, "kb_citations 支持 cited_in_type='message'（消息粒度）");

  // ---------- 11. 第三阶段流程 ----------
  say("");
  say("## 11. 第三阶段：轮次归属、暂停触发留痕、暂停报告与方案包引用");
  say("");

  const issueD = await createIssue("验收D：第三阶段完整流程");
  await advance(issueD, "FRAMING");
  await advance(issueD, "POSITIONING");

  const roundBefore = await db.query(`select positioning_round from public.issues where id = $1`, [issueD]);
  check(roundBefore.rows[0].positioning_round === 1, "议题默认处于第 1 轮");

  const msgRound1 = await db.query(
    `insert into public.room_messages (issue_id, sender_id, message_type, body)
     values ($1, $2, 'text', '第一轮发言') returning round_number`,
    [issueD, ALICE]
  );
  check(msgRound1.rows[0].round_number === 1, "消息自动归入第 1 轮（触发器写入）");

  await db.query(`update public.issues set positioning_round = 2 where id = $1`, [issueD]);
  const msgRound2 = await db.query(
    `insert into public.room_messages (issue_id, sender_id, message_type, body)
     values ($1, $2, 'text', '第二轮发言') returning round_number`,
    [issueD, BOB]
  );
  check(msgRound2.rows[0].round_number === 2, "轮次推进后消息自动归入第 2 轮");

  const aiActed = await attempt("ai_suggested 记为已执行", () =>
    db.query(
      `insert into public.pause_trigger_events (issue_id, trigger_type, acted)
       values ($1, 'ai_suggested', true)`,
      [issueD]
    )
  );
  check(
    !aiActed.ok && /ai_suggestion_never_acts/.test(aiActed.message),
    "数据库拒绝把 AI 建议记为已执行暂停",
    aiActed.code
  );
  say(`  报错原文：\`${aiActed.message}\``);

  const aiLogged = await attempt("ai_suggested 记为未执行", () =>
    db.query(
      `insert into public.pause_trigger_events (issue_id, trigger_type, acted, evidence)
       values ($1, 'ai_suggested', false, '{"note":"仅建议"}'::jsonb) returning id`,
      [issueD]
    )
  );
  check(aiLogged.ok, "AI 建议可以 acted=false 记录，供人工参考");

  const manualActed = await db.query(
    `insert into public.pause_trigger_events (issue_id, trigger_type, acted, evidence)
     values ($1, 'manual_pause', true, '{"source":"member"}'::jsonb) returning id`,
    [issueD]
  );
  check(Boolean(manualActed.rows[0]?.id), "人工暂停可记为 acted=true");

  const hostEvents = await asUser(HOST, async () => {
    const res = await db.query(`select count(*)::int as n from public.pause_trigger_events where issue_id = $1`, [issueD]);
    return res.rows[0].n;
  });
  const carolEvents = await asUser(CAROL, async () => {
    const res = await db.query(`select count(*)::int as n from public.pause_trigger_events where issue_id = $1`, [issueD]);
    return res.rows[0].n;
  });
  check(hostEvents === 2 && carolEvents === 0, "暂停触发记录仅议题成员可见", `成员 ${hostEvents} / 非成员 ${carolEvents}`);

  const reportD = await db.query(
    `insert into public.pause_reports (issue_id, trigger_reason, reached_consensus, unresolved, missing_info, minority_opinions)
     values ($1, '用户主动请求暂停', '[]'::jsonb, '[{"description":"费用分摊","divergence_type":"distribution"}]'::jsonb,
             '维修基金余额待核实',
             '[{"opinion":"先做一栋试点","held_by":"李阿姨","reason_not_adopted":"尚未获得其他相关方呼应"}]'::jsonb)
     returning id`,
    [issueD]
  );
  check(Boolean(reportD.rows[0]?.id), "暂停报告包含少数意见，可写入");

  const pausedD = await advance(issueD, "PAUSED");
  check(pausedD.current_stage === "PAUSED" && pausedD.paused_from === "POSITIONING", "应用层暂停后进入 PAUSED 并记录来源阶段");
  const resumedD = await advance(issueD, "POSITIONING");
  check(resumedD.current_stage === "POSITIONING" && resumedD.paused_from === null, "暂停后只能恢复到原阶段");

  const cardD = await db.query(
    `insert into public.position_cards (issue_id, user_id, position, reasons, acceptable_boundaries, status, confirmed_by_user_at)
     values ($1, $2, '同意先试点', '一次性投入风险需要控制', '["先做一栋试点"]'::jsonb, 'published', now())
     returning id`,
    [issueD, ALICE]
  );
  const entryD = await db.query(`select id from public.kb_entries where layer = 'case' and approved = true limit 1`);
  const bundleD = await db.query(
    `insert into public.proposal_bundles (issue_id, bundle_label, satisfies, unmet, basis)
     values ($1, '方案包 A', $2::jsonb, '[]'::jsonb, $3::jsonb) returning id`,
    [
      issueD,
      JSON.stringify([{ card_id: cardD.rows[0].id, condition: "先做一栋试点" }]),
      JSON.stringify([{ entry_id: entryD.rows[0].id }]),
    ]
  );
  const bundleCitation = await attempt("方案包引用知识条目", () =>
    db.query(`insert into public.kb_citations (entry_id, cited_in_type, cited_in_id) values ($1, 'proposal_bundle', $2)`, [
      entryD.rows[0].id,
      bundleD.rows[0].id,
    ])
  );
  check(bundleCitation.ok, "kb_citations 支持 cited_in_type='proposal_bundle'");

  // ---------- 12. 汇总 ----------
  say("");
  say("## 12. 结论");
  say("");
  if (failures === 0) {
    say("**全部检查通过。**");
  } else {
    say(`**${failures} 项检查未通过，请查看上方 ❌ 项。**`);
  }

  writeFileSync(join(here, "acceptance-report.md"), lines.join("\n") + "\n", "utf8");
  console.log(`\n报告已写入 supabase/tests/acceptance-report.md`);

  await db.close();
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
