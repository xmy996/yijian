/* eslint-disable no-console */
/**
 * 议见知识库真实种子脚本：读取 seed/kb-seed.json，对每条内容调用硅基流动 Embedding 生成 1024 维向量，
 * 幂等写入 Supabase kb_entries。不会在代码中硬编码任何密钥；全部从 .env.local / .env 读取。
 *
 * 运行：npm run seed:kb
 * 前置：.env.local 配置 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY /
 *      EMBEDDING_API_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL / EMBEDDING_DIMENSIONS
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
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
const embeddingBase = process.env.EMBEDDING_API_BASE_URL;
const embeddingKey = process.env.EMBEDDING_API_KEY;
const embeddingModel = process.env.EMBEDDING_MODEL;
const expectedDims = Number(process.env.EMBEDDING_DIMENSIONS ?? 1024);

if (!url || !serviceRoleKey) {
  console.error("缺少 NEXT_PUBLIC_SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY，请在 .env.local 配置后重试。");
  process.exit(1);
}
if (!embeddingBase || !embeddingKey || !embeddingModel) {
  console.error("缺少 EMBEDDING_API_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL，无法生成向量。");
  process.exit(1);
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// 同一条政策页（同一 source_ref）可能包含多个不同条文，不能用 source_ref 作为去重键。
// 用 layer + title + source_ref 生成稳定 UUID v5，保证每条内容独立成行，且重复运行幂等。
function stableId(entry) {
  const hash = crypto
    .createHash("sha1")
    .update(`${entry.layer}\n${entry.title}\n${entry.source_ref}`)
    .digest();
  const bytes = Array.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // UUID version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function embed(text) {
  const response = await fetch(`${embeddingBase.replace(/\/$/, "")}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${embeddingKey}` },
    body: JSON.stringify({ model: embeddingModel, input: text, encoding_format: "float" }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Embedding 请求失败（HTTP ${response.status}）：${detail.slice(0, 240)}`);
  }
  const payload = await response.json();
  const vector = payload?.data?.[0]?.embedding;
  if (!Array.isArray(vector)) throw new Error("Embedding 响应缺少向量数据");
  if (vector.length !== expectedDims) {
    throw new Error(`向量维度 ${vector.length} 与期望 ${expectedDims} 不符，请检查 EMBEDDING_DIMENSIONS 与模型`);
  }
  return vector;
}

async function upsertEntry(entry) {
  if (!entry.layer || !entry.title || !entry.content || !entry.source_ref) {
    throw new Error(`条目缺少必要字段：${JSON.stringify(entry).slice(0, 120)}`);
  }
  const id = stableId(entry);
  const vector = await embed(`${entry.title}\n${entry.content}`);
  const embedding = `[${vector.join(",")}]`;
  const values = {
    id,
    layer: entry.layer,
    title: entry.title,
    content: entry.content,
    source_ref: entry.source_ref,
    community_id: entry.community_id ?? null,
    approved: entry.approved !== false,
    review_status: entry.review_status ?? "approved",
    embedding,
  };

  const { data: existing, error: findError } = await admin
    .from("kb_entries")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (findError) throw findError;

  const { error } = await admin.from("kb_entries").upsert(values, { onConflict: "id" });
  if (error) throw error;
  return { action: existing ? "updated" : "inserted", id };
}

async function main() {
  const seedPath = path.join(process.cwd(), "seed", "kb-seed.json");
  if (!fs.existsSync(seedPath)) {
    console.error(`找不到种子数据：${seedPath}`);
    process.exit(1);
  }
  const entries = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  if (!Array.isArray(entries) || entries.length === 0) {
    console.error("seed/kb-seed.json 不是非空数组");
    process.exit(1);
  }

  // 先清理旧种子行：历史版本按 (layer, source_ref) 去重，会把同一政策页的多个条文折叠成一行。
  // 这里按种子文件出现过的 source_ref 删除旧行，再用稳定 id 逐条写入，保证多条文各自独立成行。
  const seedRefs = [...new Set(entries.map((e) => e.source_ref))];
  const { error: deleteError } = await admin.from("kb_entries").delete().in("source_ref", seedRefs);
  if (deleteError) throw deleteError;

  console.log(`开始灌入 ${entries.length} 条知识库条目（${embeddingModel}，${expectedDims} 维）…`);
  let inserted = 0;
  let updated = 0;
  for (const [index, entry] of entries.entries()) {
    process.stdout.write(`  [${index + 1}/${entries.length}] ${entry.layer} · ${entry.title} … `);
    try {
      const result = await upsertEntry(entry);
      if (result.action === "inserted") inserted += 1;
      else updated += 1;
      console.log(result.action);
    } catch (error) {
      console.log(`失败：${error.message || error}`);
      throw error;
    }
  }

  const { count, error: countError } = await admin
    .from("kb_entries")
    .select("id", { count: "exact", head: true })
    .eq("approved", true);
  if (countError) throw countError;

  console.log("知识库种子灌入完成：");
  console.log(`  新增 ${inserted} 条，更新 ${updated} 条`);
  console.log(`  当前 kb_entries 已批准条目总数：${count}`);
  console.log("  可在议见厅搜索“加装电梯 费用分摊 / 相邻权 采光 / 表决比例”验证向量检索命中。");
}

main().catch((error) => {
  console.error("知识库种子灌入失败：", error.message || error);
  if (error.code === "42501" || String(error.message).includes("permission denied for table")) {
    console.error("请先在 Supabase SQL Editor 执行 supabase/migrations/0007_cloud_grants.sql，再重新运行。");
  }
  process.exitCode = 1;
});
