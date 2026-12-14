"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { useCompanionName } from "@/lib/companion-name";

export type CompanionGuideScene =
  | "issue"
  | "announcement"
  | "community_announcement"
  | "mutual_aid"
  | "position_reason"
  | "position_boundary"
  | "stress_test"
  | "task_progress"
  | "onboarding_complaint"
  | "community_profile"
  | "kb_entry"
  | "companion_chat"
  | "consensus_json";

interface GuideTemplate {
  label: string;
  text: string;
}

const PRESETS: Record<CompanionGuideScene, { tips: string[]; templates: GuideTemplate[] }> = {
  issue: {
    tips: ["别慌，先写清“谁被什么事影响”，再写大家卡在哪一个条件上。", "这里只收集事实与分歧，不需要你现在就给出完美方案。"],
    templates: [
      { label: "争议描述模板", text: "我们目前在______上有分歧。受到影响的是______，大家主要在______和______之间难以取舍。希望先把事实、影响和各自能接受的条件说清楚。" },
      { label: "一句话模板", text: "这件事主要关系到______，目前最大的争议是______，希望相关邻居一起把______说清楚。" },
    ],
  },
  announcement: {
    tips: ["公告最重要的是时间、影响范围和需要居民配合的动作。", "涉及安排与责任时只写已确认的信息，不把计划写成既成事实。"],
    templates: [
      { label: "正式公告模板", text: "【事项】______\n【时间】______\n【影响范围】______\n【居民配合事项】______\n【咨询与反馈】______" },
      { label: "施工通知模板", text: "因______需要，计划于______在______进行______。期间可能影响______，现场将由______负责协调。给您带来不便，敬请谅解。" },
    ],
  },
  community_announcement: {
    tips: ["先说时间和事项，再说谁需要做什么，邻居扫一眼就能看懂。"],
    templates: [
      { label: "社区通知模板", text: "各位邻居好，______将于______进行______，涉及______。请大家提前______，如有特殊情况请联系______。" },
      { label: "简短提醒模板", text: "提醒大家：______时间将______，请______的邻居提前留意。谢谢配合。" },
    ],
  },
  mutual_aid: {
    tips: ["写清需要什么、什么时候需要、在哪个大致区域，方便邻居判断能否帮上忙。"],
    templates: [
      { label: "互助求助模板", text: "想请邻居帮忙：我在______附近，______时间需要______。如果方便，请私信我联系，先谢谢大家。" },
      { label: "闲置共享模板", text: "我这里有______可以______，暂定于______在______交接。有需要的邻居可以留言或私信。" },
    ],
  },
  position_reason: {
    tips: ["理由只说真实影响：生活、老人孩子、费用、采光、噪音，不需要评价对方。"],
    templates: [
      { label: "影响说明模板", text: "主要是因为这件事会直接影响我的______，尤其是______。我希望先把这部分实际影响说清楚，再讨论怎么分担。" },
      { label: "事实理由模板", text: "目前已经发生或可以确认的情况是______，它给我带来的具体影响是______，所以我希望先解决______。" },
    ],
  },
  position_boundary: {
    tips: ["边界写“满足什么就能继续谈”，比只写“绝对不行”更容易找到出口。"],
    templates: [
      { label: "条件边界模板", text: "1. 施工或实施时间限定为______\n2. 费用、补偿或分摊口径写清______\n3. 后期维护责任由______承担" },
      { label: "可交换条件模板", text: "如果能够落实______，我可以接受______；如果暂时做不到，我希望至少有______作为过渡安排。" },
    ],
  },
  stress_test: {
    tips: ["先把主张和底线写成两句实话，压力测试只检查是否经得起追问，不判断对错。"],
    templates: [
      { label: "立场自检模板", text: "我的主张是______，因为______。我最多能接受______；对于______，我暂时没有足够信息，需要先核实。" },
      { label: "条件自检模板", text: "我愿意讨论______，前提是______有明确安排。我不能确认的是______，希望先看到书面依据。" },
    ],
  },
  task_progress: {
    tips: ["只写现场真实发生的进度，最好带时间、对象和下一步，不夸大完成度。"],
    templates: [
      { label: "现场进度模板", text: "今天已向______提交／说明______，目前确认到的情况是______。下一步将在______前完成______，并及时同步凭证。" },
      { label: "受阻说明模板", text: "目前已完成______，卡在______。我已联系______协调，预计下一次反馈时间是______。" },
    ],
  },
  onboarding_complaint: {
    tips: ["这里不用客气，也不用写公文，直接把最烦的一件事说出来。"],
    templates: [
      { label: "电梯烦心事", text: "3 号楼电梯又坏了，老人上下楼很不方便，我希望先明确什么时候修、谁来负责。" },
      { label: "噪音烦心事", text: "楼下晚上的噪音影响孩子休息，我希望先约定合理时段，再说怎么监督。" },
    ],
  },
  community_profile: {
    tips: ["只写可核实的社区条件，例如建成年代、居民结构、车位与公共设施，不给邻居贴标签。"],
    templates: [
      { label: "社区名片模板", text: "本小区建成于______，共有______栋楼、约______户。老年居民约占______，现有地面车位约______个，主要公共设施包括______。" },
      { label: "现实条件模板", text: "本小区目前______，居民日常主要使用______。在讨论相关议题时，需要特别留意______和______的实际限制。" },
    ],
  },
  kb_entry: {
    tips: ["尽量保留原文与适用条件，不写原文没有的条号、金额或政策结论。"],
    templates: [
      { label: "规则整理模板", text: "【适用范围】______\n【具体事项】______\n【原文规定】______\n【办理或协商流程】______\n【补充说明】______" },
      { label: "案例记录模板", text: "【背景】______\n【主要分歧】______\n【实际处理过程】______\n【最终结果】______\n【可借鉴与未解决问题】______" },
    ],
  },
  companion_chat: {
    tips: ["随便说，不用组织成公文。告诉我你最卡的一点，我们再慢慢拆。"],
    templates: [
      { label: "帮我理思路", text: "我现在最纠结的是______，最担心______。请先帮我把事实、诉求和能接受的条件分开，不要替我表态。" },
      { label: "帮我换种说法", text: "我原本想说：______。请保留我的真实诉求，换成更清楚、也更不容易引起对立的表达。" },
    ],
  },
  consensus_json: {
    tips: ["这里建议逐项核对，不用整段模板覆盖。必须保留少数意见及理由，来源方案和同意方不能伪造。", "修改任何实质内容都会使旧确认失效，需要相关方重新逐项确认。"],
    templates: [],
  },
};

