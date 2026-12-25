import test from "node:test";
import assert from "node:assert/strict";
import {
  CASE_STEP_LABELS,
  GUEST_CASE_KEY,
  GUEST_CASE_TITLE_MAX,
  GUEST_CASE_TTL_MS,
  RESUME_CASE_KEY,
  clearGuestCase,
  clearResumeCase,
  createGuestCase,
  nextStepForIntent,
  readGuestCase,
  readResumeCase,
  saveResumeCase,
  toResumePayload,
  truncateTitle,
  updateGuestCase,
  type CaseStorage,
} from "../src/lib/service-case.ts";

function memoryStorage(initial: Record<string, string> = {}): CaseStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
}

const NOW = new Date("2026-12-24T02:00:00Z");

test("创建委托单：本地生成 guest- 前缀 id，并写入存储", () => {
  const storage = memoryStorage();
  const record = createGuestCase(
    { title: "我想反映 3 号楼电梯费分摊", intent: "report_issue" },
    { storage, now: NOW }
  );
  assert.ok(record);
  assert.match(record!.case_id, /^guest-/);
  assert.equal(record!.intent, "report_issue");
  assert.equal(record!.step, "recorded");
  assert.equal(record!.last_waiter, "concierge");
  assert.equal(record!.updated_at, NOW.toISOString());
  assert.ok(storage.dump()[GUEST_CASE_KEY]);

  const read = readGuestCase(storage, NOW);
  assert.deepEqual(read, record);
});

test("再次创建复用同一 case_id，只更新内容与时间", () => {
  const storage = memoryStorage();
  const first = createGuestCase({ title: "电梯费", intent: "report_issue" }, { storage, now: NOW });
  const later = new Date(NOW.getTime() + 60_000);
  const second = createGuestCase({ title: "电梯费分摊", intent: "report_issue" }, { storage, now: later });
  assert.equal(second!.case_id, first!.case_id);
  assert.equal(second!.title, "电梯费分摊");
  assert.equal(second!.created_at, first!.created_at);
  assert.equal(second!.updated_at, later.toISOString());
});

test("标题按 40 字截断，保留首尾可读性", () => {
  const long = "关于三号楼加装电梯的费用分摊争议以及低层住户采光补偿与维保成本测算的补充说明还要再补一份审计安排";
  const title = truncateTitle(long);
  assert.equal(Array.from(title).length, GUEST_CASE_TITLE_MAX + 1); // 40 字 + 省略号
  assert.ok(title.endsWith("…"));
  assert.equal(truncateTitle("  短标题  "), "短标题");
  const record = createGuestCase({ title: long, intent: "report_issue" }, { storage: memoryStorage(), now: NOW });
  assert.equal(record!.title, title);
});

test("超过 24 小时自动过期并清掉本地记录", () => {
  const storage = memoryStorage();
  createGuestCase({ title: "电梯费", intent: "report_issue" }, { storage, now: NOW });
  const later = new Date(NOW.getTime() + GUEST_CASE_TTL_MS + 1000);
  assert.equal(readGuestCase(storage, later), null);
  assert.equal(storage.dump()[GUEST_CASE_KEY], undefined);
});

test("JSON 损坏时返回 null 并清理，不抛错", () => {
  const storage = memoryStorage({ [GUEST_CASE_KEY]: "{not-json" });
  assert.equal(readGuestCase(storage, NOW), null);
  assert.equal(storage.dump()[GUEST_CASE_KEY], undefined);
});

test("字段非法（intent 不在白名单）时视为无委托", () => {
  const payload = {
    case_id: "guest-x",
    title: "随便",
    intent: "vote_now",
    step: "recorded",
    summary: "x",
    last_waiter: "concierge",
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
  };
  const storage = memoryStorage({ [GUEST_CASE_KEY]: JSON.stringify(payload) });
  assert.equal(readGuestCase(storage, NOW), null);
});

test("updateGuestCase 只改允许字段，并刷新 updated_at", () => {
  const storage = memoryStorage();
  createGuestCase({ title: "电梯费", intent: "report_issue" }, { storage, now: NOW });
  const later = new Date(NOW.getTime() + 5000);
  const updated = updateGuestCase(
    { step: "waiting_login", summary: "等你登记后继续", last_waiter: "xiaoyi" },
    { storage, now: later }
  );
  assert.equal(updated!.step, "waiting_login");
  assert.equal(updated!.summary, "等你登记后继续");
  assert.equal(updated!.last_waiter, "xiaoyi");
  assert.equal(updated!.updated_at, later.toISOString());
  assert.equal(updated!.title, "电梯费");
});

test("没有委托时 update 返回 null，不凭空创建", () => {
  assert.equal(updateGuestCase({ step: "closed" }, { storage: memoryStorage(), now: NOW }), null);
});

test("clearGuestCase 清空本地委托", () => {
  const storage = memoryStorage();
  createGuestCase({ title: "电梯费", intent: "report_issue" }, { storage, now: NOW });
  clearGuestCase(storage);
  assert.equal(readGuestCase(storage, NOW), null);
});

test("toResumePayload 只带交接所需字段，不含敏感信息", () => {
  const record = createGuestCase(
    { title: "我想反映 3 号楼电梯费分摊", intent: "report_issue" },
    { storage: memoryStorage(), now: NOW }
  );
  const payload = toResumePayload(record!);
  assert.deepEqual(Object.keys(payload).sort(), [
    "case_id",
    "intent",
    "last_waiter",
    "saved_at",
    "step",
    "summary",
    "title",
  ]);
  assert.equal(payload.title, record!.title);
  assert.equal(payload.intent, "report_issue");
});

test("交接摘要可保存、读取、清除", () => {
  const storage = memoryStorage();
  const record = createGuestCase({ title: "电梯费分摊", intent: "report_issue" }, { storage, now: NOW });
  saveResumeCase(record!, storage);
  assert.ok(storage.dump()[RESUME_CASE_KEY]);
  const resume = readResumeCase(storage);
  assert.equal(resume!.case_id, record!.case_id);
  assert.equal(resume!.title, "电梯费分摊");
  clearResumeCase(storage);
  assert.equal(readResumeCase(storage), null);
});

test("交接摘要损坏时返回 null，不抛错", () => {
  const storage = memoryStorage({ [RESUME_CASE_KEY]: "[]" });
  assert.equal(readResumeCase(storage), null);
});

test("存储写入抛错时仍返回委托对象，页面不崩", () => {
  const broken: CaseStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("quota exceeded");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  const record = createGuestCase({ title: "电梯费", intent: "report_issue" }, { storage: broken, now: NOW });
  assert.ok(record);
  assert.equal(record!.title, "电梯费");
  assert.doesNotThrow(() => clearGuestCase(broken));
});

test("步骤文案与下一步提示齐全，供委托单卡片直接展示", () => {
  for (const [step, label] of Object.entries(CASE_STEP_LABELS)) {
    assert.ok(label.length > 0, `${step} 缺文案`);
  }
  for (const intent of ["report_issue", "find_community", "view_public_issues", "try_demo", "login", "dont_know", "other"] as const) {
    assert.ok(nextStepForIntent(intent).length > 0, `${intent} 缺下一步说明`);
  }
});
