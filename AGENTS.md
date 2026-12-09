以下是完整的Trae指令文档。建议在Trae中**新建项目后，先把这份文档作为项目根目录的 `README.md` 或 `AGENTS.md` 发给SOLO Agent**，让它先通读并输出“项目骨架 + 第一阶段任务清单”，而不是直接开始写全部代码。后续每一轮对话再按模块推进。

---

# 议见（Yijian）项目 Trae 开发指令 v1.0

## 0. 指令性质与使用方式

这是一份**工程执行指令**，不是产品策划案。请先完整阅读，理解项目的核心约束，然后按“开发阶段”逐步实现。**不要在第一轮就生成全部代码**。第一轮只做三件事：

1. 输出项目目录结构；
2. 输出核心数据模型（SQL DDL）；
3. 输出第一阶段（MVP骨架）的任务清单，等待确认后再进入编码。

后续每轮对话，只做一个模块，做完验收后再继续。


## 1. 项目总述

**产品名称**：议见

**一句话定义**：一个全龄社区博弈与共识协作平台，用AI把“吵了半天没结果”的分歧，变成有阶段、有记录、有任务、可回溯的议事过程。

**核心对象**：分歧。**核心动作**：博弈的结构化。**核心产出**：可执行的共识（谈拢卡）。

**三条不可违反的产品原则**：

1. **AI不裁判**：AI可以拆分歧、查政策、组方案、评可收敛性，但**绝不替用户投票、绝不宣布谁对谁错、绝不以AI判断替代用户确认**。
2. **少数意见强制记录**：任何共识产出必须附带“未采纳的少数意见及其理由”，这是产品的制度底线。
3. **状态在应用层，不在智能体记忆里**：所有议题阶段、立场、条件边界、共识阈值、任务清单必须存数据库，智能体每次调用时从数据库读写，**不依赖会话记忆**。


## 2. Trae能力边界（必须先读，架构据此设计）

当前Trae的关键约束如下，请严格据此设计架构，不要尝试绕过：

- **仅SOLO Agent可调度自定义智能体**；自定义智能体之间**不能互相调用**。SOLO Agent可以为每个子智能体分配独立上下文，但子智能体之间不直接通信。
- SOLO Agent的调度方式是“任务拆分 → 调用子智能体 → 读取子智能体产出 → 决定下一步”。
- 子智能体可以是执行者，也可以是评审者；**所有调度逻辑由SOLO Agent承担**，子智能体只负责单一领域任务。
- 自定义智能体通过Markdown文件定义，每个子智能体应配置明确的**能力范围**和**禁止能力**，避免能力过载。
- 技能（Skill）通过 `.trae/skills/` 下的 `SKILL.md` 定义，**仅在当前项目内生效**，适合封装可复用的议事规则、知识检索流程、立场卡校验规则。

**由此推导出的架构决策**：

> **“小议”主持逻辑不写在智能体里，写在应用层的状态机里。** SOLO Agent每次被调用时，只负责执行状态机当前阶段所要求的那一步操作；做完后由应用层更新数据库中的议题状态，再决定下一步调用哪个子智能体。智能体不“记住”协商进行到哪了，数据库记住。


## 3. 技术栈（锁定，不在第一轮讨论替代方案）

| 层 | 选型 | 说明 |
|---|---|---|
| 前端框架 | **Next.js + Tailwind CSS** | 同一套代码输出手机PWA和网页深度页面 |
| 数据库/Auth/Realtime | **Supabase（PostgreSQL）** | Auth做登录，Realtime做议事消息实时同步，Postgres做全部状态持久化 |
| 向量检索 | **Supabase pgvector** | 知识库三层检索的底座；用 `match_documents` 风格函数做相似度查询 |
| 后端逻辑 | **Supabase Edge Functions（Deno/TypeScript）** | 状态机推进、智能体调度入口、知识库写入/脱敏沉淀，全部走Edge Functions |
| LLM调用 | 通过Edge Functions调用大模型API | 不要在客户端直连LLM，密钥不下发前端 |
| 部署 | 先本地 + Supabase云项目跑通，再Vercel/火山引擎部署 | MVP阶段不追求生产级部署 |

