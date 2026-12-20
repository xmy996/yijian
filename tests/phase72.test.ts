import test from "node:test";
import assert from "node:assert/strict";
import {
  detectCrossCommunityRequest,
  detectMasterIntent,
  extractIssueTitle,
  isAssistantDirected,
  routeMasterIntent,
} from "../src/lib/intent-router.ts";
import { makeActionCard } from "../src/lib/agent-router.ts";

test("总管家意图路由：示例意图都能识别并映射到对应场景", () => {
  const cases: Array<[string, string, string]> = [
    ["我要搬离这个小区", "move_out", "personal_template"],
    ["帮我发起议题：加装电梯费用怎么分摊", "create_issue", "issue_framing"],
    ["帮我查一下加装电梯政策依据", "kb_query", "kb_query"],
    ["问判例：本小区以前停车位怎么分的", "precedent_lookup", "precedent_lookup"],
    ["帮我催办一下逾期任务", "fidelity_nudge", "fidelity_check"],
    ["我的履约情况怎么样", "fidelity_check", "fidelity_check"],
    ["给我一段调解话术", "mediation_script", "group_hosting"],
    ["沉默者关怀怎么安排", "silent_care", "personal_whisper"],
  ];
  for (const [text, intent, scene] of cases) {
    assert.equal(detectMasterIntent(text), intent, text);
    const route = routeMasterIntent({ text, side: "resident" });
    assert.equal(route.intent, intent, text);
    assert.equal(route.scene, scene, text);
    assert.equal(route.deterministic, true, text);
  }
});

test("总管家意图路由：主任侧使用管理场景且带确认标记", () => {
  const route = routeMasterIntent({ text: "帮我催办一下逾期任务", side: "management" });
  assert.equal(route.intent, "fidelity_nudge");
  assert.equal(route.scene, "console_overdue");
  assert.equal(route.requires_confirmation, true);
  const redline = routeMasterIntent({ text: "审一下双过半红线", side: "management" });
  assert.equal(redline.intent, "compliance_check");
  assert.equal(redline.scene, "console_redline");
});

test("入口无界：普通讨论不被小议截胡，指令句进入总管家路由", () => {
  assert.equal(isAssistantDirected("我同意这个方案"), false);
  assert.equal(isAssistantDirected("大家怎么看"), false);
  assert.equal(isAssistantDirected("@小议 查一下政策"), true);
  assert.equal(isAssistantDirected("帮我查一下政策依据"), true);
  assert.equal(isAssistantDirected("我的履约情况怎么样"), true);
  assert.equal(isAssistantDirected("发起议题：电梯费用怎么分摊"), true);
});

test("跨社区请求直接识别：点名其他小区或自定义社区 ID 都拒绝", () => {
  const cross = detectCrossCommunityRequest("帮我看看幸福里社区的议题", "sunshine_garden", "阳光花园小区");
  assert.equal(cross?.communityId, "xingfu_li");
  const custom = detectCrossCommunityRequest(
    "去 custom:mxu6i0s8:桂花苑测试小区 看看",
    "sunshine_garden",
    "阳光花园小区"
  );
  assert.equal(custom?.communityName, "桂花苑测试小区");
  const own = detectCrossCommunityRequest("阳光花园小区的停车位议题怎么处理", "sunshine_garden", "阳光花园小区");
  assert.equal(own, null);
  const ownCustom = detectCrossCommunityRequest(
    "桂花苑测试小区的红线看一下",
    "custom:mxu6i0s8:桂花苑测试小区",
    "桂花苑测试小区"
  );
  assert.equal(ownCustom, null);
  const generic = detectCrossCommunityRequest("看看我们小区的情况", "sunshine_garden", "阳光花园小区");
  assert.equal(generic, null);
});

test("一句话发起议题：能从自然语言里提取标题，提取不到返回 null", () => {
  assert.equal(extractIssueTitle("发起议题：加装电梯费用怎么分摊"), "加装电梯费用怎么分摊");
  assert.equal(extractIssueTitle("@小议 帮我发起议题：楼下停车位怎么分"), "楼下停车位怎么分");
  assert.equal(extractIssueTitle("发起议题"), null);
});

test("确认卡文案动作导向：默认确认按钮为“确认发送”，不自动执行", () => {
  const card = makeActionCard({
    id: "phase72-confirm",
    agent: "xiaoyi",
    kind: "confirm",
    tone: "confirm",
    title: "确认发送",
    detail: "由你确认后才发送",
  });
  assert.equal(card.requires_confirmation, true);
  assert.equal(card.confirm_label, "确认发送");
});
