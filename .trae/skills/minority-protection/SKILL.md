# minority-protection

## 适用范围
所有共识类产出：`pause_reports`、`consensus_cards`，以及任何以“结论/共识”为名的输出。

## 硬性规则
1. `pause_reports` 与 `consensus_cards` 必须包含 `minority_opinions` 字段，结构为数组，每项含：
   - `opinion`：未被采纳的意见原文或忠实例要
   - `held_by`：持有方（可脱敏为角色/代号）
   - `reason_not_adopted`：未采纳的具体理由（不得写“综合考量”这类空话）
2. 即使没有少数意见，也必须显式输出 `"minority_opinions": []`，并在说明中注明“所有相关方均已确认”。
3. 少数意见必须与共识事项同屏展示、同等字号可读，不得折叠隐藏。

## 禁止事项
1. 禁止删除、合并、改写软化少数意见。
2. 禁止将少数意见挪到附录、脚注或二级页面。
3. 禁止用“部分居民有其他想法”等概括替代具体意见。
4. 禁止在少数意见缺失时把谈拢卡状态置为 `confirmed`。
