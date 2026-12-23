"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { AgentTraceTimeline } from "@/components/agent-trace-timeline";
import { formatFileSize } from "@/lib/attachments";

/** 右栏附件库条目：由议见厅消息流中的附件消息汇总而来 */
export interface RoomAttachmentItem {
  id: string;
  name: string;
  kind: "image" | "file";
  size: number;
  url: string;
  downloadUrl: string;
  sender: string;
  createdAt: string;
}

interface RoomTaskItem {
  id: string;
  description: string;
  assignee_name: string | null;
  due_date: string | null;
  status: string;
}

const TASK_STATUS_LABEL: Record<string, string> = {
  pending: "待办",
  in_progress: "进行中",
  done: "已完成",
};

/**
 * 第四十四阶段：议见厅右栏（工具与智能助手）。
 * 桌面端是常驻可折叠侧栏，移动端是右侧抽屉——同一份内容，两种容器。
 */
export function RoomRightRail({
  open,
  onOpen,
  onClose,
  issueId,
  canManage,
  toolsDisabled,
  stage,
  professionalMode,
  ttsSupported,
  autoPlay,
  onToggleAutoPlay,
  onChangeRoomMode,
  onOpenCompanion,
  onOpenKb,
  onOpenDraft,
  onOpenIcebreaker,
  onSummarize,
  onOpenStress,
  onNudge,
  attachments,
  onPreviewImage,
  keyboardOffset = 0,
  hasUpdate = false,
}: {
  open: boolean;
  keyboardOffset?: number;
  /** 小议生成了新工具 / 建议时，窄条上亮红点 */
  hasUpdate?: boolean;
  onOpen: () => void;
  onClose: () => void;
  issueId: string;
  canManage: boolean;
  toolsDisabled: boolean;
  stage: string | null;
  professionalMode: boolean;
  ttsSupported: boolean;
  autoPlay: boolean;
  onToggleAutoPlay: () => void;
  onChangeRoomMode: () => void;
  onOpenCompanion: (mode: "advise" | "sandbox") => void;
  onOpenKb: () => void;
  onOpenDraft: () => void;
  onOpenIcebreaker: () => void;
  onSummarize: () => void;
  onOpenStress: () => void;
  onNudge: () => void;
  attachments: RoomAttachmentItem[];
  onPreviewImage: (item: { url: string; name: string }) => void;
}) {
  const [tasks, setTasks] = useState<RoomTaskItem[]>([]);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeNote, setBridgeNote] = useState<string | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);

  async function generateBridge() {
    if (bridgeBusy) return;
    setBridgeBusy(true);
    setBridgeNote(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/bridge`, { method: "POST" });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "总结卡生成失败");
      window.dispatchEvent(new CustomEvent("yijian:room-refresh"));
      setBridgeNote("中立总结卡已发到议见厅，往下翻就能看到。");
    } catch (reason) {
      setBridgeNote(reason instanceof Error ? reason.message : "总结卡生成失败");
    } finally {
      setBridgeBusy(false);
    }
  }

  // 任务清单：只在面板打开时拉取一次，非成员会拿到 403，按空态处理
  useEffect(() => {
    if (!open || toolsDisabled) return;
    let active = true;
    void fetch(`/api/issues/${issueId}/tasks`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { tasks?: RoomTaskItem[] }) : null))
      .then((payload) => {
        if (!active) return;
        setTasks(payload?.tasks ?? []);
        setTasksLoaded(true);
      })
      .catch(() => {
        if (active) setTasksLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [open, toolsDisabled, issueId]);

  const imageAttachments = attachments.filter((item) => item.kind === "image").slice(0, 6);
  const fileAttachments = attachments.filter((item) => item.kind === "file").slice(0, 4);
  const pendingTasks = tasks.filter((task) => task.status !== "done");

  return (
    <>
      {!open && (
        <aside
          data-testid="room-right-strip"
          className="hidden shrink-0 flex-col items-center gap-3 border-l border-gray-100 bg-white/70 py-4 lg:flex lg:h-full lg:w-11"
        >
          <button
            type="button"
            onClick={onOpen}
            aria-label="展开小议工具面板"
            className="yj-press relative flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-sm transition hover:-translate-y-0.5"
          >
            <XiaoyiFace size={26} />
            {hasUpdate && (
              <span
                data-testid="right-strip-dot"
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white"
                aria-hidden="true"
              />
            )}
          </button>
          <span className="text-[10px] leading-4 text-gray-400 [writing-mode:vertical-rl]">小议工具</span>
          {attachments.length > 0 && (
            <span className="rounded-full bg-gray-50 px-1.5 py-0.5 text-[10px] text-gray-400">
              {attachments.length}
            </span>
          )}
        </aside>
      )}

      {open && (
        <div
          style={keyboardOffset > 0 ? { bottom: keyboardOffset } : undefined}
          className="fixed inset-0 z-50 flex justify-end lg:static lg:inset-auto lg:z-0 lg:h-full lg:w-[var(--yj-right-w)] lg:shrink-0"
          data-testid="room-right-rail"
        >
          <button
            type="button"
            aria-label="关闭小议工具面板"
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-black/30 backdrop-blur-[2px] lg:hidden"
          />
          <aside className="yj-sheet-in relative flex h-full w-[88%] max-w-sm flex-col overflow-y-auto bg-white px-4 pb-10 pt-4 shadow-2xl lg:w-full lg:max-w-none lg:border-l lg:border-gray-100 lg:px-4 lg:pb-10 lg:shadow-none">
            <div className="flex items-center gap-2">
              <XiaoyiFace size={32} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-stone-800">小议工具</p>
                <p className="text-[11px] text-gray-400">工具都在这</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="收起右栏"
                className="flex h-8 w-8 items-center justify-center rounded-full text-lg text-stone-400 transition hover:bg-gray-50"
              >
                ×
              </button>
            </div>

            <div className="mt-5 space-y-6 text-sm">
              <section>
                <h3 className="text-[11px] font-medium text-gray-400">我的工具</h3>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="companion-open"
                    onClick={() => onOpenCompanion("advise")}
                    disabled={toolsDisabled}
                    className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600 disabled:opacity-40"
                  >
                    我的议小伴
                  </button>
                  <button
                    type="button"
                    onClick={onOpenKb}
                    disabled={toolsDisabled}
                    className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600 disabled:opacity-40"
                  >
                    查依据 / 案例
                  </button>
                  <button
                    type="button"
                    data-testid="position-draft-open"
                    onClick={onOpenDraft}
                    disabled={toolsDisabled}
                    className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600 disabled:opacity-40"
                  >
                    整理立场卡
                  </button>
                  <button
                    type="button"
                    onClick={onOpenIcebreaker}
                    disabled={toolsDisabled}
                    className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600 disabled:opacity-40"
                  >
                    破冰案例
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="bridge-open"
                  onClick={() => void generateBridge()}
                  disabled={toolsDisabled || bridgeBusy}
                  className="yj-press mt-2 w-full rounded-xl bg-gradient-to-r from-teal-50 to-orange-50 p-2.5 text-left text-xs text-stone-700 ring-1 ring-teal-100 disabled:opacity-40"
                >
                  <span className="font-medium text-teal-800">跨代际翻译</span>
                  <span className="ml-1 text-[10px] text-stone-400">
                    {bridgeBusy ? "小议正在整理双方真正担心的东西…" : "生成一张双方都下得来台的中立总结卡"}
                  </span>
                </button>
                {bridgeNote && (
                  <p data-testid="bridge-note" className="mt-1.5 rounded-lg bg-stone-50 px-2 py-1.5 text-[10px] leading-4 text-stone-500">
                    {bridgeNote}
                  </p>
                )}
              </section>

              <section data-testid="right-rail-tasks">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-medium text-gray-400">任务清单</h3>
                  {canManage && (
                    <Link href={`/issue/${issueId}/minutes#tasks`} className="text-[11px] text-gray-400 underline">
                      全部
                    </Link>
                  )}
                </div>
                {!tasksLoaded ? (
                  <p className="mt-2 text-[11px] text-gray-300">加载中…</p>
                ) : pendingTasks.length === 0 ? (
                  <p className="mt-2 text-[11px] leading-5 text-gray-400">
                    暂时没有待办任务。达成共识后，谈拢卡里的任务会落到这里。
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {pendingTasks.slice(0, 4).map((task) => (
                      <li key={task.id} className="rounded-xl bg-gray-50 px-2.5 py-2">
                        <p className="text-xs leading-5 text-gray-700">{task.description}</p>
                        <p className="mt-0.5 text-[10px] text-gray-400">
                          {task.assignee_name ?? TASK_STATUS_LABEL[task.status] ?? "待办"}
                          {task.due_date ? ` · ${task.due_date}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section data-testid="right-rail-trace">
                <button
                  type="button"
                  data-testid="room-trace-toggle"
                  onClick={() => setTraceOpen((value) => !value)}
                  className="flex w-full items-center justify-between text-left"
                  aria-expanded={traceOpen}
                >
                  <h3 className="text-[11px] font-medium text-gray-400">协同轨迹</h3>
                  <span className="text-[10px] text-gray-400">{traceOpen ? "收起 ▲" : "展开 ▼"}</span>
                </button>
                {traceOpen && (
                  <div className="mt-2">
                    <AgentTraceTimeline issueId={issueId} />
                  </div>
                )}
              </section>

              <section data-testid="right-rail-attachments">
                <h3 className="text-[11px] font-medium text-gray-400">附件库</h3>
                {attachments.length === 0 ? (
                  <p className="mt-2 text-[11px] leading-5 text-gray-400">
                    还没有图片或文件。输入框旁「+」可以直接发照片和报价单。
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {imageAttachments.length > 0 && (
                      <div className="grid grid-cols-3 gap-1.5">
                        {imageAttachments.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onPreviewImage({ url: item.url, name: item.name })}
                            className="aspect-square overflow-hidden rounded-lg bg-gray-50"
                            aria-label={`预览图片 ${item.name}`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={item.url} alt={item.name} className="h-full w-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                    {fileAttachments.map((item) => (
                      <a
                        key={item.id}
                        href={item.downloadUrl}
                        className="flex items-center gap-2 rounded-xl bg-gray-50 px-2.5 py-2 text-xs text-gray-600"
                      >
                        <span aria-hidden className="text-sm">📎</span>
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        <span className="shrink-0 text-[10px] text-gray-400">{formatFileSize(item.size)}</span>
                      </a>
                    ))}
                    {attachments.length > imageAttachments.length + fileAttachments.length && (
                      <p className="text-[10px] text-gray-400">其余附件可回到聊天流中查看</p>
                    )}
                  </div>
                )}
              </section>

              {canManage && (
                <section>
                  <h3 className="text-[11px] font-medium text-gray-400">主持人工具</h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Link href={`/issue/${issueId}/minutes`} className="rounded-xl bg-gray-50 p-2.5 text-xs text-gray-600">
                      红头纪要导出
                    </Link>
                    <Link href={`/issue/${issueId}/minutes#tasks`} className="rounded-xl bg-gray-50 p-2.5 text-xs text-gray-600">
                      任务清单
                    </Link>
                    <Link href="/console/report" className="rounded-xl bg-gray-50 p-2.5 text-xs text-gray-600">
                      治理战报
                    </Link>
                    <Link href={`/console/issue/${issueId}`} className="rounded-xl bg-gray-50 p-2.5 text-xs text-gray-600">
                      主持人工作台
                    </Link>
                    <button
                      type="button"
                      onClick={onSummarize}
                      className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600"
                    >
                      小议划重点
                    </button>
                    <button
                      type="button"
                      onClick={onOpenStress}
                      disabled={!["POSITIONING", "HYBRIDIZING"].includes(stage ?? "")}
                      className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600 disabled:opacity-40"
                    >
                      压力测试
                    </button>
                    <button
                      type="button"
                      data-testid="sandbox-open"
                      onClick={() => onOpenCompanion("sandbox")}
                      className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600"
                    >
                      沙盘推演
                    </button>
                    <button
                      type="button"
                      data-testid="room-nudge"
                      onClick={onNudge}
                      className="yj-press rounded-xl bg-gray-50 p-2.5 text-left text-xs text-gray-600"
                    >
                      催办大家
                    </button>
                  </div>
                </section>
              )}

              {(canManage || ttsSupported) && (
                <section>
                  <h3 className="text-[11px] font-medium text-gray-400">房间设置</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {canManage && (
                      <button
                        type="button"
                        data-testid="room-mode-toggle"
                        onClick={onChangeRoomMode}
                        className={
                          professionalMode
                            ? "rounded-full bg-teal-700 px-3 py-1 text-[11px] text-white"
                            : "rounded-full bg-gray-50 px-3 py-1 text-[11px] text-gray-600"
                        }
                      >
                        {professionalMode ? "专业调解模式" : "极简模式 · 点我开专业"}
                      </button>
                    )}
                    {ttsSupported && (
                      <button
                        type="button"
                        data-testid="auto-speak-toggle"
                        aria-pressed={autoPlay}
                        onClick={onToggleAutoPlay}
                        className={
                          autoPlay
                            ? "rounded-full bg-teal-700 px-3 py-1 text-[11px] text-white"
                            : "rounded-full bg-gray-50 px-3 py-1 text-[11px] text-gray-600"
                        }
                      >
                        {autoPlay ? "🔊 自动播报：开" : "🔇 自动播报：关"}
                      </button>
                    )}
                  </div>
                </section>
              )}

              <p className="pb-2 text-[10px] leading-5 text-gray-300">
                小议只做整理、检索和记录，不替你投票，也不评价谁对谁错。
              </p>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