**手机端策略**：第一版做**响应式PWA**，不封装原生App。竞赛演示用手机浏览器/PWA展示居民侧，网页大屏展示治理台。原生App放在路线图后段，不在MVP范围内。


## 4. 品牌与命名（工程中直接使用这些标识符）

| 概念 | 名称 | 工程标识建议 |
|---|---|---|
| 主产品 | **议见** | `yijian` |
| 虚拟会议室 | 议见厅 | `meeting_room` |
| 共识时间线 | 议见轨迹 | `issue_timeline` |
| 系统主持智能体 | **小议** | `xiaoyi` |
| 个人智能体 | 我的议见分身 | `personal_agent` |
| 知识库 | 议见智库 | `knowledge_base` |
| 共识声明 | **谈拢卡** | `consensus_card` |
| 管理后台 | 议见治理台 | `governance_console` |

品牌主张：**议见，直到谈拢。** 工程中不需要处理视觉设计，只需在页面Title、Logo占位、导航文案中使用上述名称。


## 5. 四阶共识时间线（状态机的唯一权威定义）

议题状态机是应用层的核心。`issues` 表的 `current_stage` 字段只允许以下值：

```
DRAFT → FRAMING → POSITIONING → HYBRIDIZING → CONSOLIDATING → CLOSED
                                 ↓            ↓
                              PAUSED      PAUSED_REPORT
```

### 阶段0：DRAFT（发起与准入）

- 用户选择议题模板（加装电梯、停车位、宠物、噪音、公共空间、物业费），填写议题标题和简要描述。
- AI（“小议”）调用**议题塑形智能体**：识别利益相关方类型、匹配知识库中的相似案例和政策边界、建议议事规则。
- 产出：`issue_framing` 记录（利益相关方清单、模板类型、建议规则）。
- 退出条件：发起人确认进入FRAMING。

### 阶段1：FRAMING（议题塑形）

- 参与者补充事实、表达初步关切。
- AI调用**分歧识别智能体**：将讨论内容拆解为“要不要做 / 怎么做 / 谁承担”三层分歧，生成**分歧地图**（`divergence_map` 表）。
- 分歧地图的每个节点必须有：分歧描述、涉及方、分歧类型（原则性/分配性/信息缺失）。
- 退出条件：分歧层次对齐，主要相关方至少完成一次初始表达。

### 阶段2：POSITIONING（立场表达与交叉质询）

- 参与者提交**立场卡**：`position`（我主张什么）+ `reasons`（理由）+ `acceptable_boundaries`（可接受的条件边界）。三者缺一不可，AI**不代填**，只做校验和提示。
- AI调用**立场翻译智能体**辅助用户把口语表达整理成立场卡结构，用户确认后才发布。
- AI调用**可收敛性评估智能体**：对已提交的立场卡做评分，标记“原则性冲突”和“可交换条件”。
- **暂停触发规则**（由应用层判定，不由AI自由决定）：
  - 同一分歧点连续N轮（默认3轮）无新增有效信息；
  - 检测到情绪升级标记（用户点击“我需要暂停”或AI识别到攻击性语言）；
  - 关键事实缺失导致无法继续。
- 暂停时，AI生成**阶段性分歧报告**（`pause_report`）：已达成的小共识、仍卡住的核心矛盾、缺失信息、建议下一步。**暂停不是失败，是正式产出。**
- 退出条件：主要立场均已结构化表达，且至少一轮交叉质询完成。

### 阶段3：HYBRIDIZING（方案杂交与条件交换）

