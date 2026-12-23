/**
 * 议见 · 第一批小修云端一次性清洗脚本（2026-12-22）
 *
 * 处理两件事：
 * 1) A2：议题 da105357 中同一发送者 + 同一被代对象 + 60 秒内 + 相同 action 的重复“代·李阿姨”表态，保留最早一条，其余删除；
 * 2) A3：room_messages 中含「未命名议题」的催办/提醒消息，按 issues.title → 最近消息摘要（≤20字）→「本议题」顺序替换。
 *
 * 安全措施：
 * - 默认 dry-run，只打印将处理的行，不写数据库；
 * - 设置 CONFIRM_CLEANUP=yes 才执行删除/更新；
 * - 执行前把涉及行的完整 JSON 备份到系统临时目录（os.tmpdir()）。
 *
 * 运行方式（工作区根目录）：
 *   node docs/cleanup-first-batch-20261222.mjs
 *   CONFIRM_CLEANUP=yes node docs/cleanup-first-batch-20261222.mjs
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
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const ISSUE_ID = 'da105357-d9bd-4b1b-ad8f-c9fe376e88c1';
const UNTITLED = '未命名议题';
const FALLBACK_TITLE = '本议题';
const dryRun = process.env.CONFIRM_CLEANUP !== 'yes';

function normalizeTitle(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text && text !== UNTITLED ? text : '';
}
function summaryOf(body, max = 20) {
  if (typeof body !== 'string') return '';
  const text = body.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max).join('')}…`;
}
function onBehalfKey(payload) {
  const id = payload?.on_behalf_of_id ?? payload?.on_behalf_of_user_id ?? payload?.on_behalf_of_name;
  return typeof id === 'string' ? id.trim() : '';
}
function actionKey(row) {
  const payload = row.payload ?? {};
  if (typeof payload.action === 'string' && payload.action.trim()) return payload.action.trim();
  if (payload.quick_stance === true || payload.kind === 'quick_stance') {
    return `quick_stance:${String(payload.stance ?? '')}`;
  }
  if (typeof payload.kind === 'string' && payload.kind.trim()) return `${row.message_type}:${payload.kind.trim()}`;
  return String(row.message_type ?? '');
}
function replaceUntitled(value, replacement) {
  if (typeof value === 'string') return value.split(UNTITLED).join(replacement);
  if (Array.isArray(value)) return value.map((item) => replaceUntitled(item, replacement));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceUntitled(v, replacement)]));
  }
  return value;
}

const { data: allMessages, error: msgErr } = await sb
  .from('room_messages')
  .select('id, issue_id, sender_id, message_type, body, payload, created_at')
  .order('created_at', { ascending: true })
  .limit(5000);
if (msgErr) throw msgErr;

/* ---------------- A2：重复代发表态 ---------------- */
const scoped = (allMessages ?? []).filter((row) => row.issue_id === ISSUE_ID);
const buckets = new Map();
const duplicateIds = [];
for (const row of scoped) {
  const onBehalf = onBehalfKey(row.payload);
  if (!row.sender_id || !onBehalf) continue;
  const key = `${row.sender_id}::${onBehalf}::${actionKey(row)}`;
  const list = buckets.get(key) ?? [];
  const t = new Date(row.created_at).getTime();
  const dup = list.find((item) => Math.abs(new Date(item.created_at).getTime() - t) <= 60_000);
  if (dup) duplicateIds.push(row.id);
  else list.push(row);
  buckets.set(key, list);
}
const duplicateRows = scoped.filter((row) => duplicateIds.includes(row.id));
console.log('===== A2 重复代发表态（议题 da105357） =====');
console.log('疑似重复行数:', duplicateRows.length);
for (const row of duplicateRows) {
  console.log(' -', row.id, row.created_at, row.body);
}

/* ---------------- A3：含「未命名议题」的消息 ---------------- */
const untitledRows = (allMessages ?? []).filter((row) => {
  const bodyHit = typeof row.body === 'string' && row.body.includes(UNTITLED);
  const payloadHit = JSON.stringify(row.payload ?? {}).includes(UNTITLED);
  return bodyHit || payloadHit;
});
console.log('\n===== A3 含「未命名议题」的消息 =====');
console.log('命中行数:', untitledRows.length);
const issueIds = [...new Set(untitledRows.map((row) => row.issue_id).filter(Boolean))];
const titleByIssue = new Map();
for (const issueId of issueIds) {
  const { data: issue } = await sb.from('issues').select('id, title').eq('id', issueId).maybeSingle();
  let title = normalizeTitle(issue?.title);
  if (!title) {
    const latest = (allMessages ?? [])
      .filter((row) => row.issue_id === issueId && row.id !== undefined && typeof row.body === 'string')
      .slice()
      .reverse()
      .find((row) => summaryOf(row.body, 20));
    title = latest ? summaryOf(latest.body, 20) : '';
  }
  titleByIssue.set(issueId, title || FALLBACK_TITLE);
}
const untitledUpdates = untitledRows.map((row) => {
  const replacement = titleByIssue.get(row.issue_id) || FALLBACK_TITLE;
  return {
    id: row.id,
    issue_id: row.issue_id,
    replacement,
    old: row,
    next: {
      body: replaceUntitled(row.body, replacement),
      payload: replaceUntitled(row.payload ?? {}, replacement),
    },
  };
});
for (const item of untitledUpdates) {
  console.log(' -', item.id, '→ 替换为「' + item.replacement + '」');
  console.log('   旧 body:', item.old.body);
  console.log('   新 body:', item.next.body);
}

if (dryRun) {
  console.log('\n[DRY RUN] 未设置 CONFIRM_CLEANUP=yes，未修改云端数据。');
  process.exit(0);
}

if (duplicateIds.length === 0 && untitledUpdates.length === 0) {
  console.log('\n没有需要清洗的数据。');
  process.exit(0);
}

const backupDir = os.tmpdir();
const backupFile = path.join(backupDir, `yijian-cleanup-first-batch-${Date.now()}.json`);
fs.writeFileSync(
  backupFile,
  JSON.stringify(
    {
      created_at: new Date().toISOString(),
      a2_duplicate_rows: duplicateRows,
      a3_untitled_updates: untitledUpdates.map((item) => ({
        id: item.id,
        issue_id: item.issue_id,
        replacement: item.replacement,
        old: item.old,
        next: item.next,
      })),
    },
    null,
    2
  ),
  'utf8'
);
console.log('\n已备份到:', backupFile);

if (duplicateIds.length > 0) {
  const { error } = await sb.from('room_messages').delete().in('id', duplicateIds);
  if (error) throw error;
  console.log('A2 已删除重复行:', duplicateIds.length);
}
for (const item of untitledUpdates) {
  const { error } = await sb
    .from('room_messages')
    .update({ body: item.next.body, payload: item.next.payload })
    .eq('id', item.id);
  if (error) throw error;
}
console.log('A3 已更新含「未命名议题」的行:', untitledUpdates.length);
