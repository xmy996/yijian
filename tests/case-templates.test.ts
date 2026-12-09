import test from "node:test";
import assert from "node:assert/strict";
import { CASE_TEMPLATES, getCaseTemplate } from "../src/lib/case-templates.ts";
import { normalizeMetricDefinitions } from "../src/lib/interest-metrics.ts";
import { TEMPLATE_TYPES } from "../src/lib/types/db.ts";

test("案例模板：3 个神级案例字段完整，可直接被创建议题接口校验", () => {
  assert.equal(CASE_TEMPLATES.length, 3);
  const ids = new Set<string>();
  for (const template of CASE_TEMPLATES) {
    assert.ok(template.id && !ids.has(template.id), `模板 ID 唯一：${template.id}`);
    ids.add(template.id);
    assert.ok(template.title.length > 4, "模板标题完整");
    assert.ok((TEMPLATE_TYPES as readonly string[]).includes(template.template_type), "模板类型在允许枚举内");
    assert.ok(template.consensus_threshold > 0 && template.consensus_threshold <= 1, "共识阈值合法");
    assert.ok(template.description.length > 60, "模板说明足够具体");
    assert.ok(template.metrics.length >= 3, "至少预设 3 个量化指标");
  }
});

test("案例模板：量化指标默认值合法且可滑动，不伪造立场或结论", () => {
  for (const template of CASE_TEMPLATES) {
    const normalized = normalizeMetricDefinitions(template.metrics);
    assert.equal(normalized.length, template.metrics.length, `${template.id} 的指标全部通过服务端归一化`);
    for (const metric of normalized) {
      assert.ok(metric.min < metric.max, `${template.id}/${metric.id} 区间有效`);
      assert.ok(
        metric.default_value >= metric.min && metric.default_value <= metric.max,
        `${template.id}/${metric.id} 默认值在区间内`
      );
      assert.ok(metric.step > 0, `${template.id}/${metric.id} 滑块步长有效`);
    }
    assert.match(
      template.description,
      /不是居民决议|不构成分配决定|不替代居民表决/,
      `${template.id} 明确说明模板不是决议`
    );
    assert.match(template.description, /说明：/, `${template.id} 带使用边界说明`);
  }
});

test("案例模板：未知模板 ID 返回 null，不会误用其他模板", () => {
  assert.equal(getCaseTemplate("not-exists"), null);
  assert.equal(getCaseTemplate(""), null);
  assert.equal(getCaseTemplate(null), null);
  assert.equal(getCaseTemplate("elevator-cost-share")?.template_type, "public_funds");
});
