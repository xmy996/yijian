"use client";

import { useEffect, useState } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";

/**
 * 3 分钟新手互动导览：纯前端假数据，不写任何数据库、不创建真实议题。
 * 让新用户完整走一遍：发牢骚 → 小议整理 → 加入讨论 → 生成方案 → 投票结案。
 */

const PRESET_COMPLAINTS = [
  "3 号楼电梯又坏了，物业一直不修，我受够了。",
  "楼下广场舞太吵了，孩子晚上没法写作业。",
  "地面车位全被老住户占了，新车主根本没地方停。",
];

const MOCK_POSITION = {
  position: "希望物业在 48 小时内修复电梯，并公开最近三个月的维保记录。",
  reasons: "电梯停运影响老人就医和孩子上学，且同类故障本月已出现两次。",
  boundaries: "如果无法 48 小时修复，至少先给出临时替代方案和明确时间表。",
};

const MOCK_BUNDLES = [
  {
    label: "方案 A · 先修后议",
    satisfies: ["48 小时内恢复运行", "公开维保记录", "物业承担本次维修费"],
    unmet: ["长期大修资金仍未落实"],
    budget: "本次约 8,000 元（在预算内）",
  },
  {
    label: "方案 B · 大修换新",
    satisfies: ["彻底更换老旧部件", "未来三年故障率预计下降"],
    unmet: ["需动用维修基金 60,000 元", "施工期约两周"],
    budget: "超出本议题预算 30,000 元",
  },
];

const STEPS = [
  { key: "welcome", label: "开始" },
  { key: "complaint", label: "发牢骚" },
  { key: "framing", label: "小议整理" },
  { key: "join", label: "加入讨论" },
  { key: "bundle", label: "生成方案" },
  { key: "vote", label: "投票结案" },
];

