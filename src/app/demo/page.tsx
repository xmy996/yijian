"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { classifyContent } from "@/lib/content-safety";
import {
  DEMO_CHECKLIST,
  DEMO_COMMUNITY_NAME,
  DEMO_DIRECTOR_JUMPS,
  DEMO_ISSUES,
  DEMO_MEMBERS,
  DEMO_ROLES,
  DEMO_STAGE_LABEL,
  DEMO_TRACE_CHAINS,
  applyDemoEvents,
  buildDemoXiaoyiReply,
  maskByokKey,
  validateByokKey,
  type DemoEvent,
  type DemoIssue,
  type DemoRoleId,
  type DemoStage,
} from "@/lib/demo-sandbox";

type Mode = "preview" | "role" | "director";
type View = "big" | "console" | `issue:${string}`;
type CheckStatus = "seen" | "not_seen" | "mismatch";

const STAGE_FLOW: DemoStage[] = ["FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "CLOSED"];
const CHECK_LABEL: Record<CheckStatus, string> = { seen: "看到了", not_seen: "没看到", mismatch: "不符合" };

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function DemoPage() {
  const [mode, setMode] = useState<Mode>("preview");
  const [roleId, setRoleId] = useState<DemoRoleId>("resident");
  const [view, setView] = useState<View>("big");
  const [events, setEvents] = useState<DemoEvent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const [confirmCard, setConfirmCard] = useState<string | null>(null);
  const [bigInput, setBigInput] = useState("");
  const [issueInput, setIssueInput] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const [byokProvider, setByokProvider] = useState("deepseek");
  const [byokKey, setByokKey] = useState("");
  const [simulateFail, setSimulateFail] = useState(false);
  const [byokNotice, setByokNotice] = useState<string | null>(null);
  const [dutyTab, setDutyTab] = useState<"duty" | "report">("duty");
  const [checklist, setChecklist] = useState<Record<string, CheckStatus>>({});

  const role = DEMO_ROLES.find((item) => item.id === roleId) ?? DEMO_ROLES[0];
  const readOnly = mode !== "role";
  const canDirectorAct = mode === "role" && roleId === "director";

  useEffect(() => {
    let active = true;
    void fetch("/api/demo/sandbox", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { events?: DemoEvent[] }) : null))
      .then((payload) => {
        if (!active || !payload) return;
        setEvents(Array.isArray(payload.events) ? payload.events : []);
      })
      .catch(() => {
        // 读取失败时仍展示静态演示种子，不阻塞预览
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const derived = useMemo(() => applyDemoEvents(events), [events]);

  const liveIssues = useMemo<DemoIssue[]>(() => {
    return derived.created_issues.map((item) => ({
      id: item.id,
      title: item.title,
      stage: item.stage,
      stage_note: item.stage_note,
      summary: "由大群 @小议 确认卡在演示沙箱中实时创建；知识判例引用的来源锚点已写入演示轨迹。",
      tags: ["演示", "实时创建"],
      indicators: [{ label: "状态", value: "等待补充事实" }],
      messages: derived.issue_messages[item.id] ?? [],
      citations: [
        { layer: "规范", title: "演示规范摘要（锚点）", source_ref: "demo://normative/elevator-vote", verified: true },
        { layer: "案例", title: "演示脱敏案例（锚点）", source_ref: "demo://case/elevator-2", verified: true },
      ],
    }));
  }, [derived]);

  const allIssues = useMemo(() => [...DEMO_ISSUES, ...liveIssues], [liveIssues]);

  const activeIssue = view.startsWith("issue:")
    ? allIssues.find((issue) => issue.id === view.slice("issue:".length)) ?? null
    : null;

  const pendingApprovalCount = Math.max(0, 2 - derived.approved_joins - derived.rejected_joins);
  const checklistDone = Object.keys(checklist).length;

  async function postEvent(event: Omit<DemoEvent, "id" | "at"> & { id?: string; at?: string }): Promise<boolean> {
    if (mode !== "role") {
      setNotice("当前是只读预览/导演模式，不写演示沙箱；切到“角色体验”后可互动。");
      return false;
    }
    const full: DemoEvent = {
      ...event,
      id: event.id ?? newId("evt"),
      at: event.at ?? new Date().toISOString(),
    };
    setBusy(true);
    try {
      const response = await fetch("/api/demo/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "event", event: full }),
      });
      const payload = (await response.json().catch(() => ({}))) as { event?: DemoEvent; message?: string };
      if (!response.ok) throw new Error(payload.message ?? "演示沙箱写入失败");
      setEvents((prev) => [...prev, payload.event ?? full]);
      return true;
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "演示沙箱写入失败");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function resetSandbox() {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/demo/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset" }),
      });
      if (!response.ok) throw new Error("重置失败");
      setEvents([]);
      setConfirmCard(null);
      setBigInput("");
      setIssueInput("");
      setInvited([]);
      setByokKey("");
      setByokNotice(null);
      setNotice("演示沙箱已重置：实时消息、审批、BYOK 掩码与协同轨迹已清空；真实社区数据未受影响。");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "重置失败");
    } finally {
      setBusy(false);
    }
  }

  function handleXiaoyiSubmit(text: string, channel: string) {
    const reply = buildDemoXiaoyiReply(text, channel);
    const base: Omit<DemoEvent, "id" | "at"> = {
      kind: "xiaoyi_reply",
      channel,
      author: "小议",
      author_role: "系统主持",
      body: reply.reply,
      action: reply.confirm_issue_title ? "create_issue" : "reply",
      data: { input: text.slice(0, 80) },
    };
    if (reply.confirm_issue_title) {
      setConfirmCard(reply.confirm_issue_title);
      void postEvent({ ...base, kind: "confirm_card", body: reply.reply });
    } else {
      void postEvent(base);
    }
    setNotice("小议回应来源：演示沙箱 · 本地规则（非真实模型，不伪造 AI 来源）");
  }

  async function sendBig() {
    if (readOnly) {
      setNotice("当前只读，不写库；切到“角色体验”后可发消息。");
      return;
    }
    const text = bigInput.trim();
    if (!text) return;
    if (/@小议|问小议/.test(text) || text.startsWith("小议")) {
      handleXiaoyiSubmit(text, "community");
      setBigInput("");
      return;
    }
    if (roleId === "director" && /发起议题/.test(text)) {
      handleXiaoyiSubmit(text, "community");
      setBigInput("");
      return;
    }
    const risk = classifyContent(text);
    if (risk.level === "high") {
      setNotice(`高危内容已拦截并记录（演示）：${risk.categoryLabel} · ${risk.reason}。未写入大群。`);
      return;
    }
    if (risk.level === "medium") {
      setNotice(`中危内容进入演示待审队列（不直接公屏）：${risk.categoryLabel} · ${risk.reason}。`);
      return;
    }
    const ok = await postEvent({ kind: "message", channel: "community", author: role.actor_name, author_role: role.label, body: text });
    if (ok) setBigInput("");
  }

  function startIssueFromBig() {
    if (readOnly) {
      setNotice("当前只读，不写库；切到“角色体验”后可发起议题。");
      return;
    }
    setBigInput("@小议 帮我把这件事发成议题：");
  }

  function askXiaoyiFromBig() {
    if (readOnly) {
      setNotice("当前只读，不写库；切到“角色体验”后可问小议。");
      return;
    }
    if (!bigInput.trim()) {
      setBigInput("@小议 ");
      return;
    }
    handleXiaoyiSubmit(bigInput, "community");
    setBigInput("");
  }

  async function sendIssue() {
    if (!activeIssue || readOnly) return;
    const text = issueInput.trim();
    if (!text) return;
    if (/@小议|问小议/.test(text)) {
      handleXiaoyiSubmit(text, activeIssue.id);
      setIssueInput("");
      return;
    }
    const risk = classifyContent(text);
    if (risk.level === "high") {
      setNotice(`高危内容已拦截并记录（演示）：${risk.categoryLabel} · ${risk.reason}。`);
      return;
    }
    if (risk.level === "medium") {
      setNotice(`中危内容进入演示待审队列（不直接公屏）：${risk.categoryLabel}。`);
      return;
    }
    const ok = await postEvent({ kind: "message", channel: activeIssue.id, author: role.actor_name, author_role: role.label, body: text });
    if (ok) setIssueInput("");
  }

  async function confirmCreateIssue() {
    if (!confirmCard) return;
    const title = confirmCard;
    setConfirmCard(null);
    const issueId = newId("demo-issue-live");
    const ok = await postEvent({ kind: "issue_created", issue_id: issueId, issue_title: title, author: role.actor_name, author_role: role.label, body: `确认创建议题：${title}` });
    if (ok) {
      setView(`issue:${issueId}`);
      setNotice(`已创建议题群「${title}」（演示沙箱），并追加知识判例引用轨迹。`);
    }
  }

  async function approveJoin(approve: boolean) {
    if (!canDirectorAct) {
      setNotice("请在“角色体验”中切到“主任”再审批（审批只写演示沙箱）。");
      return;
    }
    await postEvent({
      kind: "approval",
      action: approve ? "approve" : "reject",
      author: "王主任",
      author_role: "主任",
      body: approve ? "已通过 1 位邻居的加入申请（演示）" : "已拒绝 1 位邻居的加入申请（演示）",
    });
    setNotice(approve ? "已通过加入申请（演示沙箱），审计已记录。" : "已拒绝加入申请（演示沙箱），申请人可重新申请。");
  }

  async function remind(text: string) {
    if (!canDirectorAct) {
      setNotice("请在“角色体验”中切到“主任”再催办。");
      return;
    }
    await postEvent({ kind: "remind", author: "王主任", author_role: "主任", body: text });
    setNotice(`已记录催办：${text}`);
  }

  async function saveByok() {
    if (!canDirectorAct) {
      setNotice("请在“角色体验”中切到“主任”再配置 BYOK。");
      return;
    }
    const check = validateByokKey(byokKey);
    if (!check.ok) {
      setByokNotice(check.message);
      return;
    }
    const masked = maskByokKey(byokKey);
    setByokKey("");
    const ok = await postEvent({ kind: "byok", author: "王主任", author_role: "主任", data: { provider: byokProvider, masked } });
    if (ok) setByokNotice(`${check.message} 当前掩码：${masked}（真实密钥已清空，不上传、不落库）`);
  }

  async function testByok() {
    if (!canDirectorAct) {
      setNotice("请在“角色体验”中切到“主任”再测试 BYOK。");
      return;
    }
    if (!derived.byok.configured) {
      setByokNotice("尚未保存本社区 BYOK 配置，当前使用平台默认模型。");
      return;
    }
    const action = simulateFail ? "fail" : "ok";
    await postEvent({ kind: "byok_test", author: "王主任", author_role: "主任", action });
    setByokNotice(
      simulateFail
        ? "本社区 BYOK：连接测试失败（演示）。平台默认模型仍可用，已自动回退平台默认模型。"
        : "本社区 BYOK：连接测试正常（演示）。平台默认模型仍保留为兜底。"
    );
  }

  function jump(target: string) {
    if (target === "big-group") setView("big");
    else if (target === "console") setView("console");
    else if (target === "trace") setTraceOpen(true);
    else if (target.startsWith("issue-")) setView(`issue:${target}`);
  }

  function exportDemo() {
    const payload = {
      demo: true,
      community: DEMO_COMMUNITY_NAME,
      exported_at: new Date().toISOString(),
      events,
      derived_traces: derived.traces,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cuifang-demo-export.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice("已导出演示沙箱数据（本地 JSON，不含真实密钥与真实社区数据）。");
  }

  const inputDisabled = readOnly || busy;

  return (
    <div data-testid="demo-sandbox" className="min-h-screen w-full overflow-x-hidden bg-[#fbf7f0] text-stone-800">
      <header className="sticky top-0 z-30 border-b border-orange-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-3 py-2.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <Link href="/" className="text-[11px] text-stone-400 hover:text-stone-700">← 返回议见</Link>
            <h1 className="truncate text-base font-semibold text-[#123f3b] sm:text-lg">
              议见 · 演示案例沙盘 <span className="ml-1 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-medium text-orange-800">DEMO 演示</span>
            </h1>
            <p className="hidden text-[11px] text-stone-400 sm:block">翠芳小区（演示）· 独立 community_id · 不影响真实社区数据</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "preview", label: "成果预览" },
                { id: "role", label: "角色体验" },
                { id: "director", label: "导演/对比" },
              ] as Array<{ id: Mode; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`demo-mode-${item.id}`}
                onClick={() => {
                  setMode(item.id);
                  setNotice(null);
                }}
                className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                  mode === item.id ? "bg-[#123f3b] text-white" : "border border-stone-200 bg-white text-stone-600 hover:border-teal-300"
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="demo-trace-toggle"
              onClick={() => setTraceOpen(true)}
              className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1.5 text-[11px] font-medium text-teal-800"
            >
              协同轨迹
            </button>
          </div>
        </div>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-3 pb-2 text-[11px] sm:px-5">
          {mode === "preview" && (
            <span data-testid="demo-readonly-badge" className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-600">
              成果预览 · 只读 · 不写库
            </span>
          )}
          {mode === "role" && (
            <>
              <span className="rounded-full bg-teal-50 px-2.5 py-1 text-teal-800" data-testid="demo-role-badge">
                角色体验 · 当前：{role.label}（{role.actor_name}）
              </span>
              <div className="flex flex-wrap gap-1">
                {DEMO_ROLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`demo-role-${item.id}`}
                    onClick={() => {
                      setRoleId(item.id);
                      setNotice(null);
                    }}
                    className={`rounded-full px-2.5 py-1 ${
                      roleId === item.id ? "bg-orange-600 text-white" : "border border-stone-200 bg-white text-stone-600"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void resetSandbox()}
                disabled={busy}
                data-testid="demo-reset"
                className="rounded-full border border-orange-300 bg-white px-2.5 py-1 text-orange-800 disabled:opacity-50"
              >
                一键重置沙箱
              </button>
            </>
          )}
          {mode === "director" && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-900">导演/对比模式 · 指定跳转 + 预期效果清单</span>
          )}
          {!loaded && <span className="text-stone-400">正在读取演示沙箱记录…</span>}
        </div>
      </header>

      {notice && (
        <div className="mx-auto max-w-6xl px-3 pt-2 sm:px-5">
          <p data-testid="demo-notice" className="rounded-xl border border-teal-100 bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900">
            {notice}
          </p>
        </div>
      )}

      {mode === "director" && (
        <section data-testid="demo-director-panel" className="mx-auto grid max-w-6xl gap-3 px-3 pt-3 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="rounded-2xl border border-orange-200 bg-white p-3.5 shadow-sm">
            <h2 className="text-sm font-semibold text-stone-800">导演跳转</h2>
            <p className="mt-0.5 text-[11px] text-stone-400">直接跳到指定议题阶段、大群、主任台或协同轨迹；不写真实数据。</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DEMO_DIRECTOR_JUMPS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`demo-jump-${item.id}`}
                  onClick={() => jump(item.id)}
                  className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] text-teal-900 hover:bg-teal-100"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="mt-2 rounded-lg bg-stone-50 px-2.5 py-2 text-[11px] leading-5 text-stone-500">
              对比建议顺序：大群 → 电梯议题群 → 主任台 → 协同轨迹。逐项在右侧清单勾选“看到了 / 没看到 / 不符合”。
            </p>
          </div>
          <div className="rounded-2xl border border-orange-200 bg-white p-3.5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h2 className="text-sm font-semibold text-stone-800">预期效果清单</h2>
              <span data-testid="demo-checklist-progress" className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] text-teal-800">
                已核对 {checklistDone} / {DEMO_CHECKLIST.length}
              </span>
            </div>
            <ul data-testid="demo-checklist" className="mt-2 space-y-2">
              {DEMO_CHECKLIST.map((item) => (
                <li key={item.id} className="rounded-xl border border-stone-100 bg-stone-50/60 p-2.5">
                  <p className="text-[11px] font-medium leading-5 text-stone-800">{item.label}</p>
                  <p className="mt-0.5 text-[10px] leading-4 text-stone-400">{item.hint}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {(Object.keys(CHECK_LABEL) as CheckStatus[]).map((status) => (
                      <button
                        key={status}
                        type="button"
                        data-testid={`check-${item.id}-${status}`}
                        onClick={() => setChecklist((prev) => ({ ...prev, [item.id]: status }))}
                        className={`rounded-full px-2.5 py-1 text-[10px] ${
                          checklist[item.id] === status
                            ? status === "seen"
                              ? "bg-teal-700 text-white"
                              : status === "not_seen"
                                ? "bg-amber-500 text-white"
                                : "bg-red-600 text-white"
                            : "border border-stone-200 bg-white text-stone-500"
                        }`}
                      >
                        {CHECK_LABEL[status]}
                      </button>
                    ))}
                    {item.target && (
                      <button
                        type="button"
                        onClick={() => jump(item.target!)}
                        className="ml-auto text-[10px] text-teal-700 underline decoration-dotted"
                      >
                        去核对
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <main className="mx-auto max-w-6xl px-3 py-3 sm:px-5">
        <nav className="flex gap-1.5 overflow-x-auto pb-1" aria-label="演示沙盘导航">
          <button
            type="button"
            data-testid="demo-view-big"
            onClick={() => setView("big")}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-medium ${
              view === "big" ? "bg-[#123f3b] text-white" : "border border-stone-200 bg-white text-stone-600"
            }`}
          >
            社区大群
          </button>
          {allIssues.slice(0, 5).map((issue) => (
            <button
              key={issue.id}
              type="button"
              data-testid={`demo-view-${issue.id}`}
              onClick={() => setView(`issue:${issue.id}`)}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs ${
                view === `issue:${issue.id}` ? "bg-[#123f3b] text-white" : "border border-stone-200 bg-white text-stone-600"
              }`}
            >
              {issue.title}
            </button>
          ))}
          <button
            type="button"
            data-testid="demo-view-console"
            onClick={() => setView("console")}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-medium ${
              view === "console" ? "bg-[#123f3b] text-white" : "border border-orange-200 bg-orange-50 text-orange-900"
            }`}
          >
            主任台
          </button>
          <select
            aria-label="更多演示议题与已结案"
            data-testid="demo-view-more"
            value={view.startsWith("issue:") && allIssues.slice(0, 5).every((item) => `issue:${item.id}` !== view) ? view : ""}
            onChange={(event) => {
              if (event.target.value) setView(event.target.value as View);
            }}
            className="shrink-0 rounded-xl border border-stone-200 bg-white px-2 py-1.5 text-xs text-stone-600"
          >
            <option value="">更多议题 / 已结案</option>
            {allIssues.slice(5).map((issue) => (
              <option key={issue.id} value={`issue:${issue.id}`}>
                {issue.title} · {DEMO_STAGE_LABEL[issue.stage]}
              </option>
            ))}
          </select>
        </nav>

        {/* 社区大群 */}
        {view === "big" && (
          <section data-testid="demo-big-group" className="mt-2 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex flex-wrap items-start gap-2">
              <XiaoyiFace size={40} state="idle" />
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-stone-900">{DEMO_COMMUNITY_NAME} · 社区大群</h2>
                <p className="text-[11px] leading-5 text-stone-400">
                  演示标签 · 社区居民日常：公告 / 邻里互助 / 金点子 / 发起议题。
                </p>
              </div>
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-500">演示成员 {DEMO_MEMBERS.length} 人</span>
            </div>

            <div data-testid="demo-big-posts" className="mt-3 space-y-2">
              {derived.big_posts.map((post) => (
                <article key={post.id} className="rounded-xl border border-stone-100 bg-stone-50/60 p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="font-medium text-stone-700">{post.author}</span>
                    <span className="text-stone-400">{post.author_role}</span>
                    <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-orange-800">{post.kind}</span>
                    <span className="rounded-full bg-stone-200 px-1.5 py-0.5 text-stone-500">{post.tag}</span>
                    {post.realtime && <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-teal-800">实时沙箱</span>}
                    <span className="ml-auto text-stone-400">{post.at}</span>
                  </div>
                  <p className="mt-1 break-words text-[12px] leading-5 text-stone-700">{post.body}</p>
                </article>
              ))}
            </div>

            {confirmCard && (
              <div data-testid="demo-confirm-card" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-[11px] font-medium text-amber-900">确认卡 · 是否创建议题群？</p>
                <p className="mt-1 break-words text-[12px] text-stone-700">议题标题：{confirmCard}</p>
                <p className="mt-1 text-[10px] text-stone-500">确认前不创建议题、不写数据；确认后只写入演示沙箱并匹配演示规范/案例。</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    data-testid="demo-confirm-create"
                    onClick={() => void confirmCreateIssue()}
                    className="rounded-full bg-teal-700 px-3 py-1.5 text-[11px] text-white disabled:opacity-50"
                  >
                    确认创建议题群
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCard(null)}
                    className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-500"
                  >
                    再改改
                  </button>
                </div>
              </div>
            )}

            <div className="mt-3 rounded-xl border border-teal-100 bg-teal-50/40 p-2.5">
              <label htmlFor="demo-big-input" className="sr-only">在大群输入消息</label>
              <textarea
                id="demo-big-input"
                data-testid="demo-big-input"
                value={bigInput}
                onChange={(event) => setBigInput(event.target.value)}
                disabled={inputDisabled}
                rows={2}
                placeholder={readOnly ? "只读预览：切到“角色体验”后可发消息、@小议、发起议题" : `以 ${role.actor_name} 身份在大群发言，或 @小议 提问…`}
                className="w-full resize-none rounded-lg border border-teal-100 bg-white px-2.5 py-2 text-[12px] leading-5 outline-none focus:border-teal-400 disabled:bg-stone-50 disabled:text-stone-400"
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="demo-big-issue"
                  disabled={readOnly}
                  onClick={startIssueFromBig}
                  className="rounded-full border border-orange-300 bg-white px-3 py-1.5 text-[11px] text-orange-800 disabled:opacity-40"
                >
                  发起议题
                </button>
                <button
                  type="button"
                  data-testid="demo-big-ask"
                  disabled={readOnly}
                  onClick={askXiaoyiFromBig}
                  className="rounded-full border border-teal-300 bg-white px-3 py-1.5 text-[11px] text-teal-800 disabled:opacity-40"
                >
                  问小议
                </button>
                <button
                  type="button"
                  data-testid="demo-big-send"
                  disabled={readOnly || busy || !bigInput.trim()}
                  onClick={() => void sendBig()}
                  className="ml-auto rounded-full bg-orange-600 px-4 py-1.5 text-[11px] font-medium text-white disabled:opacity-40"
                >
                  发送
                </button>
              </div>
              <p className="mt-1 text-[10px] text-stone-400">
                大群底部只保留“发起议题 / 问小议 / 发送”；需要进入议事流程时点“发起议题”。
              </p>
            </div>
          </section>
        )}

        {/* 议题群 */}
        {activeIssue && (
          <section data-testid="demo-issue-view" className="mt-2 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex flex-wrap items-start gap-2">
              <XiaoyiFace size={40} state={activeIssue.stage === "EMERGENCY" ? "listening" : "idle"} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="break-words text-sm font-semibold text-stone-900">{activeIssue.title}</h2>
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] text-orange-800">演示议题</span>
                  <span data-testid="demo-issue-stage" className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] text-teal-900">
                    {DEMO_STAGE_LABEL[activeIssue.stage]}
                  </span>
                </div>
                <p className="mt-0.5 break-words text-[11px] leading-5 text-stone-500">{activeIssue.stage_note}</p>
              </div>
              <button
                type="button"
                data-testid="demo-invite-button"
                onClick={() => setInviteOpen(true)}
                className="shrink-0 rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-orange-800"
              >
                邀请邻居
              </button>
            </div>

            <div data-testid="demo-issue-stage-bar" className="mt-3 flex flex-wrap items-center gap-1">
              {activeIssue.stage === "EMERGENCY" ? (
                <span className="rounded-full bg-red-100 px-2.5 py-1 text-[10px] font-medium text-red-800">紧急直通车 · 先处置后补流程</span>
              ) : (
                STAGE_FLOW.map((stage, index) => {
                  const currentIndex = STAGE_FLOW.indexOf(activeIssue.stage);
                  const done = currentIndex >= 0 && index < currentIndex;
                  const current = stage === activeIssue.stage;
                  return (
                    <span
                      key={stage}
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        current
                          ? "bg-[#123f3b] text-white"
                          : done
                            ? "bg-teal-50 text-teal-800"
                            : "bg-stone-100 text-stone-400"
                      }`}
                    >
                      {index + 1}. {DEMO_STAGE_LABEL[stage]}{done ? " ✓" : ""}
                    </span>
                  );
                })
              )}
            </div>

            <div className="mt-3 grid gap-2 md:grid-cols-2">
              <div className="rounded-xl bg-stone-50 p-2.5">
                <p className="text-[11px] font-medium text-stone-700">议题摘要</p>
                <p className="mt-1 break-words text-[11px] leading-5 text-stone-600">{activeIssue.summary}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {activeIssue.tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] text-orange-800">{tag}</span>
                  ))}
                </div>
              </div>
              {activeIssue.indicators.length > 0 && (
                <div className="rounded-xl bg-teal-50/50 p-2.5" data-testid="demo-issue-indicators">
                  <p className="text-[11px] font-medium text-teal-900">利益指标</p>
                  <dl className="mt-1 grid grid-cols-2 gap-1.5">
                    {activeIssue.indicators.map((item) => (
                      <div key={item.label} className="rounded-lg bg-white/80 px-2 py-1.5">
                        <dt className="text-[10px] text-stone-400">{item.label}</dt>
                        <dd className="break-words text-[11px] font-medium text-stone-700">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>

            {activeIssue.cross_note && (
              <p data-testid="demo-cross-note" className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
                {activeIssue.cross_note}
              </p>
            )}

            {activeIssue.compliance && (
              <div data-testid="demo-compliance" className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3">
                <p className="text-[11px] font-semibold text-red-800">合规红线拦截（{activeIssue.stage === "CONSOLIDATING" ? "固化前" : "处理中"}）</p>
                <p className="mt-1 break-words text-[11px] leading-5 text-red-900">{activeIssue.compliance.redline}</p>
                <p className="mt-1 break-words text-[11px] leading-5 text-stone-700">双过半风险：{activeIssue.compliance.risk}</p>
                {activeIssue.compliance.pending_precedent && (
                  <p className="mt-1 break-words text-[11px] leading-5 text-amber-800">待核实判例：{activeIssue.compliance.pending_precedent}</p>
                )}
              </div>
            )}

            {activeIssue.emergency && (
              <div data-testid="demo-emergency" className="mt-2 rounded-xl border border-red-200 bg-red-50/70 p-3">
                <p className="text-[11px] font-semibold text-red-800">{activeIssue.emergency.lane}</p>
                <p className="mt-1 break-words text-[11px] text-stone-700">{activeIssue.emergency.filing}</p>
                <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-[11px] leading-5 text-stone-600">
                  {activeIssue.emergency.steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
              </div>
            )}

            {activeIssue.position_cards && activeIssue.position_cards.length > 0 && (
              <div data-testid="demo-position-cards" className="mt-3">
                <h3 className="text-xs font-semibold text-stone-800">立场卡（主张 + 理由 + 可接受边界）</h3>
                <div className="mt-1.5 grid gap-2 md:grid-cols-2">
                  {activeIssue.position_cards.map((card) => (
                    <div key={`${card.author}-${card.position}`} className="rounded-xl border border-orange-100 bg-orange-50/30 p-2.5">
                      <p className="text-[11px] font-medium text-stone-800">{card.author} <span className="text-[10px] font-normal text-stone-400">· {card.identity}</span></p>
                      <p className="mt-1 break-words text-[11px] text-stone-700">主张：{card.position}</p>
                      <p className="mt-0.5 break-words text-[10px] leading-4 text-stone-500">理由：{card.reasons}</p>
                      <p className="mt-0.5 break-words text-[10px] leading-4 text-teal-800">可接受边界：{card.boundary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeIssue.pause_report && (
              <div data-testid="demo-pause-report" className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-[11px] font-semibold text-amber-900">休会报告（暂停不是失败，是正式产出）</p>
                <p className="mt-1 break-words text-[11px] text-stone-600">触发：{activeIssue.pause_report.trigger}</p>
                <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                  <div><p className="text-[10px] font-medium text-teal-800">已达成</p><ul className="mt-0.5 list-disc pl-4 text-[10px] leading-4 text-stone-600">{activeIssue.pause_report.reached.map((x) => <li key={x}>{x}</li>)}</ul></div>
                  <div><p className="text-[10px] font-medium text-red-700">仍卡住</p><ul className="mt-0.5 list-disc pl-4 text-[10px] leading-4 text-stone-600">{activeIssue.pause_report.unresolved.map((x) => <li key={x}>{x}</li>)}</ul></div>
                  <div><p className="text-[10px] font-medium text-amber-800">缺失信息</p><p className="mt-0.5 text-[10px] leading-4 text-stone-600">{activeIssue.pause_report.missing}</p></div>
                </div>
              </div>
            )}

            {activeIssue.proposals && activeIssue.proposals.length > 0 && (
              <div data-testid="demo-proposals" className="mt-3">
                <h3 className="text-xs font-semibold text-stone-800">方案包对比（非裁决，仅列出满足/未满足）</h3>
                <div className="mt-1.5 grid gap-2 md:grid-cols-2">
                  {activeIssue.proposals.map((bundle) => (
                    <div key={bundle.id} className="rounded-xl border border-teal-100 bg-teal-50/40 p-2.5">
                      <p className="text-[11px] font-semibold text-teal-900">{bundle.label}</p>
                      <p className="mt-1 text-[10px] font-medium text-teal-800">满足</p>
                      <ul className="list-disc pl-4 text-[10px] leading-4 text-stone-600">{bundle.satisfies.map((x) => <li key={x}>{x}</li>)}</ul>
                      <p className="mt-1 text-[10px] font-medium text-amber-800">未满足</p>
                      <ul className="list-disc pl-4 text-[10px] leading-4 text-stone-600">{bundle.unmet.map((x) => <li key={x}>{x}</li>)}</ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeIssue.blind_review && activeIssue.blind_review.length > 0 && (
              <div data-testid="demo-blind-review" className="mt-3 rounded-xl bg-stone-50 p-2.5">
                <h3 className="text-xs font-semibold text-stone-800">盲评记录（评价方案，不评价邻居）</h3>
                <ul className="mt-1 space-y-1">
                  {activeIssue.blind_review.map((item) => (
                    <li key={`${item.author}-${item.bundle}`} className="break-words text-[11px] text-stone-600">
                      {item.author} → 方案 {item.bundle} · <span className="font-medium">{item.rating}</span> · {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeIssue.minority_opinions && activeIssue.minority_opinions.length > 0 && (
              <div data-testid="demo-minority" className="mt-3 rounded-xl border border-purple-100 bg-purple-50/50 p-2.5">
                <h3 className="text-xs font-semibold text-purple-900">未采纳的少数意见及理由（强制记录）</h3>
                <ul className="mt-1 space-y-1">
                  {activeIssue.minority_opinions.map((item) => (
                    <li key={`${item.party}-${item.opinion}`} className="break-words text-[11px] leading-5 text-stone-700">
                      <span className="font-medium">{item.party}</span>：{item.opinion} <span className="text-stone-500">（理由：{item.reason}）</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeIssue.consensus_card && (
              <div data-testid="demo-consensus-card" className="mt-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3">
                <p className="text-xs font-semibold text-teal-900">谈拢卡（{activeIssue.consensus_card.confirmed_at}）</p>
                <ul className="mt-1 list-disc pl-4 text-[11px] leading-5 text-stone-700">
                  {activeIssue.consensus_card.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
                <p className="mt-2 text-[10px] font-medium text-purple-900">少数意见</p>
                <ul className="mt-0.5 space-y-0.5 text-[10px] leading-4 text-stone-600">
                  {activeIssue.consensus_card.minority.map((item) => (
                    <li key={item.opinion} className="break-words">{item.party}：{item.opinion}（{item.reason}）</li>
                  ))}
                </ul>
                <p className="mt-2 text-[10px] font-medium text-stone-700">任务清单</p>
                <ul className="mt-1 space-y-1">
                  {activeIssue.consensus_card.tasks.map((task) => (
                    <li key={task.desc} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-white px-2 py-1.5 text-[10px]">
                      <span className="min-w-0 flex-1 break-words text-stone-700">{task.desc} · {task.assignee} · {task.due}</span>
                      <span className={`rounded-full px-2 py-0.5 ${task.status === "逾期" ? "bg-red-100 text-red-700" : task.status === "已完成" ? "bg-teal-100 text-teal-800" : "bg-amber-100 text-amber-800"}`}>
                        {task.status}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 break-words rounded-lg bg-white px-2 py-1.5 text-[10px] text-stone-600">履约凭证：{activeIssue.consensus_card.fulfillment_proof}</p>
              </div>
            )}

            {activeIssue.citations && activeIssue.citations.length > 0 && (
              <div data-testid="demo-citations" className="mt-3">
                <h3 className="text-xs font-semibold text-stone-800">知识引用（可核对来源锚点）</h3>
                <ul className="mt-1 space-y-1">
                  {activeIssue.citations.map((cite) => (
                    <li key={cite.source_ref} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-100 bg-white px-2.5 py-1.5 text-[10px]">
                      <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-teal-800">{cite.layer}</span>
                      <span className="break-words text-stone-700">{cite.title}</span>
                      <span className={`rounded-full px-1.5 py-0.5 ${cite.verified ? "bg-stone-100 text-stone-500" : "bg-amber-100 text-amber-900"}`}>
                        {cite.verified ? "演示锚点" : "待核实 · 不引用"}
                      </span>
                      <span className="w-full break-all text-stone-400">{cite.source_ref}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-3">
              <h3 className="text-xs font-semibold text-stone-800">议见厅消息流</h3>
              <div data-testid="demo-issue-messages" className="mt-1.5 max-h-[320px] space-y-2 overflow-y-auto rounded-xl bg-stone-50 p-2.5">
                {(derived.issue_messages[activeIssue.id] ?? activeIssue.messages).map((message) => (
                  <div key={message.id} className="rounded-xl bg-white px-2.5 py-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      {message.kind === "xiaoyi" ? <XiaoyiFace size={22} state="speaking" /> : null}
                      <span className="font-medium text-stone-700">{message.author}</span>
                      <span className="text-stone-400">{message.author_role}</span>
                      {message.kind !== "text" && message.kind !== "xiaoyi" && (
                        <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-orange-800">
                          {message.kind === "card" ? "立场卡/谈拢卡" : message.kind === "pause" ? "休会报告" : message.kind === "proposal" ? "方案包" : "系统"}
                        </span>
                      )}
                      <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-stone-500">{message.tag}</span>
                      <span className="ml-auto text-stone-400">{message.at}</span>
                    </div>
                    <p className="mt-1 break-words text-[11px] leading-5 text-stone-700">{message.body}</p>
                  </div>
                ))}
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <label htmlFor="demo-issue-input" className="sr-only">在议题群输入消息</label>
                <input
                  id="demo-issue-input"
                  data-testid="demo-issue-input"
                  value={issueInput}
                  onChange={(event) => setIssueInput(event.target.value)}
                  disabled={inputDisabled}
                  placeholder={readOnly ? "只读预览：切到“角色体验”后可在此发言 / @小议" : `以 ${role.actor_name} 身份在议题群发言 / @小议…`}
                  className="min-w-0 flex-1 rounded-full border border-teal-100 bg-white px-3 py-1.5 text-[11px] outline-none focus:border-teal-400 disabled:bg-stone-50 disabled:text-stone-400"
                />
                <button
                  type="button"
                  data-testid="demo-issue-ask"
                  disabled={readOnly}
                  onClick={() => {
                    if (!issueInput.trim()) {
                      setIssueInput("@小议 ");
                      return;
                    }
                    handleXiaoyiSubmit(issueInput, activeIssue.id);
                    setIssueInput("");
                  }}
                  className="rounded-full border border-teal-300 bg-white px-3 py-1.5 text-[11px] text-teal-800 disabled:opacity-40"
                >
                  问小议
                </button>
                <button
                  type="button"
                  data-testid="demo-issue-send"
                  disabled={readOnly || busy || !issueInput.trim()}
                  onClick={() => void sendIssue()}
                  className="rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-medium text-white disabled:opacity-40"
                >
                  发送
                </button>
              </div>
              <p className="mt-1 text-[10px] text-stone-400">议题群才有阶段条、立场卡、方案包与谈拢卡；大群只做日常与发起议题。</p>
            </div>
          </section>
        )}

        {/* 主任台 */}
        {view === "console" && (
          <section data-testid="demo-console" className="mt-2 space-y-3">
            <div className="rounded-2xl border border-orange-200 bg-white p-3.5 shadow-sm sm:p-4">
              <div className="flex flex-wrap items-start gap-2">
                <XiaoyiFace size={40} state="idle" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-stone-900">翠芳小区（演示）· 主任台</h2>
                  <p className="text-[11px] text-stone-400">王主任 · 主持人视角 · 演示数据，不写真实社区</p>
                </div>
                <button
                  type="button"
                  data-testid="demo-console-trace"
                  onClick={() => setTraceOpen(true)}
                  className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] text-teal-800"
                >
                  看协同轨迹
                </button>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                {[
                  ["待审批", pendingApprovalCount],
                  ["逾期", 3],
                  ["静默", 2],
                  ["合规红线", 1],
                  ["知识待核实", 1],
                  ["积分兑换待核销", 1],
                  ["沉默者", 3],
                  ["判例待核实", 1],
                ].map(([label, value]) => (
                  <span key={String(label)} className="rounded-full bg-stone-100 px-2 py-1 text-stone-600">
                    {label} <b className="text-stone-800">{value}</b>
                  </span>
                ))}
              </div>

              <div data-testid="demo-priority-card" className="mt-3 rounded-2xl border-2 border-orange-300 bg-gradient-to-br from-orange-50 to-white p-3.5">
                <p className="text-[10px] font-medium text-orange-800">首屏只突出 1 张 · 最优先行动卡</p>
                <h3 className="mt-1 break-words text-sm font-semibold text-stone-900">先处理 5号楼外墙维修双过半风险</h3>
                <p className="mt-1 break-words text-[11px] leading-5 text-stone-600">签字 42/72 户，面积占比未核验；未补清册前不能进入维修基金表决。</p>
                <p className="mt-1 text-[10px] text-stone-500">责任人：物业王师傅 · 12-21 前 · 合规红线 1 条</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid="demo-action-task"
                    onClick={() => void remind("生成 5号楼外墙维修面积清册任务，12-21 前完成")}
                    className="rounded-full bg-[#123f3b] px-3 py-1.5 text-[11px] text-white disabled:opacity-40"
                    disabled={!canDirectorAct || busy}
                  >
                    生成面积清册任务
                  </button>
                  <button
                    type="button"
                    data-testid="demo-action-remind"
                    onClick={() => void remind("催办物业王师傅：面积清册与维修基金公示材料")}
                    className="rounded-full border border-orange-300 bg-white px-3 py-1.5 text-[11px] text-orange-800 disabled:opacity-40"
                    disabled={!canDirectorAct || busy}
                  >
                    派发催办
                  </button>
                  <button
                    type="button"
                    onClick={() => void remind("暂缓 5号楼外墙维修表决公示，待面积核验完成")}
                    className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-[11px] text-stone-600 disabled:opacity-40"
                    disabled={!canDirectorAct || busy}
                  >
                    暂缓公示表决
                  </button>
                </div>
                {!canDirectorAct && (
                  <p className="mt-1 text-[10px] text-stone-400">只读/非主任角色：切到“角色体验 → 主任”后可审批、催办、配置 BYOK。</p>
                )}
              </div>
            </div>

            <details data-testid="demo-console-more" className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
              <summary className="cursor-pointer text-xs font-semibold text-stone-700">
                其余待办与主任设置（待审批 {pendingApprovalCount} · 逾期 3 · 静默 2 · 合规红线 1 · 知识待核实 1 · 积分待核销 1 · 沉默者 3 · 判例待核实 1）
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="rounded-xl bg-stone-50 p-2.5" data-testid="demo-join-approvals">
                  <h3 className="text-[11px] font-semibold text-stone-800">待审批加入（{pendingApprovalCount}）</h3>
                  {pendingApprovalCount === 0 ? (
                    <p className="mt-1 text-[10px] text-stone-400">演示待审批已处理完。</p>
                  ) : (
                    <ul className="mt-1 space-y-1.5">
                      {DEMO_DIRECTOR_APPROVALS.slice(0, pendingApprovalCount).map((item) => (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-white px-2 py-1.5">
                          <span className="min-w-0 flex-1 text-[10px] text-stone-600">
                            <b className="text-stone-800">{item.name}</b> · {item.detail} · {item.source}
                          </span>
                          <span className="flex gap-1">
                            <button
                              type="button"
                              data-testid="demo-approve"
                              disabled={!canDirectorAct || busy}
                              onClick={() => void approveJoin(true)}
                              className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] text-white disabled:opacity-40"
                            >
                              通过
                            </button>
                            <button
                              type="button"
                              data-testid="demo-reject"
                              disabled={!canDirectorAct || busy}
                              onClick={() => void approveJoin(false)}
                              className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] text-stone-500 disabled:opacity-40"
                            >
                              拒绝
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {derived.reminders.length > 0 && (
                    <p className="mt-1.5 text-[10px] text-teal-800">已催办记录：{derived.reminders.slice(-2).join("；")}</p>
                  )}
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">逾期任务（3）与静默议题（2）</h3>
                  <ul className="mt-1 space-y-1 text-[10px] text-stone-600">
                    {DEMO_DIRECTOR_OVERDUE.map((item) => (
                      <li key={item.id} className="flex flex-wrap justify-between gap-1 rounded-lg bg-white px-2 py-1">
                        <span className="break-words">{item.title} · {item.owner} · {item.due}</span>
                        <span className="text-red-700">{item.status}</span>
                      </li>
                    ))}
                    {DEMO_DIRECTOR_SILENT.map((item) => (
                      <li key={item.id} className="flex flex-wrap justify-between gap-1 rounded-lg bg-white px-2 py-1">
                        <span>静默：{item.title}</span>
                        <span className="text-amber-700">{item.note}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">社区基础信息 · 楼栋 / 白名单</h3>
                  <ul className="mt-1 space-y-0.5 text-[10px] leading-4 text-stone-600">
                    <li>社区名称：翠芳小区（演示）· 独立 community_id：demo:cuifang</li>
                    <li>地址：翠芳路 18 号（演示地址）</li>
                    <li>楼栋：6 栋 · 72 户 · 14 位演示成员（含张大爷、李阿姨、小陈、王主任、物业王师傅、租户小刘）</li>
                    <li>白名单：已导入 12 条预登记（演示）· 名单不公开、仅服务端校验</li>
                    <li>待审批：2 位邻居（白名单未命中 1 · 自动通过关闭 1）</li>
                    <li>角色构成：主持人 / 物业 / 业主 / 租户 / 家属</li>
                  </ul>
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">合规红线 · 知识审核 · 判例库</h3>
                  <ul className="mt-1 space-y-0.5 text-[10px] leading-4 text-stone-600">
                    {DEMO_DIRECTOR_REDLINES.map((item) => <li key={item.id}>红线：{item.title}（{item.level}）· {item.detail}</li>)}
                    <li>知识审核（1 待审）：单元门禁改造费用分摊（脱敏案例）；已通过：同街道加装电梯分摊案例</li>
                    <li>判例库待核实（1）：网传外地外墙维修“全体同意”判例 · 未找到可溯源原文，暂不引用</li>
                  </ul>
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">积分商城 · 兑换待核销（1）</h3>
                  <ul className="mt-1 space-y-0.5 text-[10px] leading-4 text-stone-600">
                    <li>待核销：张大爷 · 500 积分兑换折叠梯借用券（演示）</li>
                    <li>积分商城：{DEMO_POINTS_MALL.join(" / ")}</li>
                  </ul>
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">履约台账</h3>
                  <ul className="mt-1 space-y-0.5 text-[10px] leading-4 text-stone-600">
                    {DEMO_FULFILLMENT.map((item) => (
                      <li key={item.task}>{item.task} · {item.owner} · <b>{item.status}</b> · 凭证：{item.proof}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">沉默者代表（3）</h3>
                  <ul className="mt-1 space-y-0.5 text-[10px] leading-4 text-stone-600">
                    {DEMO_SILENT_REPRESENTATIVES.map((item) => <li key={item.name}>{item.name} · {item.note}</li>)}
                  </ul>
                </div>

                <div data-testid="demo-duty-report" className="rounded-xl border border-teal-100 bg-teal-50/40 p-2.5 md:col-span-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[11px] font-semibold text-stone-800">值班 / 汇报大屏切换</h3>
                    <div className="ml-auto flex gap-1">
                      <button
                        type="button"
                        data-testid="demo-duty-tab"
                        onClick={() => setDutyTab("duty")}
                        className={`rounded-full px-2.5 py-1 text-[10px] ${dutyTab === "duty" ? "bg-[#123f3b] text-white" : "border border-stone-200 bg-white text-stone-600"}`}
                      >
                        值班台
                      </button>
                      <button
                        type="button"
                        data-testid="demo-report-tab"
                        onClick={() => setDutyTab("report")}
                        className={`rounded-full px-2.5 py-1 text-[10px] ${dutyTab === "report" ? "bg-orange-600 text-white" : "border border-stone-200 bg-white text-stone-600"}`}
                      >
                        汇报大屏
                      </button>
                    </div>
                  </div>
                  {dutyTab === "duty" ? (
                    <div data-testid="demo-duty-panel" className="mt-2 rounded-xl bg-white p-2.5">
                      <p className="text-[11px] font-semibold text-teal-900">今日值班台</p>
                      <p className="text-[10px] text-stone-400">当下要处理的事 · 值班员小许 · 演示</p>
                      <ul className="mt-1 list-disc pl-4 text-[10px] leading-4 text-stone-600">
                        {DEMO_DUTY_ITEMS.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ) : (
                    <div data-testid="demo-report-panel" className="mt-2 rounded-xl bg-orange-50 p-2.5">
                      <p className="text-[11px] font-semibold text-orange-900">周度汇报大屏</p>
                      <p className="text-[10px] text-stone-400">周期数据与复盘 · 演示数据</p>
                      <dl className="mt-1 grid grid-cols-2 gap-1.5">
                        {DEMO_REPORT_METRICS.map((item) => (
                          <div key={item.label} className="rounded-lg bg-white px-2 py-1.5">
                            <dt className="text-[10px] text-stone-400">{item.label}</dt>
                            <dd className="text-[11px] font-medium text-stone-700">{item.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              </div>
            </details>

            <details data-testid="demo-console-tools" className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
              <summary className="cursor-pointer text-xs font-semibold text-stone-700">
                工具层（默认收起）：AI 模型 BYOK · 数据导出 / 重置
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div data-testid="demo-byok" className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">AI 模型 BYOK（演示）</h3>
                  <p className="mt-1 text-[10px] leading-4 text-stone-600">
                    本社区状态：<b data-testid="demo-byok-status">{derived.byok.status}</b>
                    {derived.byok.configured ? ` · ${derived.byok.provider} · 掩码 ${derived.byok.masked}` : " · 使用平台默认模型"}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-4 text-stone-500">平台默认模型：可用（演示状态，独立于本社区 BYOK）</p>
                  {derived.byok.last_test_message && (
                    <p
                      data-testid="demo-byok-message"
                      className={`mt-1 break-words rounded-lg px-2 py-1.5 text-[10px] leading-4 ${
                        derived.byok.status === "本社区配置测试失败" ? "bg-amber-100 text-amber-900" : "bg-teal-50 text-teal-800"
                      }`}
                    >
                      {derived.byok.last_test_message}
                    </p>
                  )}
                  {byokNotice && <p className="mt-1 break-words rounded-lg bg-white px-2 py-1.5 text-[10px] text-stone-600">{byokNotice}</p>}
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    <select
                      aria-label="BYOK 服务商"
                      value={byokProvider}
                      disabled={!canDirectorAct}
                      onChange={(event) => setByokProvider(event.target.value)}
                      className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-[11px] disabled:opacity-50"
                    >
                      <option value="deepseek">DeepSeek（演示）</option>
                      <option value="openai">OpenAI 兼容（演示）</option>
                      <option value="custom">自定义网关（演示）</option>
                    </select>
                    <input
                      type="password"
                      aria-label="BYOK 密钥（只转掩码）"
                      data-testid="demo-byok-key"
                      value={byokKey}
                      disabled={!canDirectorAct}
                      onChange={(event) => setByokKey(event.target.value)}
                      placeholder={canDirectorAct ? "输入测试密钥（只保存掩码）" : "切到主任角色可配置"}
                      autoComplete="off"
                      className="min-w-0 rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-[11px] disabled:opacity-50"
                    />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="demo-byok-save"
                      disabled={!canDirectorAct || busy}
                      onClick={() => void saveByok()}
                      className="rounded-full bg-teal-700 px-2.5 py-1 text-[10px] text-white disabled:opacity-40"
                    >
                      保存掩码
                    </button>
                    <button
                      type="button"
                      data-testid="demo-byok-test"
                      disabled={!canDirectorAct || busy}
                      onClick={() => void testByok()}
                      className="rounded-full border border-teal-300 bg-white px-2.5 py-1 text-[10px] text-teal-800 disabled:opacity-40"
                    >
                      测试连接
                    </button>
                    <label className="flex items-center gap-1 text-[10px] text-stone-500">
                      <input
                        type="checkbox"
                        checked={simulateFail}
                        disabled={!canDirectorAct}
                        onChange={(event) => setSimulateFail(event.target.checked)}
                        className="h-3 w-3 accent-orange-600"
                      />
                      模拟本社区测试失败
                    </label>
                  </div>
                  <p className="mt-1 text-[10px] leading-4 text-stone-400">
                    安全说明：真实密钥不上传、不落库、不显示；只保存并展示末尾 4 位掩码。测试失败只会提示“本社区配置失败并回退平台默认模型”。
                  </p>
                </div>

                <div className="rounded-xl bg-stone-50 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">数据导出 / 重置入口</h3>
                  <p className="mt-1 text-[10px] leading-4 text-stone-500">
                    导出仅生成当前演示沙箱的本地 JSON（不含真实密钥/手机号）；重置会清空实时消息、审批、BYOK 掩码与动态轨迹，不影响真实社区。
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      data-testid="demo-export"
                      onClick={exportDemo}
                      className="rounded-full border border-orange-300 bg-white px-3 py-1.5 text-[10px] text-orange-800"
                    >
                      导出演示数据
                    </button>
                    <button
                      type="button"
                      data-testid="demo-console-reset"
                      disabled={readOnly || busy}
                      onClick={() => void resetSandbox()}
                      className="rounded-full bg-orange-600 px-3 py-1.5 text-[10px] text-white disabled:opacity-40"
                    >
                      一键重置演示沙箱
                    </button>
                  </div>
                  {readOnly && <p className="mt-1 text-[10px] text-stone-400">只读/导演模式不写库；切到“角色体验”可重置。</p>}
                </div>
              </div>
            </details>
          </section>
        )}
      </main>

      {inviteOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-testid="demo-invite-overlay"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3 max-md:p-0"
            onClick={() => setInviteOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="邀请邻居（演示）"
              data-testid="demo-invite-panel"
              onClick={(event) => event.stopPropagation()}
              className="max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-4 shadow-xl max-md:max-h-none max-md:h-full max-md:max-w-none max-md:rounded-none"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-stone-900">邀请邻居进议题群（演示）</h2>
                <button type="button" onClick={() => setInviteOpen(false)} className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] text-stone-600">
                  关闭
                </button>
              </div>
              <p className="mt-1 text-[11px] leading-5 text-stone-500">
                居中等候面板，不遮挡顶部阶段条与聊天输入；移动端全屏展示。邀请仅写入演示沙箱。
              </p>
              <ul className="mt-2 space-y-1.5">
                {DEMO_MEMBERS.filter((member) => !["王主任", "小议"].includes(member.name)).slice(0, 7).map((member) => (
                  <li key={member.id} className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-stone-50 px-2.5 py-2">
                    <span className="min-w-0 flex-1 text-[11px] text-stone-700">
                      {member.name} <span className="text-[10px] text-stone-400">· {member.identity} · {member.tag}</span>
                    </span>
                    <button
                      type="button"
                      data-testid={`demo-invite-send-${member.id}`}
                      onClick={() =>
                        setInvited((prev) => (prev.includes(member.id) ? prev : [...prev, member.id]))
                      }
                      disabled={invited.includes(member.id) || readOnly}
                      className="rounded-full border border-orange-300 bg-white px-2.5 py-1 text-[10px] text-orange-800 disabled:opacity-50"
                    >
                      {invited.includes(member.id) ? "已邀请（演示）" : "邀请"}
                    </button>
                  </li>
                ))}
              </ul>
              {readOnly && <p className="mt-2 text-[10px] text-stone-400">只读预览：不会真的发出邀请，切到“角色体验”可模拟发送。</p>}
            </div>
          </div>,
          document.body
        )}

      {traceOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div data-testid="demo-trace-overlay" className="fixed inset-0 z-50 flex justify-end bg-black/25" onClick={() => setTraceOpen(false)}>
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="多智能体协同轨迹"
              data-testid="demo-trace-drawer"
              onClick={(event) => event.stopPropagation()}
              className="flex h-full w-full max-w-md flex-col overflow-hidden bg-white shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-3 py-2.5">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-stone-900">多智能体协同轨迹</h2>
                  <p className="text-[10px] text-stone-400">预置链路标注“演示记录”；真实交互只追加“实时交互 · 沙箱”。</p>
                </div>
                <button
                  type="button"
                  data-testid="demo-trace-close"
                  onClick={() => setTraceOpen(false)}
                  className="shrink-0 rounded-full bg-stone-100 px-2.5 py-1 text-[11px] text-stone-600"
                >
                  关闭
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
                {DEMO_TRACE_CHAINS.map((chain) => (
                  <section key={chain.id} data-testid={`demo-trace-${chain.id}`} className="rounded-xl border border-orange-100 bg-orange-50/30 p-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-1">
                      <h3 className="min-w-0 flex-1 break-words text-[11px] font-semibold text-stone-800">{chain.title}</h3>
                      <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] text-orange-800">演示记录</span>
                    </div>
                    <ol className="mt-2 space-y-2">
                      {chain.steps.map((step) => (
                        <li key={step.id} className="rounded-lg bg-white px-2.5 py-2">
                          <div className="flex flex-wrap items-center gap-1 text-[10px]">
                            <span className="rounded-full bg-[#123f3b] px-1.5 py-0.5 text-white">步骤 {step.order}</span>
                            <span className="rounded-full bg-teal-50 px-1.5 py-0.5 font-medium text-teal-900">{step.agent}</span>
                            <span className={`rounded-full px-1.5 py-0.5 ${step.needs_confirm ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-500"}`}>
                              {step.needs_confirm ? "需确认" : "无需确认"}
                            </span>
                            <span className={`rounded-full px-1.5 py-0.5 ${step.executed ? "bg-teal-100 text-teal-900" : "bg-stone-100 text-stone-500"}`}>
                              {step.executed ? "已执行" : "未执行"}
                            </span>
                            <span className="ml-auto text-stone-400">{step.source}</span>
                          </div>
                          <p className="mt-1 break-words text-[11px] font-medium text-stone-800">{step.title}</p>
                          <p className="mt-0.5 break-words text-[10px] leading-4 text-stone-500">输入摘要：{step.input}</p>
                          <p className="mt-0.5 break-words text-[10px] leading-4 text-stone-600">输出摘要：{step.output}</p>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
                <section data-testid="demo-trace-realtime" className="rounded-xl border border-teal-100 bg-teal-50/30 p-2.5">
                  <h3 className="text-[11px] font-semibold text-stone-800">实时交互 · 沙箱（{derived.traces.length}）</h3>
                  {derived.traces.length === 0 ? (
                    <p className="mt-1 text-[10px] leading-4 text-stone-400">还没有实时交互。切到“角色体验”发消息、@小议、审批或配置 BYOK，这里会实时追加轨迹，不在公屏刷屏。</p>
                  ) : (
                    <ol className="mt-1.5 space-y-2">
                      {derived.traces.map((step) => (
                        <li key={step.id} className="rounded-lg bg-white px-2.5 py-2">
                          <div className="flex flex-wrap items-center gap-1 text-[10px]">
                            <span className="rounded-full bg-teal-700 px-1.5 py-0.5 text-white">实时</span>
                            <span className="rounded-full bg-teal-50 px-1.5 py-0.5 font-medium text-teal-900">{step.agent}</span>
                            <span className={`rounded-full px-1.5 py-0.5 ${step.needs_confirm ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-500"}`}>
                              {step.needs_confirm ? "需确认" : "无需确认"}
                            </span>
                            <span className={`rounded-full px-1.5 py-0.5 ${step.executed ? "bg-teal-100 text-teal-900" : "bg-stone-100 text-stone-500"}`}>
                              {step.executed ? "已执行" : "未执行"}
                            </span>
                            <span className="ml-auto text-stone-400">{step.source}</span>
                          </div>
                          <p className="mt-1 break-words text-[11px] font-medium text-stone-800">{step.title}</p>
                          <p className="mt-0.5 break-words text-[10px] leading-4 text-stone-500">输入摘要：{step.input}</p>
                          <p className="mt-0.5 break-words text-[10px] leading-4 text-stone-600">输出摘要：{step.output}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            </aside>
          </div>,
          document.body
        )}
    </div>
  );
}

const DEMO_DIRECTOR_APPROVALS = [
  { id: "join-1", name: "刘女士", detail: "5号楼2单元 · 手机尾号 6621（演示）", source: "白名单未命中 · 申请审批" },
  { id: "join-2", name: "赵先生", detail: "2号楼1单元 · 手机尾号 3308（演示）", source: "白名单命中 · 自动通过关闭" },
];

const DEMO_DIRECTOR_OVERDUE = [
  { id: "ov-1", title: "收取 1号楼 60 户分摊费用", owner: "楼长老吴", due: "12-17", status: "逾期 2 天" },
  { id: "ov-2", title: "上传外墙维修面积清册", owner: "物业王师傅", due: "12-21", status: "临期催办" },
  { id: "ov-3", title: "更新养宠公约便袋箱点位", owner: "孙姐", due: "12-18", status: "逾期 1 天" },
];

const DEMO_DIRECTOR_SILENT = [
  { id: "s-1", title: "2号楼门禁意见征集", note: "72 小时无新增发言" },
  { id: "s-2", title: "4号楼公共晾晒区", note: "仅 1 人表达" },
];

const DEMO_DIRECTOR_REDLINES = [
  { id: "red-1", title: "5号楼外墙维修双过半未核验", level: "红线拦截", detail: "面积占比未核验，表决结果不得生效。" },
];

const DEMO_POINTS_MALL = ["500 积分 · 折叠梯借用券", "800 积分 · 便袋箱认领证书", "1200 积分 · 社区共享工具借阅"];

const DEMO_FULFILLMENT = [
  { task: "1号楼门禁改造收费", owner: "楼长老吴", status: "逾期", proof: "合同/发票/验收单（演示）" },
  { task: "外墙面积清册", owner: "物业王师傅", status: "进行中", proof: "面积清册初稿（演示）" },
  { task: "热水管抢修备案", owner: "物业王师傅", status: "已完成", proof: "街道备案回执 CF-20261219-01（演示）" },
];

const DEMO_SILENT_REPRESENTATIVES = [
  { name: "周奶奶（家属代）", note: "长者 · 倾向语音/电话，可由家属代读" },
  { name: "租户小刘", note: "租户代表 · 晚 20:00 后方便" },
  { name: "陈律师", note: "专业意见者 · 可协助核对条款" },
];

const DEMO_DUTY_ITEMS = ["2 位加入申请待审批", "1 条内容安全中危待审", "1 件紧急直通车已备案", "30 分钟内响应热线 2 起"];

const DEMO_REPORT_METRICS = [
  { label: "本周议题", value: "6 个（含 1 已结案）" },
  { label: "达成谈拢卡", value: "1 份" },
  { label: "履约完成率", value: "68%（演示）" },
  { label: "内容安全拦截", value: "高危 2 · 中危 3 · 低危放行 18" },
];
