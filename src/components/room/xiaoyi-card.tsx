"use client";

import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

export interface XiaoyiCardAction {
  id: string;
  label: string;
  primary?: boolean;
}

/**
 * 小议在聊天流里主动递上的卡片。
 * 纯白底、无边框、极短文案；操作是句中胶囊，而不是一排按钮。
 */
export function XiaoyiChatCard({
  title,
  description,
  actions,
  onAction,
}: {
  title: string;
  description: string;
  actions: XiaoyiCardAction[];
  onAction: (actionId: string) => void;
}) {
  return (
    <div data-testid="xiaoyi-chat-card" className="yj-card-in flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0">
        <XiaoyiFace size={28} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-5 text-gray-800">{title}</p>
        <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-5 text-gray-500">{description}</p>
        {actions.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1 text-[13px] text-gray-400">
            <span>需要我帮你</span>
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => onAction(action.id)}
                className={
                  action.primary
                    ? "yj-press rounded-full px-1.5 py-0.5 text-[13px] font-medium text-orange-600 hover:bg-orange-50"
                    : "yj-press rounded-full px-1.5 py-0.5 text-[13px] text-teal-700 hover:bg-teal-50"
                }
              >
                {action.label}
              </button>
            ))}
            <span>吗？</span>
          </div>
        )}
      </div>
    </div>
  );
}
