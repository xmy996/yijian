/**
 * 议见 · 云端演示库清理脚本（2026-12-21）
 *
 * 用途：把云端 Supabase 的「阳光花园」演示库清理为 5 条过程完整的示例议题。
 * 运行方式（在工作区根目录，读取 .env.local 中的 Supabase URL 与 service_role key）：
 *   CONFIRM_CLEANUP=yes node docs/cleanup-demo-20261221.mjs
 *
 * 安全措施：
 * 1. 未设置 CONFIRM_CLEANUP=yes 时只打印计划，不写数据库；
 * 2. 执行前把将删除/修改的议题、关联表、audit_logs 与待删账号备份到系统临时目录；
 * 3. 保留议题只做必要的展示名/测试字样清洗，不改业务规则字段。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')];
    })
);
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const KEEP = [
  'da105357-d9bd-4b1b-ad8f-c9fe376e88c1', // 3 号楼加装电梯费用分摊（立场卡/盲评/少数意见/任务）
  '553ba1f5-3716-403b-8a84-6806ae1b23c5', // 小区文明养宠公约（方案盲评、立场卡）
  '71c8770b-e4bc-4984-8ce7-9327a4815588', // 电动车充电桩选址（程序合规红线拦截）
  'c40ff724-a89c-4b60-83a3-42905ce296b9', // 停水检修时段表决（极简表决 + 异议保护/复议）
  'd607b384-1bd1-4fe7-959c-6d3e78b97ffe', // 非机动车充电桩选址表决（已结案证据指纹）
];
const DELETE_USER_EMAILS = [
  'p70a.20261219@example.com',
  'p69c.20261219@example.com',
  'xiaoming.p69.20261219@example.com',
  'p31demo@yijian.com',
  'wx-9171@wechat.yijian.local',
  'wx-1777@wechat.yijian.local',
  'wx-6677@wechat.yijian.local',
  'wx-8672@wechat.yijian.local',
  'wx-3801@wechat.yijian.local',
  'wx-9876@wechat.yijian.local',
];
const CHILD_TABLES = [
  'issue_members',
  'room_messages',
  'issue_framings',
  'divergence_maps',
  'position_cards',
  'pause_reports',
  'proposal_bundles',
  'trade_records',
  'consensus_cards',
  'tasks',
  'pause_trigger_events',
];

function label(id) {
  return id ? `${id.slice(0, 8)}…` : '-';
}
function sanitizeText(value) {
  if (typeof value !== 'string') return value;
  return value
    .replaceAll('测试居民一', '王主任')
    .replaceAll('测试居民二', '李阿姨')
    .replaceAll('微信测试大爷', '孙大爷')
    .replaceAll('乐观更新验证：', '补充意见：');
}
function sanitizeJson(value) {
  if (typeof value === 'string') return sanitizeText(value);
  if (Array.isArray(value)) return value.map(sanitizeJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitizeJson(v)]));
  }
  return value;
}

const dryRun = process.env.CONFIRM_CLEANUP !== 'yes';

const { data: allIssues, error: issueErr } = await sb
  .from('issues')
  .select('id,title,current_stage,closure_type,created_by,created_at,closed_at')
  .order('created_at', { ascending: false });
if (issueErr) throw issueErr;

// 议题归属：以 audit_logs.action=issue_community 为准，缺省归阳光花园
const { data: communityLogs } = await sb
  .from('audit_logs')
  .select('target_id, metadata')
  .eq('action', 'issue_community')
  .in('target_id', allIssues.map((i) => i.id));
const communityMap = new Map((communityLogs || []).map((row) => [row.target_id, row.metadata?.community_id || 'sunshine_garden']));
const communityOf = (id) => communityMap.get(id) || 'sunshine_garden';
const TEST_TITLE = /测试|验收|验证|p69|紧急|冷启动|阶段测试|对照测试/;
// 删除范围：阳光花园内非保留议题；其他小区只删标题命中的测试议题，避免误删别的小区正常议题
const deleteIssues = allIssues.filter(
  (i) => !KEEP.includes(i.id) && (communityOf(i.id) === 'sunshine_garden' || TEST_TITLE.test(i.title || ''))
);
const keepIssues = allIssues.filter((i) => KEEP.includes(i.id));
const deleteIds = deleteIssues.map((i) => i.id);
const { data: membersBefore } = await sb.from('issue_members').select('issue_id,user_id');
const participantsOf = (ids) => new Set((membersBefore || []).filter((m) => ids.includes(m.issue_id)).map((m) => m.user_id)).size;

console.log('===== 清理前 =====');
console.log('议题总数:', allIssues.length);
console.log('状态分布:', JSON.stringify(Object.fromEntries([...new Set(allIssues.map((i) => i.current_stage))].map((s) => [s, allIssues.filter((i) => i.current_stage === s).length]))));
console.log('结案分布:', JSON.stringify(Object.fromEntries([...new Set(allIssues.map((i) => i.closure_type || 'null'))].map((s) => [s, allIssues.filter((i) => (i.closure_type || 'null') === s).length]))));
console.log('参与人数（全部议题去重）:', participantsOf(allIssues.map((i) => i.id)));
console.log('\n将删除的议题:', deleteIssues.length);
for (const i of deleteIssues) console.log(' -', label(i.id), `[${communityOf(i.id)}]`, i.current_stage, i.closure_type || '-', i.title);
console.log('\n将保留的议题:', keepIssues.length);
for (const i of keepIssues) console.log(' +', label(i.id), `[${communityOf(i.id)}]`, i.current_stage, i.closure_type || '-', i.title);

if (dryRun) {
  console.log('\n[DRY RUN] 未设置 CONFIRM_CLEANUP=yes，未修改云端数据。');
  process.exit(0);
}

// ---------- 备份 ----------
const backup = {
  created_at: new Date().toISOString(),
  delete_issue_ids: deleteIds,
  keep_issue_ids: KEEP,
  issues: deleteIssues,
  tables: {},
  auth_users: [],
};
for (const table of CHILD_TABLES) {
  const { data, error } = await sb.from(table).select('*').in('issue_id', deleteIds);
  if (error) console.warn('backup skip', table, error.message);
  backup.tables[table] = data || [];
}
const deleteBundleIds = (backup.tables.proposal_bundles || []).map((b) => b.id);
if (deleteBundleIds.length) {
  const { data } = await sb.from('bundle_evaluations').select('*').in('bundle_id', deleteBundleIds);
  backup.tables.bundle_evaluations = data || [];
} else backup.tables.bundle_evaluations = [];
const { data: deleteAudits } = await sb.from('audit_logs').select('*').in('target_id', deleteIds);
backup.tables.audit_logs = deleteAudits || [];
const { data: authList } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
const toDeleteUsers = (authList?.users || []).filter((u) => DELETE_USER_EMAILS.includes(u.email || ''));
backup.auth_users = toDeleteUsers.map((u) => ({ id: u.id, email: u.email }));
const backupPath = path.join(os.tmpdir(), `yijian_demo_cleanup_backup_${Date.now()}.json`);
fs.writeFileSync(backupPath, JSON.stringify(backup));
console.log('\n已备份到:', backupPath, `(${fs.statSync(backupPath).size} bytes)`);

// ---------- 1. 删除非示例议题及关联数据 ----------
if (deleteBundleIds.length) {
  const { error } = await sb.from('bundle_evaluations').delete().in('bundle_id', deleteBundleIds);
  if (error) throw new Error('delete bundle_evaluations: ' + error.message);
}
for (const table of CHILD_TABLES) {
  const { error } = await sb.from(table).delete().in('issue_id', deleteIds);
  if (error) throw new Error(`delete ${table}: ${error.message}`);
  console.log('deleted from', table);
}
const { error: auditDelErr } = await sb.from('audit_logs').delete().in('target_id', deleteIds);
if (auditDelErr) throw new Error('delete issue audit_logs: ' + auditDelErr.message);
const { error: issueDelErr } = await sb.from('issues').delete().in('id', deleteIds);
if (issueDelErr) throw new Error('delete issues: ' + issueDelErr.message);
console.log('deleted issues:', deleteIds.length);

// ---------- 2. 修正 71c 结案类型（无有效投票证据，应为未达成共识）----------
const { error: closureErr } = await sb
  .from('issues')
  .update({ closure_type: 'closed_without_consensus' })
  .eq('id', '71c8770b-e4bc-4984-8ce7-9327a4815588');
if (closureErr) throw new Error('update 71c closure_type: ' + closureErr.message);

// ---------- 3. 保留议题消息清洗：去掉测试字样/旧测试名 ----------
for (const issueId of KEEP) {
  const { data: msgs, error } = await sb
    .from('room_messages')
    .select('id, body, payload')
    .eq('issue_id', issueId);
  if (error) throw error;
  for (const msg of msgs || []) {
    const nextBody = sanitizeText(msg.body);
    const nextPayload = sanitizeJson(msg.payload);
    if (nextBody !== msg.body || JSON.stringify(nextPayload) !== JSON.stringify(msg.payload)) {
      const { error: updErr } = await sb.from('room_messages').update({ body: nextBody, payload: nextPayload }).eq('id', msg.id);
      if (updErr) throw new Error('sanitize message: ' + updErr.message);
      console.log('sanitized message', msg.id.slice(0, 8));
    }
  }
}

// ---------- 4. 清理测试私信 ----------
const { data: dmLogs, error: dmErr } = await sb
  .from('audit_logs')
  .select('id, metadata')
  .eq('action', 'direct_message');
if (dmErr) throw dmErr;
const testDmIds = (dmLogs || [])
  .filter((row) => /测试居民|测试私信|微信测试大爷/.test(JSON.stringify(row.metadata || {})))
  .map((row) => row.id);
if (testDmIds.length) {
  const { error } = await sb.from('audit_logs').delete().in('id', testDmIds);
  if (error) throw new Error('delete test DMs: ' + error.message);
  console.log('deleted test DMs:', testDmIds.length);
}

// ---------- 4b. 清理指向已删除/测试议题的社区大群系统消息 ----------
const { data: groupLogs, error: groupErr } = await sb
  .from('audit_logs')
  .select('id, metadata, created_at')
  .eq('action', 'community_group_message');
if (groupErr) throw groupErr;
const staleGroupLogs = (groupLogs || []).filter((row) => {
  const meta = row.metadata || {};
  const body = String(meta.body || '');
  return /测试|验收|验证|p69|紧急|冷启动|阶段/.test(body) || (meta.issue_id && !KEEP.includes(meta.issue_id));
});
if (staleGroupLogs.length) {
  const groupBackupPath = path.join(os.tmpdir(), `yijian_group_message_backup_${Date.now()}.json`);
  fs.writeFileSync(groupBackupPath, JSON.stringify(staleGroupLogs));
  const { error } = await sb.from('audit_logs').delete().in('id', staleGroupLogs.map((row) => row.id));
  if (error) throw new Error('delete stale community_group_message: ' + error.message);
  console.log('deleted stale community_group_message:', staleGroupLogs.length, 'backup:', groupBackupPath);
}

// ---------- 5. 重命名仍带“测试”的保留账号 ----------
const { data: profiles } = await sb.from('profiles').select('id, display_name');
for (const p of profiles || []) {
  if (p.display_name === '微信测试大爷') {
    const { error } = await sb.from('profiles').update({ display_name: '孙大爷' }).eq('id', p.id);
    if (error) throw error;
    console.log('renamed wx-4321 to 孙大爷');
  }
}

// ---------- 6. 为“停水检修时段”补少数意见与复议窗口（演示数据）----------
const c40 = 'c40ff724-a89c-4b60-83a3-42905ce296b9';
const { data: existingPause } = await sb
  .from('pause_reports')
  .select('id')
  .eq('issue_id', c40)
  .limit(1)
  .maybeSingle();
if (!existingPause) {
  const { error: pauseErr } = await sb.from('pause_reports').insert({
    issue_id: c40,
    trigger_reason: '极简表决结果已产生，但部分上班族住户对停水时段有不同意见，需按制度留档少数意见。',
    reached_consensus: [
      { item: '停水检修时段定为上午 8:00-12:00', note: '2 位参与人全部投票，最高得票选项为上午时段。' },
    ],
    unresolved: [
      { item: '希望增加傍晚或周末检修时段', note: '本次表决选项只有上午/下午，该诉求未进入选项。' },
    ],
    missing_info: '水务检修队傍晚及周末排期是否可行，尚待物业核实。',
    minority_opinions: [
      {
        opinion: '希望把停水检修安排在傍晚或周末，避免工作日白天家中无人储水。',
        held_by: '部分上班族住户',
        reason_not_adopted: '本次表决仅提供上午/下午两个选项，且需配合水务检修队工作日排期。',
      },
    ],
  });
  if (pauseErr) throw new Error('insert c40 pause_report: ' + pauseErr.message);
  console.log('inserted c40 minority pause_report');
}
const recentClosedAt = '2026-12-20T08:38:51.047Z';
const { error: recentErr } = await sb.from('issues').update({ closed_at: recentClosedAt }).eq('id', c40);
if (recentErr) throw new Error('update c40 closed_at: ' + recentErr.message);

// ---------- 7. 删除测试 auth 账号 ----------
const deletedUsers = [];
for (const user of toDeleteUsers) {
  const { error } = await sb.auth.admin.deleteUser(user.id);
  if (error) {
    console.warn('delete user failed', user.email, error.message);
  } else {
    deletedUsers.push(user.email);
    console.log('deleted user', user.email);
  }
}

// ---------- 清理后统计 ----------
const { data: afterIssues } = await sb
  .from('issues')
  .select('id,title,current_stage,closure_type,created_by,created_at,closed_at')
  .order('created_at', { ascending: false });
const afterIds = (afterIssues || []).map((i) => i.id);
const { data: afterMembers } = await sb.from('issue_members').select('issue_id,user_id').in('issue_id', afterIds);
console.log('\n===== 清理后 =====');
console.log('议题总数:', (afterIssues || []).length);
console.log('状态分布:', JSON.stringify(Object.fromEntries([...new Set((afterIssues || []).map((i) => i.current_stage))].map((s) => [s, afterIssues.filter((i) => i.current_stage === s).length]))));
console.log('结案分布:', JSON.stringify(Object.fromEntries([...new Set((afterIssues || []).map((i) => i.closure_type || 'null'))].map((s) => [s, afterIssues.filter((i) => (i.closure_type || 'null') === s).length]))));
console.log('参与人数（保留议题去重）:', new Set((afterMembers || []).map((m) => m.user_id)).size);
console.log('删除测试账号:', deletedUsers.join(', ') || '（无）');
const afterSunshine = (afterIssues || []).filter((i) => communityOf(i.id) === 'sunshine_garden');
console.log('阳光花园议题数:', afterSunshine.length);
for (const i of afterSunshine) console.log(' +', i.id.slice(0, 8), i.current_stage, i.closure_type || '-', i.title);
console.log('其他小区保留议题:', (afterIssues || []).length - afterSunshine.length);
