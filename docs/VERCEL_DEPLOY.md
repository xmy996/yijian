# 议见 · Vercel 部署指南

本指南把「议见」从本地开发部署到公网（Vercel + 云端 Supabase）。
项目使用 Next.js App Router、Supabase（云端 Postgres / Auth / Realtime）、DeepSeek、硅基流动 Embedding，全部通过环境变量读取，无硬编码地址。

---

## 0. 前置条件

- 一个 GitHub 账号与一个空仓库（例如 `yijian`）。
- 一个 Vercel 账号（可用 GitHub 登录）。
- 云端 Supabase 项目已创建，且已执行 `supabase/migrations/0001`–`0007`（及后续迁移）。
- 本地 `.env.local` 已能正常 `npm run dev`。
- DeepSeek、硅基流动的 API Key。

> 说明：数据库、Auth、Realtime 都在 Supabase 云端，Vercel 只是托管 Next.js 前端与 API 路由，因此 Vercel 可直连 Supabase，无需自建数据库。

---

## 1. 把项目推到 GitHub

在项目根目录 `f:\Desktop\ai test\议见` 执行：

```bash
git init
git add .
git commit -m "feat: 议见 phase 9"
git branch -M main
git remote add origin https://github.com/<你的账号>/yijian.git
git push -u origin main
```

注意：
- 确认 `.gitignore` 已忽略 `.env.local`、`.next`、`node_modules`，**不要把密钥提交到仓库**。
- 如果仓库里误提交过 `.env.local`，请立即轮换 DeepSeek / 硅基流动 / Supabase 的密钥。

---

## 2. 在 Vercel 导入项目

1. 打开 <https://vercel.com/new>，选择 **Import Git Repository**，选中 `yijian`。
2. Framework Preset 会自动识别为 **Next.js**。
3. Build Command / Output 保持默认：`next build` / `.next`。
4. **先不要点 Deploy**，先在第 3 步配置环境变量。

---

## 3. 配置环境变量（Project → Settings → Environment Variables）

把下列变量加到 Production（建议同时加到 Preview / Development）。值从本地 `.env.local` 复制。

| 变量名 | 是否暴露前端 | 说明 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 是 | 云端 Supabase 项目 URL，如 `https://xxxx.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 是 | Supabase anon public key（可公开） |
| `SUPABASE_SERVICE_ROLE_KEY` | **否（仅服务端）** | Supabase service_role key，**绝不能加 `NEXT_PUBLIC_` 前缀** |
| `LLM_API_BASE_URL` | 否 | `https://api.deepseek.com/v1` |
| `LLM_API_KEY` | 否 | DeepSeek API Key |
| `LLM_MODEL` | 否 | `deepseek-chat` |
| `EMBEDDING_API_BASE_URL` | 否 | `https://api.siliconflow.cn/v1` |
| `EMBEDDING_API_KEY` | 否 | 硅基流动 API Key |
| `EMBEDDING_MODEL` | 否 | `BAAI/bge-m3` |
| `EMBEDDING_DIMENSIONS` | 否 | `1024` |

安全要点：
- 只有 `NEXT_PUBLIC_` 前缀的变量会被打包进浏览器，**只能放 URL 与 anon key**。
- `SUPABASE_SERVICE_ROLE_KEY`、`LLM_API_KEY`、`EMBEDDING_API_KEY` 只在服务端 API 路由中使用，不会下发前端。

---

## 4. Supabase Auth 重定向白名单（关键，否则登录后回不来）

Supabase 是云端服务，Vercel 域名必须加入允许列表：

1. 打开 Supabase 控制台 → **Authentication → URL Configuration**。
2. **Site URL** 填 Vercel 生产域名，如 `https://yijian.vercel.app`。
3. **Redirect URLs** 追加（每条一行）：
   ```
   https://yijian.vercel.app/**
   https://*-<你的team>.vercel.app/**
   http://localhost:3000/**
   ```
   - 第二条用于 Vercel 的 Preview 部署（每次 PR 生成新域名）。
   - 本地那条保留，方便继续本地开发。
4. 保存。

> 如果登录后跳转失败、或邮件确认链接打不开，90% 是这里没配好。

---

## 5. 部署与首次验证

1. 回到 Vercel，点 **Deploy**，等待构建完成。
2. 打开生产域名，按顺序验证：
   - 首页能加载、无报错。
   - 用体验账号 `test1@yijian.com / 123456` 登录。
   - 顶部「社区」下拉可切换，议题列表随社区变化。
   - 进入议题 → 议见厅能收到 Realtime 消息。
   - 「查依据」能返回知识库原文（向量检索命中）。
   - 「帮我组织立场卡」能返回 AI 整理结果。
   - 「主持人管理 / 邀请分享 / 导出议事纪要」可用。

---

## 6. 数据准备（在本地执行一次即可，写入的是云端）

体验账号、知识库种子只需对云端执行一次（脚本读 `.env.local`，直连云端 Supabase）：

```bash
npm run seed:cloud   # 创建体验账号与示例议题
npm run seed:kb      # 灌入真实政策/案例并生成 1024 维向量
```

> Vercel 上不需要执行这些脚本；它们只是数据初始化工具。

---

## 7. 常见问题

- **构建失败提示缺少环境变量**：确认第 3 步变量已加到对应环境（Production/Preview）。
- **登录 400 / 回跳失败**：检查第 4 步 Site URL 与 Redirect URLs。
- **查依据总是关键词回退**：确认 `EMBEDDING_*` 正确、`kb_entries.embedding` 为 1024 维、已执行 `0005_embedding_1024.sql`。
- **AI 没生效**：确认 `LLM_API_KEY` 有效；页面会显示“规则归类”并给出原因，便于排查。
- **需要跨域吗？** 不需要。前端只调用本站 `/api/*`，Supabase 通过官方 SDK 直连，未配置自定义 CORS。

---

## 8. 上线安全清单

- [ ] `.env.local` 未被提交到 GitHub。
- [ ] service_role / LLM / Embedding 密钥均无 `NEXT_PUBLIC_` 前缀。
- [ ] Supabase Redirect URLs 已加入生产域名与 Preview 通配域名。
- [ ] 已在生产环境跑通登录、Realtime、AI、知识库四项冒烟。
- [ ] 如需自定义域名，在 Vercel → Domains 绑定，并同步更新 Supabase Site URL / Redirect URLs。
