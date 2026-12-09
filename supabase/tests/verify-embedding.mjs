// 真实 Embedding 检索验证（当前供应商：硅基流动 BAAI/bge-m3，1024 维）。
// 前置：在 .env.local 填入 EMBEDDING_API_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL。
// 用法：node supabase/tests/verify-embedding.mjs
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";

const root = process.cwd();

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = value;
    }
  }
}

loadEnv();

const base = process.env.EMBEDDING_API_BASE_URL;
const key = process.env.EMBEDDING_API_KEY;
const model = process.env.EMBEDDING_MODEL;
const dimensions = Number(process.env.EMBEDDING_DIMENSIONS ?? 1024);
const SCHEMA_DIMENSION = 1024;

if (!base || !key || !model) {
  console.error("❌ 未配置 Embedding：请在 .env.local 写入 EMBEDDING_API_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL");
  process.exit(2);
}
if (dimensions !== SCHEMA_DIMENSION) {
  console.error(`❌ EMBEDDING_DIMENSIONS=${dimensions}，与迁移 0005 的 vector(${SCHEMA_DIMENSION}) 不一致，拒绝继续`);
  process.exit(2);
}

async function embed(input) {
  const response = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, input, encoding_format: "float" }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Embedding 调用失败 ${response.status}: ${text.slice(0, 300)}`);
  }
  const payload = await response.json();
  const vector = payload?.data?.[0]?.embedding;
  if (!Array.isArray(vector)) throw new Error("Embedding 返回结构异常");
  if (vector.length !== SCHEMA_DIMENSION) throw new Error(`维度 ${vector.length} != ${SCHEMA_DIMENSION}`);
  return vector;
}

const seeds = [
  {
    layer: "normative",
    title: "既有住宅加装电梯的业主表决要求",
    content: "既有住宅加装电梯属于改建共有部分，需经参与表决专有部分面积四分之三以上且人数四分之三以上业主同意。",
    source_ref: "《民法典》第278条",
  },
  {
    layer: "case",
    title: "某小区加装电梯费用按楼层系数分摊案例",
    content: "某六层小区采用楼层系数分摊电梯建设费，一层不承担、二层系数0.5、逐层递增，低层住户对采光和噪音提出补偿要求，最终以一次性补偿协议达成共识。",
    source_ref: "案例库：CS-2024-018（脱敏）",
  },
  {
    layer: "procedural",
    title: "分歧暂停与阶段性报告规则",
    content: "同一分歧点连续三轮无新增有效信息时暂停议事，形成阶段性分歧报告，记录已达成的小共识、未解决矛盾与缺失信息。",
    source_ref: "议事规则模板 PR-03",
  },
];

const queryText = "加装电梯低层住户要求补偿，费用怎么分摊";

try {
  const db = new PGlite({ extensions: { vector } });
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
  await db.exec(readFileSync(join(root, "supabase", "migrations", "0001_init.sql"), "utf8"));
  await db.exec(readFileSync(join(root, "supabase", "migrations", "0005_embedding_1024.sql"), "utf8"));
  await db.exec(`
    grant usage on schema public to authenticated;
    grant select on all tables in schema public to authenticated;
  `);

  for (const seed of seeds) {
    const vector = await embed(`${seed.title}\n${seed.content}`);
    await db.query(
      `insert into public.kb_entries (layer, title, content, source_ref, approved, embedding)
       values ($1::public.kb_layer, $2, $3, $4, true, $5::vector)`,
      [seed.layer, seed.title, seed.content, seed.source_ref, `[${vector.join(",")}]`]
    );
  }
  console.log(`✅ 已写入 ${seeds.length} 条 ${SCHEMA_DIMENSION} 维种子（normative / case / procedural 各 1）`);

  const queryVector = await embed(queryText);
  const { rows } = await db.query(
    `select * from public.match_kb_entries($1::vector, null, 0.25, 5)`,
    [`[${queryVector.join(",")}]`]
  );

  if (rows.length === 0) {
    console.error("❌ 检索无结果，检查阈值或模型");
    process.exit(1);
  }
  for (const row of rows) {
    console.log(`- [${row.layer}] ${row.title} | similarity=${row.similarity.toFixed(4)} | source_ref=${row.source_ref}`);
  }
  const missingRef = rows.some((row) => !row.source_ref);
  if (missingRef) {
    console.error("❌ 存在 source_ref 为空的条目");
    process.exit(1);
  }
  console.log(`✅ ${SCHEMA_DIMENSION} 维检索通过：${rows.length} 条结果全部带 source_ref`);
  await db.close();
} catch (error) {
  console.error(`❌ 验证失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