- AI调用**方案组合智能体**：从各方的 `acceptable_boundaries` 中提取条件，组合生成多个**方案包**（`proposal_bundle` 表）。每个方案包必须明确列出：满足了哪些条件、未满足哪些条件、各方接受度的预估（非裁决性）。
- 参与者对方案包进行**盲评**（评价对象是方案包，不是对方立场）。
- 支持**条件交换记录**（`trade_record`）：A方在某条件上让步，换取B方在另一条件上的让步。交换由参与者主动发起，AI只做记录和一致性校验。
- 退出条件：出现一个方案包达到预设共识阈值（默认：相关方中≥70%表示“可接受或可进一步讨论”，且无相关方表示“绝对不可接受”）。阈值可在议题设置中调整。

### 阶段4：CONSOLIDATING（共识固化）

- AI调用**谈拢卡生成智能体**，基于已达成的方案包生成**谈拢卡**草稿：共识事项、同意方及同意条件、**未采纳的少数意见及理由**、任务清单（谁做什么、什么时间节点）、复盘安排。
- 谈拢卡**必须由相关方逐项确认**后才生效，AI不自动宣布达成。
- 生效后，脱敏沉淀到知识库案例层。
- 若未达到阈值，可退回POSITIONING或生成**阶段性分歧报告**并转入PAUSED_REPORT。


## 6. 核心数据模型（第一轮输出SQL DDL）

请按以下表结构输出PostgreSQL DDL（含必要索引和外键），字段细节可合理补充，但以下核心字段不得遗漏：

**用户与画像**

- `profiles`：id (uuid, FK auth.users), display_name, role (resident/facilitator/admin/expert/observer), age_mode (standard/senior), created_at
- `negotiation_profiles`：user_id, value_tags (jsonb), concern_domains (text[]), expression_style, proxy_signal_enabled (boolean, 默认false), updated_at

**议题与会议室**

- `issues`：id, title, template_type, created_by, current_stage, consensus_threshold (默认0.7), created_at, updated_at
- `issue_members`：issue_id, user_id, stakeholder_type, joined_at
- `meeting_rooms`：issue_id, room_type (main/breakout), created_at

**阶段产出**

- `divergence_maps`：issue_id, stage_version, nodes (jsonb，每个节点含 description, involved_parties, divergence_type), created_at
- `position_cards`：issue_id, user_id, position, reasons, acceptable_boundaries (jsonb), status (draft/published), round_number, created_at
- `pause_reports`：issue_id, trigger_reason, reached_consensus (jsonb), unresolved (jsonb), missing_info, created_at

**方案与共识**

- `proposal_bundles`：issue_id, bundle_label, satisfies (jsonb), unmet (jsonb), created_at
- `bundle_evaluations`：bundle_id, user_id, evaluation (acceptable/discussable/unacceptable), reason
- `trade_records`：issue_id, from_user, concession, to_user, exchange, status
- `consensus_cards`：issue_id, content (jsonb：共识事项/同意方/条件/少数意见), status (draft/confirmed), confirmed_at
- `tasks`：issue_id, consensus_card_id, assignee, description, due_date, status

**知识库**

- `kb_entries`：id, layer (normative/case/procedural), title, content, source_ref, community_id, approved (boolean), embedding (vector)
- `kb_citations`：entry_id, cited_in_type (position/pause_report/consensus_card), cited_in_id

**审计与安全**

- `audit_logs`：actor_id, action, target_type, target_id, metadata, created_at


## 7. AI智能体矩阵（SOLO Agent + 子智能体配置）

### 7.1 SOLO Agent：`xiaoyi`（小议主持编排器）

**角色**：议事主持的调度器。它不直接生成内容，只负责按状态机调用正确的子智能体、读取产出、写回状态。

**核心提示词要点**：

> 你是“议见”平台的议事主持编排器“小议”。你的唯一职责是：根据当前议题的 `current_stage` 和上一步产出，从可调用子智能体中选择**一个**执行当前步骤，读取其产出，然后停止，等待应用层更新状态后再进行下一步。
>
> 你不替任何参与者做决定。你不生成立场、不评价谁对谁错、不宣布共识达成。
>
> 每次调用子智能体时，必须在指令中附带：议题ID、当前阶段、该子智能体所需的输入数据（从数据库读取，不由你编造）。子智能体的产出必须写入指定的表或返回结构化JSON，由应用层写入。
>
> 如果当前阶段的操作已经完成、但状态尚未被应用层推进，你**不得自行推进阶段**，只返回“等待状态推进”。

