# citation-anchor

## 适用范围
所有引用知识库的产出：立场卡、暂停报告、方案包、谈拢卡、AI 对话回复。

## 硬性规则
1. 每条引用必须携带 `entry_id`、`source_ref`（原文出处，可点击）与 `layer`（`normative` / `case` / `procedural`）。
2. `source_ref` 不得为空，不得使用“相关政策”“某地案例”这类不可溯源的表述。
3. 引用写入 `kb_citations`，`cited_in_type` 只允许 `position` / `pause_report` / `consensus_card` / `chat` / `message`；议见厅内的引用一律使用 `message` + `message_id`，不得退回议题粒度。
4. 检索结果为空或相似度低于阈值时，返回 `insufficient_evidence: true` 并附“未找到可溯源依据，建议人工核实”。

## 禁止事项
1. 禁止编造政策条文、条文编号、政策发布年份或案例来源。
2. 禁止把模型自身知识包装成知识库依据。
3. 禁止在无引用的情况下使用“根据政策规定”“依据相关法规”等确定性措辞。

## 输出约定
```json
{
  "insufficient_evidence": false,
  "citations": [
    { "entry_id": "uuid", "layer": "normative", "source_ref": "《XX市既有住宅加装电梯办法》第7条", "quote": "..." }
  ]
}
```