export function OnboardingTour({
  open,
  needsLogin,
  onClose,
  onCreate,
}: {
  open: boolean;
  needsLogin: boolean;
  onClose: () => void;
  onCreate: () => void;
}) {
  const [step, setStep] = useState(0);
  const [complaint, setComplaint] = useState(PRESET_COMPLAINTS[0]);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(0);
      setJoined(false);
      setComplaint(PRESET_COMPLAINTS[0]);
    }
  }, [open]);

  if (!open) return null;

  const current = STEPS[step];

  function next() {
    setStep((value) => Math.min(STEPS.length - 1, value + 1));
  }

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
      <section
        data-testid="onboarding-tour"
        role="dialog"
        aria-modal="true"
        aria-label="3 分钟议事导览"
        className="fixed inset-x-3 top-1/2 z-[81] mx-auto flex max-h-[88dvh] max-w-lg -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-orange-200 bg-[#fffbf5] shadow-2xl sm:inset-x-6"
      >
        <header className="flex items-start justify-between gap-3 border-b border-orange-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <XiaoyiFace size={34} />
            <div>
              <h2 className="text-sm font-semibold">带你体验 3 分钟议事</h2>
              <p className="text-[10px] text-black/40">演示数据，不会写入你的社区</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-black/40 hover:text-black">
            跳过
          </button>
        </header>

        <div className="flex items-center gap-1 px-4 pt-3">
          {STEPS.map((item, index) => (
            <div key={item.key} className="flex flex-1 items-center gap-1">
              <span
                className={
                  index <= step
                    ? "h-1.5 flex-1 rounded-full bg-orange-500"
                    : "h-1.5 flex-1 rounded-full bg-orange-100"
                }
              />
            </div>
          ))}
        </div>
        <p className="px-4 pt-1 text-[10px] text-black/35">
          第 {step + 1} / {STEPS.length} 步 · {current.label}
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {step === 0 && (
            <div className="space-y-3 text-sm leading-6 text-stone-700">
              <p>
                在真实社区里，很多分歧不是靠吵赢解决的，而是靠
                <span className="font-medium text-orange-800">把话说清楚、把条件摆出来</span>
                慢慢谈拢。
              </p>
              <p className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3 text-xs leading-5 text-teal-900">
                接下来 3 分钟，你会在假数据里体验一遍：发牢骚 → 小议整理 → 加入讨论 → 生成方案 → 投票结案。
                全程不会创建真实议题，也不会替你投票。
              </p>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-700">先别管体面，直接把烦心事说出来。</p>
              <CompanionTextareaGuide scene="onboarding_complaint">
                <textarea
                  data-testid="onboarding-complaint"
                  value={complaint}
                  onChange={(event) => setComplaint(event.target.value)}
                  rows={3}
                  className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-orange-400"
                />
              </CompanionTextareaGuide>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_COMPLAINTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setComplaint(item)}
                    className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-stone-600"
                  >
                    {item.slice(0, 14)}…
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-700">小议没有替你决定，只是把你刚才的话整理成一张立场卡：</p>
              <div className="rounded-2xl border border-teal-200 bg-white p-3 text-xs leading-5">
                <p className="text-[10px] font-medium text-teal-700">我的主张</p>
                <p className="mt-0.5 text-stone-700">{MOCK_POSITION.position}</p>
                <p className="mt-2 text-[10px] font-medium text-teal-700">理由</p>
                <p className="mt-0.5 text-stone-700">{MOCK_POSITION.reasons}</p>
                <p className="mt-2 text-[10px] font-medium text-teal-700">可接受的条件边界</p>
                <p className="mt-0.5 text-stone-700">{MOCK_POSITION.boundaries}</p>
              </div>
              <p className="rounded-lg bg-amber-50 p-2 text-[11px] leading-5 text-amber-900">
                真实使用时，这张卡必须先由你本人确认，才会发布到议见厅。
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-2">
              <p className="text-sm text-stone-700">你加入了 3 号楼的讨论，邻居们也在说：</p>
              <div className="rounded-2xl border border-stone-200 bg-white p-3 text-xs leading-5 text-stone-700">
                <p className="text-[10px] font-medium text-stone-500">3 号楼 · 王阿姨</p>
                <p className="mt-0.5">我家老人腿脚不好，电梯再停两天真的下不了楼。</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-3 text-xs leading-5 text-stone-700">
                <p className="text-[10px] font-medium text-stone-500">3 号楼 · 李叔</p>
                <p className="mt-0.5">修可以，但维保记录得公开，不能每次都糊涂账。</p>
              </div>
              {joined && (
                <div className="rounded-2xl border border-orange-200 bg-orange-50 p-3 text-xs leading-5 text-orange-900">
                  <p className="text-[10px] font-medium">你（已加入）</p>
                  <p className="mt-0.5">我同意先修，但物业要给明确时间表。</p>
                </div>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-2">
              <p className="text-sm text-stone-700">小议把大家能接受的条件组合成两个方案包：</p>
              {MOCK_BUNDLES.map((bundle) => (
                <div key={bundle.label} className="rounded-2xl border border-stone-200 bg-white p-3 text-xs leading-5">
                  <p className="font-medium text-stone-800">{bundle.label}</p>
                  <p className="mt-1 text-teal-800">满足：{bundle.satisfies.join("；")}</p>
                  <p className="text-amber-800">未满足：{bundle.unmet.join("；")}</p>
                  <p className="mt-1 text-[11px] text-black/45">{bundle.budget}</p>
                </div>
              ))}
              <p className="text-[11px] leading-5 text-black/45">
                AI 只列条件与预算，不推荐“最佳方案”，也不替任何人投票。
              </p>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-700">相关方盲评后，方案 A 达到 70% 共识阈值：</p>
              <div className="space-y-2 rounded-2xl border border-teal-200 bg-white p-3">
                {[
                  { label: "方案 A · 先修后议", value: 72, tone: "bg-teal-600" },
                  { label: "方案 B · 大修换新", value: 21, tone: "bg-amber-500" },
                  { label: "弃权", value: 7, tone: "bg-stone-300" },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="flex items-center justify-between text-[11px] text-stone-600">
                      <span>{item.label}</span>
                      <span>{item.value}%</span>
                    </div>
                    <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-stone-100">
                      <div className={`h-full ${item.tone}`} style={{ width: `${item.value}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] leading-5 text-rose-900">
                <p className="font-medium">少数意见已记录，不会因结案消失</p>
                <p className="mt-0.5">2 位邻居仍担心施工期噪音与老人出行，已写入《异议保护备忘录》。</p>
              </div>
            </div>
          )}
        </div>

        <footer className="border-t border-orange-100 px-4 py-3">
          {step < STEPS.length - 1 ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setStep((value) => Math.max(0, value - 1))}
                disabled={step === 0}
                className="rounded-xl border border-orange-200 px-3 py-2 text-xs text-stone-600 disabled:opacity-40"
              >
                上一步
              </button>
              <button
                type="button"
                data-testid="onboarding-next"
                onClick={() => {
                  if (step === 3) setJoined(true);
                  next();
                }}
                className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-medium text-white"
              >
                {step === 1
                  ? "说完了，帮我整理"
                  : step === 2
                    ? "这确实是我的意思"
                    : step === 3
                      ? joined
                        ? "进入方案讨论"
                        : "加入讨论"
                      : step === 4
                        ? "让大家盲评"
                        : "继续"}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                data-testid="onboarding-create"
                onClick={onCreate}
                className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white"
              >
                {needsLogin ? "登录后发起我的第一个真实议题" : "发起我的第一个真实议题"}
              </button>
              <button type="button" onClick={onClose} className="w-full text-center text-xs text-black/40">
                先随便逛逛
              </button>
            </div>
          )}
        </footer>
      </section>
    </>
  );
}