**可调用子智能体清单**（在SOLO Agent配置中挂载）：

- `agent_issue_framing`：议题塑形与分歧识别
- `agent_position_translator`：立场卡校验与翻译
- `agent_convergence_evaluator`：可收敛性评估
- `agent_bundle_composer`：方案组合生成
- `agent_consensus_drafter`：谈拢卡草稿生成
- `agent_kb_retriever`：知识库三层检索

### 7.2 子智能体职责与输出契约

每个子智能体的产出必须是**结构化JSON**，写入指定表或返回给SOLO Agent。禁止子智能体之间直接通信。

**`agent_issue_framing`**

- 输入：议题标题、描述、模板类型、参与者列表。
- 输出：`divergence_map` 的 `nodes` 数组，每个节点含 `description`、`involved_parties`、`divergence_type`（principle/distribution/missing_info）。附一条 `framing_summary` 给用户阅读。
- 禁止：给方案、评价任何一方、预测结果。

**`agent_position_translator`**

- 输入：用户的口语化表达、用户画像中的表达风格。
- 输出：草稿立场卡（position / reasons / acceptable_boundaries），标记 `needs_user_confirmation: true`。**必须由用户确认后才写入 `position_cards`**，状态先为 `draft`。
- 禁止：替用户添加未表达的条件、替用户降低或提高边界、自动发布。

**`agent_convergence_evaluator`**

- 输入：某议题已发布的所有 `position_cards`。
- 输出：每个分歧点的可收敛性评分和类型标签（`principle_conflict` / `exchangeable` / `info_gap`），以及“当前是否满足暂停触发条件”的建议（是否暂停由应用层规则最终判定）。
- 禁止：建议“谁应该让步”、生成方案。

**`agent_bundle_composer`**

- 输入：所有 `position_cards` 的 `acceptable_boundaries`、分歧地图、知识库案例层检索结果。
- 输出：2—4个 `proposal_bundle` 草稿，每个bundle列出 `satisfies`（满足了哪些条件）、`unmet`（未满足哪些条件）、`basis`（依据哪些立场卡或案例）。
- 禁止：评价bundle“好/坏”、推荐“最佳方案”、暗示投票倾向。

**`agent_consensus_drafter`**

- 输入：达到阈值的 `proposal_bundle`、全部 `bundle_evaluations`、全部 `position_cards`（用于提取少数意见）。
- 输出：`consensus_card` 草稿，必须包含 `minority_opinions` 字段（未采纳的少数意见及理由），以及 `tasks` 草稿（每项含 assignee_type、description、due_date 建议）。
- 禁止：自动将状态设为 `confirmed`、删除或弱化少数意见。

**`agent_kb_retriever`**

- 输入：检索query、目标层（normative/case/procedural）。
- 输出：Top-K相关条目，每条必须带 `source_ref`（可点击溯源）和 `layer` 标签。若没有可溯源结果，返回 `insufficient_evidence: true`，并附“建议人工核实”提示。
- 禁止：在无溯源结果时编造政策依据或案例。


## 8. 知识库三层结构（RAG实现要求）

**三层定义**：

| 层 | `layer` 值 | 内容 | 检索用途 |
|---|---|---|---|
| 规范层 | `normative` | 法律法规、政策文件、社区公约 | 判断“能不能做、边界在哪” |
| 案例层 | `case` | 本地及相似社区的真实议事案例（含成功与失败） | 判断“别人怎么做过、效果如何” |
| 程序层 | `procedural` | 议事规则、表决流程、共识阈值、少数意见记录规则 | 判断“什么算有结果、怎么算谈拢” |

**RAG实现要求**：

