-- =============================================================
-- 议见 0009_community_model_configs.sql
-- 第三十三阶段：社区级 BYOK（自带密钥）。
-- 每个社区可配置自己的 OpenAI 兼容生成模型与 Embedding 模型。
-- 安全底线：API Key 绝不明文返回前端。
--   1. api_key 列以 AES-256-GCM 密文存储（应用层加解密，密钥在服务端 env）。
--   2. 本 revoke + RLS 禁掉 anon / authenticated 对该表的直接读取，
--      只有 service_role（Next.js 服务端）能访问；前端一律走 /api/community/model-config，
--      该接口只返回 has_xxx_key + xxx_key_masked，从不返回明文。
-- 在 Supabase SQL Editor 以 postgres 执行。
-- =============================================================

create table if not exists public.community_model_configs (
  id                  uuid primary key default gen_random_uuid(),
  community_id        text not null unique,
  -- 生成模型（对话 / JSON 结构化输出）
  llm_base_url        text,
  llm_api_key         text,  -- 密文
  llm_model           text,
  -- Embedding 模型（知识库向量检索）
  embedding_base_url  text,
  embedding_api_key   text,  -- 密文
  embedding_model     text,
  updated_at          timestamptz not null default now(),
  created_at          timestamptz not null default now()
);

comment on table public.community_model_configs is
  '社区级自带模型配置（BYOK）。api_key 列为 AES-256-GCM 密文，仅服务端可解密；前端禁止直读。';
comment on column public.community_model_configs.community_id is
  '关联 src/lib/community.ts 中的社区 id（sunshine_garden / custom:...），文本类型，无外键。';
comment on column public.community_model_configs.llm_api_key is
  'AES-256-GCM 密文。更换 Key 时由应用层重新加密写入。';
comment on column public.community_model_configs.embedding_api_key is
  'AES-256-GCM 密文。';

create index if not exists idx_community_model_configs_community_id
  on public.community_model_configs (community_id);

-- 敏感表：默认就不给 anon / authenticated 任何权限（再显式 revoke 一次兜底）。
alter table public.community_model_configs enable row level security;
revoke all on table public.community_model_configs from anon, authenticated;

-- 不建任何 allow policy：即使 RLS 被误改，authenticated 也查不到行（default deny）。
-- service_role 绕过 RLS，但仍需显式授权（0007 的 "all tables" 不覆盖后建表）。
grant all privileges on table public.community_model_configs to service_role;
