# 议见 验收报告（第一阶段 + 第二阶段 + 第三阶段）

- 执行时间：2026-12-07T15:11:33.327Z
- 数据库：PGlite（PostgreSQL 16 WASM）+ pgvector，加载 0001_init.sql → 0006_stage3_flow.sql

## 1. 状态转换矩阵（public.issue_stage_transitions）

| 从 | 到 | 类型 | 规则说明 |
|---|---|---|---|
| DRAFT | FRAMING | advance | 发起人确认议题塑形结果后进入 FRAMING |
| FRAMING | POSITIONING | advance | 分歧层次对齐且主要相关方完成初始表达 |
| FRAMING | PAUSED | pause | 临时冻结：事实缺失或情绪升级 |
| POSITIONING | HYBRIDIZING | advance | 主要立场结构化表达且完成至少一轮交叉质询 |
| POSITIONING | PAUSED | pause | 临时冻结：同一分歧点连续 N 轮无新增信息 |
| POSITIONING | PAUSED_REPORT | rollback | 生成阶段性分歧报告，等待决策 |
| HYBRIDIZING | CONSOLIDATING | advance | 方案包达到共识阈值 |
| HYBRIDIZING | PAUSED | pause | 临时冻结：条件交换僵持 |
| HYBRIDIZING | PAUSED_REPORT | rollback | 方案包均未达阈值，生成阶段性分歧报告 |
| CONSOLIDATING | POSITIONING | rollback | 谈拢卡确认失败，退回立场阶段 |
| CONSOLIDATING | PAUSED_REPORT | rollback | 确认失败且无继续条件，转报告等待决策 |
| CONSOLIDATING | CLOSED | close | 谈拢卡逐项确认（或明确无共识结案） |
| PAUSED | FRAMING | resume | 恢复冻结：仅可恢复进入 PAUSED 前的阶段 |
| PAUSED | POSITIONING | resume | 恢复冻结：仅可恢复进入 PAUSED 前的阶段 |
| PAUSED | HYBRIDIZING | resume | 恢复冻结：仅可恢复进入 PAUSED 前的阶段 |
| PAUSED | CONSOLIDATING | resume | 恢复冻结：仅可恢复进入 PAUSED 前的阶段 |
| PAUSED_REPORT | POSITIONING | rollback | 发起人或主持人决定回到立场阶段继续 |
| PAUSED_REPORT | HYBRIDIZING | rollback | 发起人或主持人决定回到方案阶段继续 |
| PAUSED_REPORT | CLOSED | close | 发起人或主持人决定无共识结案 |

  ✅ 数据库矩阵与前端 stage-machine.ts 完全一致（19 条）

## 2. 合法链路：DRAFT → … → CLOSED（closed_with_consensus）

  ✅ 推进成功 → FRAMING（audit 写入由函数自动完成）
  ✅ 推进成功 → POSITIONING（audit 写入由函数自动完成）
  ✅ POSITIONING 阶段允许提交立场卡
  ✅ 进入 PAUSED 并记录 paused_from
  ✅ PAUSED 阶段拒绝新立场卡（P0001）
  ✅ PAUSED 阶段消息只读（拒绝普通消息）（P0001）
  ✅ PAUSED 阶段允许 system 消息（报告卡片）
  ✅ 主持人恢复 PAUSED → POSITIONING，paused_from 清空
  ✅ 推进成功 → HYBRIDIZING
  ✅ 推进成功 → CONSOLIDATING
  ✅ 结案（有共识），记录 closure_type 与 closed_at

## 3. 非法转换尝试（每项附实际报错）

  ✅ 拒绝跳过 FRAMING（P0001）
  报错原文：`ILLEGAL_STAGE_TRANSITION: DRAFT -> POSITIONING（该转换不在 issue_stage_transitions 允许集中）`
  ✅ 拒绝非主持人推进（42501）
  报错原文：`FORBIDDEN_STAGE_TRANSITION: 仅议题发起人、主持人或管理员可推进阶段`
  ✅ 拒绝错误的恢复目标（P0001）
  报错原文：`INVALID_RESUME_TARGET: 当前 PAUSED 只能恢复至 FRAMING，请求为 CONSOLIDATING`
  ✅ 拒绝缺少结案类型的结案（P0001）
  报错原文：`CLOSURE_TYPE_REQUIRED: 结案必须声明 closed_with_consensus 或 closed_without_consensus`
  ✅ 无共识结案仍完整存档
  ✅ 拒绝已结案议题再推进（P0001）
  报错原文：`ILLEGAL_STAGE_TRANSITION: CLOSED -> FRAMING（该转换不在 issue_stage_transitions 允许集中）`

## 4. audit_logs 查询结果