- 使用 Supabase pgvector。`kb_entries` 表含 `embedding vector(1536)` 字段。
- 创建 `match_kb_entries(query_embedding, target_layer, match_threshold, match_count)` 数据库函数，按层过滤做相似度检索。
- 每条AI输出中引用的知识条目，必须在 `kb_citations` 中记录引用关系，前端渲染为可点击的引用锚点。
- **无溯源结果时，AI必须明确说“未找到可溯源依据，建议人工核实”** ，不得编造。

**冷启动种子数据**：先准备三个json文件放入 `seed/` 目录：`normative_seed.json`（至少30条政策条文摘要）、`case_seed.json`（至少10个脱敏案例，加装电梯和停车位优先）、`procedural_seed.json`（至少5套议事规则模板）。格式在编码阶段确定。


## 9. 页面结构（MVP范围）

### 9.1 手机端PWA（居民侧）

**页面A：首页 `/`**

- 我的议题、待我表态、议见轨迹动态（最近发生状态变更的议题）。
- 底部导航：首页 / 议见厅 / 智库 / 我的。

**页面B：议见厅 `/issue/[id]/room`**

- 顶部固定**阶段条**：当前阶段高亮，已完成的阶段显示产出摘要，点击可跳转时间线。
- 消息流：支持文本、语音（Web Speech API或上传音频）、立场卡消息、方案包消息、暂停卡、谈拢卡。
- 输入框旁三个AI辅助按钮：**“帮我组织立场卡” / “压力测试” / “查依据”** 。
- 阶段操作按钮根据 `current_stage` 和当前用户角色动态显示（例如：FRAMING阶段显示“补充事实”，POSITIONING阶段显示“提交立场卡”）。

**页面C：个人页 `/me`**

- 议见分身设置：价值偏好标签（3—5个）、关注领域、表达风格、弱信号代理开关（默认关闭，需显式开启并展示解释）。
- 我的谈拢卡、我的贡献记录、授权管理。

**页面D：智库 `/kb`**

- 搜索框 + 三层筛选（规范/案例/程序）。
- 结果卡片显示来源和引用锚点。

### 9.2 网页深度页面（主持人/管理员侧）

**页面E：议事工作台 `/console/issue/[id]`**

- 分歧地图可视化（节点图，按类型着色）。
- 立场矩阵（参与者 × 分歧点 × 立场摘要）。
- 方案包对比视图。
- 时间线甘特视图（阶段起止、暂停记录）。
- 谈拢卡编辑器（主持人在AI草稿基础上人工调整，确认前不可生效）。

**页面F：议见治理台 `/console/admin`**

- 议题池（按阶段/模板/社区筛选）。
- 知识库审核队列（`approved = false` 的条目）。
- 任务执行看板。
- 审计日志查看。
- **MVP阶段治理台只做议题池和知识库审核两个视图**，其余放后续迭代。


## 10. 开发阶段与验收标准

### 第一阶段：项目骨架 + 数据层 + 状态机（先做，做完验收再继续）

**任务**：

1. 初始化 Next.js + Tailwind + Supabase 项目，配置环境变量。
2. 输出完整DDL，在Supabase中建表，开启pgvector扩展，创建 `match_kb_entries` 函数。
3. 实现议题状态机的最小推进逻辑（Edge Function或服务端API）：只允许合法的阶段转换，记录 `audit_logs`。
4. 输出项目目录结构说明。

**验收**：能通过SQL或API创建一个议题，手动推进从DRAFT到CLOSED的合法阶段，非法转换被拒绝，`audit_logs` 有记录。

### 第二阶段：议见厅聊天流 + 立场卡

**任务**：

1. 实现页面B的消息流（Supabase Realtime订阅）。
2. 实现立场卡的数据层和UI：用户输入 → `agent_position_translator` 生成草稿 → 用户确认 → 写入 `position_cards`（status = published）。
3. 实现 `agent_kb_retriever` 的检索调用和引用锚点渲染。
4. 输入框旁三个AI辅助按钮中，先接通“帮我组织立场卡”和“查依据”。

