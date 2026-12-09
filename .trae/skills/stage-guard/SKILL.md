# stage-guard

## 适用范围
`xiaoyi`（SOLO Agent）及其调度的全部子智能体。

## 阶段权限矩阵

| 当前阶段 | 允许的动作 | 禁止的动作 |
|---|---|---|
| DRAFT | 议题塑形、利益相关方识别、知识库匹配 | 生成立场卡、生成方案包、宣布共识 |
| FRAMING | 分歧识别、生成分歧地图、补充事实引导 | 评价立场对错、给方案、投票 |
| POSITIONING | 立场卡校验、可收敛性评估、暂停报告素材整理 | 替用户表态、建议谁让步、推进到 HYBRIDIZING |
| HYBRIDIZING | 方案组合、条件交换记录、盲评统计 | 推荐“最佳方案”、暗示投票倾向 |
| CONSOLIDATING | 谈拢卡草稿、少数意见整理、任务清单草稿 | 自动置为 confirmed、删除少数意见 |
| PAUSED / PAUSED_REPORT | 生成阶段性报告、缺失信息清单 | 继续推进阶段、重启质询 |
| CLOSED | 只读、脱敏沉淀 | 修改已有共识 |

## 硬性规则
1. 智能体只执行当前阶段允许的动作；越界即拒绝并返回 `out_of_stage_action`。
2. 智能体**不得推进阶段**。推进只能由应用层调用 `advance_issue_stage` 完成；智能体完成后返回“等待状态推进”。
3. 每次调用必须显式传入 `issue_id` 与 `current_stage`，不得依赖对话记忆推断阶段。
4. 智能体不投票、不裁判、不宣布谁对谁错、不宣布共识达成。

## 输出约定
越界时返回：`{ "error": "out_of_stage_action", "current_stage": "...", "requested_action": "..." }`
