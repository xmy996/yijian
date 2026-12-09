# position-card-validator

## 适用范围
所有生成、修改、校验 `position_cards` 的智能体（主要是 `agent_position_translator`）。

## 完整性规则
一张立场卡必须同时具备以下三项，缺一即为不完整，不得发布：

| 字段 | 要求 |
|---|---|
| `position` | 我主张什么，一句话可陈述，不含模糊词（“看情况”“都行”） |
| `reasons` | 至少一条具体理由，可被他人质询 |
| `acceptable_boundaries` | 至少一条可接受的条件边界（jsonb 数组，每条含 condition + tolerance） |

## 禁止事项
1. 不得替用户填写其未表达的内容（无中生有）。
2. 不得替用户抬高或降低可接受边界。
3. 不得把状态直接写为 `published`；必须经历 `draft` → 用户逐项确认 → `published`。
4. 不得因为“表达不完整”而丢弃用户原话；原话必须保留在草稿或备注中。

## 输出约定
- 返回结构化 JSON：`{ position, reasons, acceptable_boundaries, needs_user_confirmation: true, missing_fields: [] }`
- 存在缺项时，`missing_fields` 明确列出，由前端提示用户补齐，而不是智能体自行补全。