**验收**：两个用户能在同一议题的议见厅中看到对方消息；立场卡必须经过“草稿→用户确认→发布”流程；知识库引用可点击溯源，无结果时显示“建议人工核实”。

### 第三阶段：分歧地图 + 暂停报告 + 方案包

**任务**：

1. `agent_issue_framing` 接入FRAMING阶段，生成分歧地图并在工作台可视化。
2. 应用层实现暂停触发规则（循环检测、情绪标记、手动暂停），AI生成 `pause_report`。
3. `agent_bundle_composer` 生成方案包，盲评UI，`bundle_evaluations` 写入。
4. 共识阈值判定逻辑（应用层，不由AI判定）。

**验收**：用一个“加装电梯”模拟案例跑通FRAMING → POSITIONING → 触发暂停 → 生成pause_report → 进入HYBRIDIZING → 生成至少2个方案包 → 完成盲评。

### 第四阶段：谈拢卡 + 个人智能体 + 治理台

**任务**：

1. `agent_consensus_drafter` 生成谈拢卡草稿，主持人编辑器，逐项确认后状态变为 `confirmed`。**必须包含少数意见字段且不可为空**。
2. 个人页：议见分身设置、弱信号代理开关（仅UI和存储，代理逻辑在后续迭代）。
3. 治理台：议题池视图、知识库审核队列。
4. 知识沉淀：谈拢卡确认后脱敏写入 `kb_entries`（layer = case，approved = false 进入审核队列）。

**验收**：完成一个议题的完整闭环，产出谈拢卡（含少数意见和任务清单），案例进入知识库待审核队列。

### 第五阶段：竞赛演示打磨

- 双端演示脚本：手机PWA + 网页治理台同屏。
- 种子数据：一个完整的“加装电梯”演示议题，包含各阶段产出。
- 长者模式：字号切换、语音输入、简化布局。
- **不在这一阶段做**：原生App、复杂可视化、多社区多租户。


## 11. 必须提前写入Skill的规则

在 `.trae/skills/` 下创建以下Skill，供所有子智能体共享：

**`position-card-validator/SKILL.md`**：定义立场卡的完整性校验规则（position/reasons/acceptable_boundaries三者齐备），以及“不得替用户生成未表达内容”的约束。

**`citation-anchor/SKILL.md`**：定义所有知识库引用必须附带 `source_ref` 和 `layer`，无溯源结果时必须返回 `insufficient_evidence`。

**`minority-protection/SKILL.md`**：定义任何共识类产出（pause_report、consensus_card）必须包含未采纳的少数意见及理由；AI不得删除、合并或弱化少数意见。

**`stage-guard/SKILL.md`**：定义SOLO Agent只能执行当前阶段允许的操作，不得自行推进阶段；阶段推进由应用层规则判定。


## 12. 启动指令（发给Trae的第一句话）

> 请阅读项目根目录的 `AGENTS.md`（即本文档）。先不要写任何业务代码。完成以下三件事后等待我的确认：
>
> 1. 输出完整的项目目录结构（含 `.trae/skills/` 下的Skill占位文件）。
> 2. 输出第6节要求的全部PostgreSQL DDL（含pgvector扩展和 `match_kb_entries` 函数），以可直接在Supabase SQL Editor中执行的格式呈现。
> 3. 输出第一阶段的详细任务清单（不超过8项），每项标注依赖关系和预估工作量。
>
> 确认后，我们只做第一阶段。后续每个阶段做完验收再继续。**不要跨阶段提前实现。**


以上指令文档覆盖了产品定义、Trae能力约束、技术栈锁定、状态机权威定义、数据模型、智能体矩阵与输出契约、知识库三层结构、MVP页面范围、分阶段验收标准，以及必须提前固化的Skill规则。发过去之后，先让它输出骨架和DDL，验收通过再进入第二阶段。中途任何一轮如果它试图跳过状态机约束或让AI做裁判性判断，直接用第5节和第7节的“禁止”条款把它拉回来。