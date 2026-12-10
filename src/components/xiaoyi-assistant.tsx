"use client";

import { useState } from "react";
import Link from "next/link";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

/**
 * 全局常驻的「小议」智能助手：首页、智库、治理台都能找到它。
 * 不同页面给不同开场白，只做引导与答疑入口，不替用户做决定。
 */

const GREETINGS: Record<
  "home" | "kb" | "console",
  { title: string; lines: string[]; links: Array<{ href: string; label: string }> }
> = {
  home: {
    title: "今天想解决哪件烦心事？",
    lines: [
      "发起议题前，我会先帮你看本小区有没有吵过的类似问题，避免踩同一个坑。",
      "拿不准怎么开口，也可以先点「帮我组织立场卡」，我帮你把话捋顺。",
    ],
    links: [
      { href: "/kb", label: "去议见智库查依据" },
      { href: "/me", label: "设置我的议见分身" },
    ],
  },
  kb: {
    title: "查依据时，我先翻咱们小区的规约。",
    lines: [
      "本小区《业主公约》《停车规约》这类「土规矩」会排在国家标准前面。",
      "如果没找到可溯源的条文，我会直接说“建议人工核实”，绝不编造。",
    ],
    links: [{ href: "/", label: "回到议题列表" }],
  },
  console: {
    title: "治理台的数据我帮您盯着。",
    lines: [
      "【成效】里可以一键生成本月治理战报长图，带小区二维码，发业主群正合适。",
      "知识库别忘了把本小区公约标记为“规范层”，查依据时权重最高。",
    ],
    links: [
      { href: "/console/admin?tab=settings", label: "去系统设置" },
      { href: "/kb", label: "看看知识库" },
    ],
  },
};

export function XiaoyiAssistant({ context = "home" }: { context?: "home" | "kb" | "console" }) {
  const [open, setOpen] = useState(false);
  const content = GREETINGS[context];

  return (
    <div className="fixed bottom-20 right-3 z-30 sm:bottom-6 sm:right-6" data-testid={`xiaoyi-assistant-${context}`}>
      {open && (
        <div className="yj-mascot-pop absolute bottom-full right-0 mb-2 w-[min(84vw,300px)] rounded-2xl border border-orange-200 bg-white/97 p-3.5 shadow-[0_20px_44px_-24px_rgba(120,70,20,0.6)] backdrop-blur">
          <div className="flex items-start gap-2">
            <XiaoyiFace size={34} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-orange-800">小议 · AI 助手</p>
              <p className="mt-0.5 text-sm font-medium leading-5 text-stone-800">{content.title}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="收起小议助手"
              className="shrink-0 rounded-full px-1 text-sm text-stone-400 hover:text-stone-700"
            >
              ×
            </button>
          </div>
          <ul className="mt-2 space-y-1.5">
            {content.lines.map((line) => (
              <li key={line} className="text-[11px] leading-5 text-stone-600">
                · {line}
              </li>
            ))}
          </ul>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {content.links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-[11px] text-orange-900"
              >
                {link.label} →
              </Link>
            ))}
          </div>
          <span className="absolute -bottom-1.5 right-7 h-3 w-3 rotate-45 border-b border-r border-orange-200 bg-white" />
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? "收起小议助手" : "问小议"}
        className="flex items-center gap-2 rounded-full border border-orange-200 bg-gradient-to-b from-white to-orange-50 py-1 pl-1 pr-3 shadow-[0_12px_26px_-16px_rgba(120,70,20,0.7)] transition hover:-translate-y-0.5"
      >
        <XiaoyiFace size={34} />
        <span className="text-[11px] font-medium text-orange-900">问小议</span>
      </button>
    </div>
  );
}