/** 通用输入向导：包住现有 textarea，不改变受控状态或表单提交方式。 */
export function CompanionTextareaGuide({
  scene,
  ownerId = null,
  className = "",
  placement = "bottom",
  children,
}: {
  scene: CompanionGuideScene;
  ownerId?: string | null;
  className?: string;
  /** 页面底部输入框向上弹出，避免超出屏幕或遮住小议伴脸部 */
  placement?: "top" | "bottom";
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const { name } = useCompanionName(ownerId);
  const preset = PRESETS[scene];
  const open = hovered || pinned;

  useEffect(() => {
    if (!pinned) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setPinned(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [pinned]);

  function applyTemplate(text: string) {
    const textarea = rootRef.current?.querySelector("textarea");
    if (!textarea || textarea.disabled || textarea.readOnly) return;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, text);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.focus();
    setPinned(false);
    setHovered(false);
  }

  return (
    <div
      ref={rootRef}
      className={`relative [&_textarea]:pr-11 ${className}`}
      onMouseLeave={() => setHovered(false)}
    >
      {children}
      <button
        type="button"
        data-testid={`textarea-guide-${scene}`}
        aria-label={`${name}提供填写模板`}
        aria-expanded={open}
        onMouseEnter={() => setHovered(true)}
        onClick={() => setPinned((current) => !current)}
        className="yj-press absolute right-1.5 top-1.5 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-orange-200 bg-white/90 shadow-[0_5px_16px_rgba(194,65,12,0.16)] backdrop-blur transition hover:-translate-y-0.5 hover:border-orange-300"
      >
        <XiaoyiFace size={29} className="yj-mascot-float" />
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-orange-500" aria-hidden />
      </button>

      {open && (
        <div
          data-testid={`textarea-guide-popover-${scene}`}
          role="dialog"
          aria-label={`${name}的填写建议`}
          className={`yj-bubble-in absolute right-0 z-40 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-orange-200 bg-[#fffdf8] p-3.5 shadow-[0_18px_45px_rgba(68,45,28,0.18)] ${
            placement === "top" ? "bottom-11" : "top-11"
          }`}
        >
          <div className="flex items-center gap-2">
            <XiaoyiFace size={32} />
            <div>
              <p className="text-xs font-semibold text-stone-800">{name}的填表小抄</p>
              <p className="text-[10px] text-orange-700">别慌，把烂摊子交给我，先理清最核心的一条。</p>
            </div>
          </div>
          <div className="mt-2.5 space-y-1.5">
            {preset.tips.slice(0, 2).map((tip) => (
              <p key={tip} className="rounded-xl rounded-tl-sm bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-950">
                {tip}
              </p>
            ))}
          </div>
          {preset.templates.length > 0 && (
            <div className="mt-2.5 space-y-2">
              {preset.templates.map((template) => (
                <button
                  key={template.label}
                  type="button"
                  data-testid={`textarea-guide-template-${scene}-${template.label}`}
                  onClick={() => applyTemplate(template.text)}
                  className="group w-full rounded-xl border border-orange-100 bg-white px-3 py-2 text-left transition hover:border-orange-300 hover:bg-orange-50/60"
                >
                  <span className="flex items-center justify-between gap-2 text-[11px] font-medium text-orange-800">
                    {template.label}
                    <span className="text-[10px] font-normal text-stone-400 group-hover:text-orange-700">填入并编辑 →</span>
                  </span>
                  <span className="mt-1 line-clamp-2 whitespace-pre-line text-[10px] leading-4 text-stone-500">{template.text}</span>
                </button>
              ))}
              <p className="text-[10px] leading-4 text-stone-400">模板只会填入当前输入框，你可以继续修改，不会自动提交或发布。</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
