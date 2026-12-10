"use client";

import { AvatarFigure } from "@/components/avatar";
import {
  AVATAR_BG_OPTIONS,
  AVATAR_EXPRESSION_OPTIONS,
  AVATAR_EYEWEAR_OPTIONS,
  AVATAR_FACE_OPTIONS,
  AVATAR_FACIAL_HAIR_OPTIONS,
  AVATAR_HAIRSTYLE_OPTIONS,
  AVATAR_HEADWEAR_OPTIONS,
  AVATAR_OUTFIT_OPTIONS,
  AVATAR_PROP_OPTIONS,
  AVATAR_SKIN_OPTIONS,
  AVATAR_WORN_OPTIONS,
  type AvatarConfig,
} from "@/lib/avatar";

/**
 * 捏脸 2.0：11 个维度自由组合，150px 大预览实时渲染。
 * 全部选项均为 SVG 组件，不加载图片，手机端也保持丝滑。
 */

const GROUP_TITLE = "text-xs font-medium text-stone-500";
const CHIP_BASE = "rounded-xl transition active:scale-95";
const CHIP_ON = "bg-orange-50 ring-2 ring-orange-300";
const CHIP_OFF = "bg-stone-50 ring-1 ring-transparent hover:ring-orange-200";

export function AvatarStudio({
  avatar,
  onChange,
  onSave,
  saving = false,
}: {
  avatar: AvatarConfig;
  onChange: (patch: Partial<AvatarConfig>) => void;
  onSave: () => void;
  saving?: boolean;
}) {
  const pick = (patch: Partial<AvatarConfig>) => onChange(patch);

  return (
    <div className="mt-5 grid gap-6 lg:grid-cols-[220px_1fr]">
      {/* 大预览 */}
      <div className="flex flex-col items-center gap-3 lg:sticky lg:top-24 lg:self-start">
        <div className="relative rounded-[2.2rem] bg-gradient-to-b from-white to-orange-50/60 p-3 shadow-[0_18px_40px_-24px_rgba(120,70,20,0.55)] ring-1 ring-orange-100">
          <div className="overflow-hidden rounded-[1.8rem] shadow-inner">
            <AvatarFigure avatar={avatar} size={150} />
          </div>
          <span className="pointer-events-none absolute inset-x-6 bottom-1 h-2 rounded-full bg-stone-900/10 blur-md" />
        </div>
        <span className="text-center text-[11px] text-stone-400">这就是你在议见厅、首页与谈拢卡上的样子</span>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          data-testid="save-avatar"
          className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 active:scale-95 disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存这个形象"}
        </button>
      </div>

      <div className="space-y-5">
        {/* 脸型 / 肤色 */}
        <div className="grid gap-5 sm:grid-cols-[1fr_auto]">
          <div>
            <h3 className={GROUP_TITLE}>脸型</h3>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {AVATAR_FACE_OPTIONS.map((option) => {
                const active = avatar.face === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => pick({ face: option.value })}
                    className={`flex flex-col items-center gap-1 p-2 ${CHIP_BASE} ${active ? CHIP_ON : CHIP_OFF}`}
                  >
                    <AvatarFigure avatar={{ ...avatar, face: option.value }} size={44} />
                    <span className="text-[11px] font-medium text-stone-700">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <h3 className={GROUP_TITLE}>肤色</h3>
            <div className="mt-2 flex gap-2">
              {AVATAR_SKIN_OPTIONS.map((option) => {
                const active = avatar.skin === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-label={option.label}
                    aria-pressed={active}
                    onClick={() => pick({ skin: option.value })}
                    className={`h-10 w-10 rounded-full border-2 shadow-sm transition active:scale-95 ${
                      active ? "border-orange-500 ring-2 ring-orange-200" : "border-white"
                    }`}
                    style={{ background: `linear-gradient(135deg, ${option.color}, ${option.shade})` }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* 发型 */}
        <div>
          <h3 className={GROUP_TITLE}>发型</h3>
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">
            {AVATAR_HAIRSTYLE_OPTIONS.map((option) => {
              const active = avatar.hairstyle === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick({ hairstyle: option.value })}
                  className={`flex flex-col items-center gap-1 p-1.5 ${CHIP_BASE} ${active ? CHIP_ON : CHIP_OFF}`}
                >
                  <AvatarFigure avatar={{ ...avatar, hairstyle: option.value }} size={38} />
                  <span className="text-[10px] text-stone-600">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 五官：眼型 / 眼镜 / 胡须 */}
        <div className="space-y-3 rounded-2xl bg-stone-50/60 p-3">
          <div>
            <h3 className={GROUP_TITLE}>眼型</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {AVATAR_EXPRESSION_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  active={avatar.expression === option.value}
                  label={option.label}
                  onClick={() => pick({ expression: option.value })}
                />
              ))}
            </div>
          </div>
          <div>
            <h3 className={GROUP_TITLE}>眼镜</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {AVATAR_EYEWEAR_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  active={avatar.eyewear === option.value}
                  label={option.label}
                  onClick={() => pick({ eyewear: option.value })}
                />
              ))}
            </div>
          </div>
          <div>
            <h3 className={GROUP_TITLE}>胡子</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {AVATAR_FACIAL_HAIR_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  active={avatar.facial_hair === option.value}
                  label={option.label}
                  onClick={() => pick({ facial_hair: option.value })}
                />
              ))}
            </div>
          </div>
        </div>

        {/* 服装 */}
        <div>
          <h3 className={GROUP_TITLE}>服装</h3>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {AVATAR_OUTFIT_OPTIONS.map((option) => {
              const active = avatar.outfit === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick({ outfit: option.value })}
                  className={`flex flex-col items-center gap-1 p-1.5 ${CHIP_BASE} ${active ? CHIP_ON : CHIP_OFF}`}
                >
                  <AvatarFigure avatar={{ ...avatar, outfit: option.value, headwear: avatar.headwear }} size={42} />
                  <span className="text-[10px] text-stone-600">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 头饰 / 道具 / 佩戴物 */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <h3 className={GROUP_TITLE}>头饰</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {AVATAR_HEADWEAR_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  active={avatar.headwear === option.value}
                  label={option.label}
                  onClick={() => pick({ headwear: option.value })}
                  small
                />
              ))}
            </div>
          </div>
          <div>
            <h3 className={GROUP_TITLE}>随身道具</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {AVATAR_PROP_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  active={avatar.prop === option.value}
                  label={option.label}
                  onClick={() => pick({ prop: option.value })}
                  small
                />
              ))}
            </div>
          </div>
          <div>
            <h3 className={GROUP_TITLE}>佩戴物</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {AVATAR_WORN_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  active={avatar.worn === option.value}
                  label={option.label}
                  onClick={() => pick({ worn: option.value })}
                  small
                />
              ))}
            </div>
          </div>
        </div>

        {/* 背景 */}
        <div>
          <h3 className={GROUP_TITLE}>社区场景底色</h3>
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-8">
            {AVATAR_BG_OPTIONS.map((option) => {
              const active = avatar.bg === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-label={option.label}
                  aria-pressed={active}
                  onClick={() => pick({ bg: option.value })}
                  className={`flex flex-col items-center gap-1 rounded-xl p-1.5 transition active:scale-95 ${
                    active ? "ring-2 ring-orange-400" : "ring-1 ring-transparent hover:ring-orange-200"
                  }`}
                >
                  <span
                    className="h-9 w-full rounded-lg shadow-inner"
                    style={{
                      background: `radial-gradient(circle at 30% 20%, ${option.glow}, ${option.from} 45%, ${option.to})`,
                    }}
                  />
                  <span className="text-[10px] text-stone-600">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Chip({
  active,
  label,
  onClick,
  small = false,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`${small ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-[11px]"} rounded-xl transition active:scale-95 ${
        active ? "bg-orange-600 text-white shadow-sm" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:bg-orange-50"
      }`}
    >
      {label}
    </button>
  );
}