| 时间 | 操作者 | 动作 | from | to | kind | closure_type |
|---|---|---|---|---|---|---|
| 2026-12-07T15:11:34.808Z | 王主任（主持人） | stage_transition | DRAFT | FRAMING | advance | - |
| 2026-12-07T15:11:34.816Z | 王主任（主持人） | stage_transition | FRAMING | POSITIONING | advance | - |
| 2026-12-07T15:11:34.822Z | 王主任（主持人） | stage_transition | POSITIONING | PAUSED | pause | - |
| 2026-12-07T15:11:34.833Z | 王主任（主持人） | stage_transition | PAUSED | POSITIONING | resume | - |
| 2026-12-07T15:11:34.835Z | 王主任（主持人） | stage_transition | POSITIONING | HYBRIDIZING | advance | - |
| 2026-12-07T15:11:34.838Z | 王主任（主持人） | stage_transition | HYBRIDIZING | CONSOLIDATING | advance | - |
| 2026-12-07T15:11:34.840Z | 王主任（主持人） | stage_transition | CONSOLIDATING | CLOSED | close | closed_with_consensus |
| 2026-12-07T15:11:34.846Z | 王主任（主持人） | stage_transition | DRAFT | FRAMING | advance | - |
| 2026-12-07T15:11:34.848Z | 王主任（主持人） | stage_transition | FRAMING | PAUSED | pause | - |
| 2026-12-07T15:11:34.850Z | 王主任（主持人） | stage_transition | PAUSED | FRAMING | resume | - |
| 2026-12-07T15:11:34.852Z | 王主任（主持人） | stage_transition | FRAMING | POSITIONING | advance | - |
| 2026-12-07T15:11:34.853Z | 王主任（主持人） | stage_transition | POSITIONING | HYBRIDIZING | advance | - |
| 2026-12-07T15:11:34.854Z | 王主任（主持人） | stage_transition | HYBRIDIZING | CONSOLIDATING | advance | - |
| 2026-12-07T15:11:34.857Z | 王主任（主持人） | stage_transition | CONSOLIDATING | CLOSED | close | closed_without_consensus |

  ✅ 每次阶段推进均留下审计记录（14 条）
  ✅ 审计记录包含 from / to / kind

## 5. 谈拢率视图（v_consensus_rate）

- closed_total = 2
- closed_with_consensus = 1
- closed_without_consensus = 1
- consensus_rate = 0.5000
  ✅ 无共识结案不计入分子（1/2 = 0.5）
  ✅ 无共识结案议题可检索（按 closure_type 索引查询）

## 6. match_kb_entries 三项验证

- 按层过滤（normative）：返回 1 条 → 既有住宅加装电梯指导意见
  ✅ 按层过滤生效
- 不过滤层（仅 approved）：返回 3 条 → 既有住宅加装电梯指导意见；某小区电梯费用分摊达成案例；共识阈值与少数意见记录规则
  ✅ 只返回 approved = true 的条目
- 无匹配（threshold=0.99）：返回 0 条 → []
  ✅ 无结果返回空数组（上层应输出 insufficient_evidence）

## 7. 第二阶段验收：议见厅消息 RLS 隔离

- 可见消息数：主持人 3，李阿姨 3，小陈 3，非成员赵女士 0
  ✅ 议题成员按 issue_members 隔离正常可见消息
  ✅ 非成员收不到任何消息（Realtime postgres_changes 使用同一 RLS 策略）

## 8. 立场卡：草稿可见性 / 发布流转 / PAUSED 拒绝

- 草稿可见数：作者 1，普通成员 0，主持人 1，非成员 0
  ✅ 立场卡草稿仅本人与主持人可见
  ✅ 数据库 CHECK 阻止未经确认的发布（23514）
  报错原文：`new row for relation "position_cards" violates check constraint "position_cards_published_requires_confirmation"`
- 发布后：普通成员可见 1 条，非成员可见 0 条
  ✅ 已发布立场卡对议题成员可见，非成员不可见
  ✅ PAUSED 拒绝立场卡发布（P0001）
  报错原文：`POSITION_CARD_PUBLISH_NOT_ALLOWED_IN_STAGE: PAUSED`

## 9. 知识库引用写入 kb_citations

  ✅ “查依据”引用写入 kb_citations，成员可读

## 10. 第三阶段结构约束（schema 兜底）

  ✅ 禁止 priority/rank 等排序字段进入分歧地图（23514）
  报错原文：`new row for relation "divergence_maps" violates check constraint "divergence_maps_nodes_guard"`
  ✅ pause_report 少数意见 CHECK 生效（23514）
  报错原文：`new row for relation "pause_reports" violates check constraint "pause_reports_minority_required"`
  ✅ 含少数意见的 pause_report 可写入
  ✅ 可溯源方案包写入成功
  ✅ 缺少 card_id 的条件被拒绝（23514）
  ✅ 推荐/评分字段被 schema 拒绝（23514）
- 评价可见数：本人 1，另一评价者 1，主持人 0，非成员 0
  ✅ 盲评身份隔离：只能看到自己的评价
- 主持人聚合结果：{"acceptable":1,"discussable":1,"unacceptable":0,"total":2}；非成员聚合结果：0 行
  ✅ 主持人可看聚合计数，不含身份
  ✅ 非成员无法读取聚合结果
  ✅ kb_citations 支持 cited_in_type='message'（消息粒度）

## 11. 第三阶段：轮次归属、暂停触发留痕、暂停报告与方案包引用

  ✅ 议题默认处于第 1 轮
  ✅ 消息自动归入第 1 轮（触发器写入）
  ✅ 轮次推进后消息自动归入第 2 轮
  ✅ 数据库拒绝把 AI 建议记为已执行暂停（23514）
  报错原文：`new row for relation "pause_trigger_events" violates check constraint "ai_suggestion_never_acts"`
  ✅ AI 建议可以 acted=false 记录，供人工参考
  ✅ 人工暂停可记为 acted=true
  ✅ 暂停触发记录仅议题成员可见（成员 2 / 非成员 0）
  ✅ 暂停报告包含少数意见，可写入
  ✅ 应用层暂停后进入 PAUSED 并记录来源阶段
  ✅ 暂停后只能恢复到原阶段
  ✅ kb_citations 支持 cited_in_type='proposal_bundle'

## 12. 结论

**全部检查通过。**
