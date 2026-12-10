"use client";

import { useState } from "react";
import Link from "next/link";
import { AvatarFigure } from "@/components/avatar";
import { AvatarStudio } from "@/components/avatar-studio";
import {
  XiaoyiFace,
  XiaoyiLoadingFigure,
  XiaoyiMascotFigure,
  type MascotMood,
  type MascotState,
} from "@/components/room/xiaoyi-mascot";
import { DEFAULT_AVATAR, type AvatarConfig } from "@/lib/avatar";

/**
 * 视觉预览页（无需登录）：给产品/评委看小议的四种微表情与捏脸 2.0 全部配件。
 * 不是正式业务页面，只用于验收视觉。
 */

const MOODS: Array<{ state: MascotState; mood: MascotMood; title: string; note: string }> = [
  { state: "idle", mood: "calm", title: "默认 · 微笑眨眼", note: "每 4.6 秒自然眨一次眼" },
  { state: "listening", mood: "calm", title: "倾听 · 轻轻点头", note: "头顶出现“？”提示可以慢慢说" },
  { state: "thinking", mood: "calm", title: "思考 · 手托下巴翻书", note: "等大模型时统一用这个动作" },
  { state: "idle", mood: "heated", title: "火药味 · 蹙眉冒汗", note: "检测到攻击性语言时出现" },
  { state: "idle", mood: "celebrate", title: "结案 · 弯眼撒花", note: "谈拢卡确认后触发彩带" },
  { state: "speaking", mood: "calm", title: "发言 · 气泡提示", note: "气泡永远在小议侧上方，不挡脸" },
];

const PRESETS: Array<{ name: string; avatar: AvatarConfig }> = [
  {
    name: "居委会主任",
    avatar: { ...DEFAULT_AVATAR, face: "square", skin: "wheat", hairstyle: "short", outfit: "red_vest", worn: "armband", prop: "fan", bg: "orange" },
  },
  {
    name: "太极大爷",
    avatar: { ...DEFAULT_AVATAR, face: "round", skin: "tan", hairstyle: "receding", expression: "serious", facial_hair: "white_beard", outfit: "taichi", prop: "thermos", bg: "sand" },
  },
  {
    name: "遛狗阿姨",
    avatar: { ...DEFAULT_AVATAR, face: "oval", skin: "wheat", hairstyle: "bun", expression: "happy", eyewear: "reading_glasses", outfit: "shirt", prop: "leash", bg: "rose" },
  },
  {
    name: "物业小哥",
    avatar: { ...DEFAULT_AVATAR, face: "square", skin: "tan", hairstyle: "short", expression: "serious", outfit: "suit", worn: "badge", bg: "sky" },
  },
  {
    name: "保安队长",
    avatar: { ...DEFAULT_AVATAR, face: "square", skin: "deep", hairstyle: "short", facial_hair: "mustache", outfit: "security", headwear: "helmet", bg: "teal" },
  },
  {
    name: "年轻租客",
    avatar: { ...DEFAULT_AVATAR, face: "oval", skin: "fair", hairstyle: "curly", expression: "happy", eyewear: "sunglasses", outfit: "tshirt", headwear: "cap", worn: "earbuds", bg: "dusk" },
  },
  {
    name: "买菜奶奶",
    avatar: { ...DEFAULT_AVATAR, face: "round", skin: "wheat", hairstyle: "twintail", expression: "happy", eyewear: "reading_glasses", outfit: "taichi", prop: "cart", bg: "mint" },
  },
  {
    name: "社区志愿者",
    avatar: { ...DEFAULT_AVATAR, face: "oval", skin: "fair", hairstyle: "long", expression: "neutral", outfit: "red_vest", worn: "armband", prop: "fan", bg: "plum" },
  },
];

export default function LookPreviewPage() {
  const [avatar, setAvatar] = useState<AvatarConfig>(PRESETS[0].avatar);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.2em] text-orange-700">VISUAL PREVIEW</p>
          <h1 className="mt-1 text-xl font-semibold text-stone-900">小议 2.5D 与捏脸面板预览</h1>
          <p className="mt-1 text-xs text-stone-500">
            纯 SVG 组件，无 3D 渲染；渐变、高光、投影俱全，150px 预览在手机端同样流畅。
          </p>
        </div>
        <Link href="/" className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-600">
          回到首页
        </Link>
      </header>

      {/* 微表情 */}
      <section className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm">
        <h2 className="text-sm font-medium text-stone-800">小议 · 微表情系统</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {MOODS.map((item) => (
            <div key={item.title} className="flex flex-col items-center rounded-2xl bg-gradient-to-b from-orange-50/70 to-white p-3 ring-1 ring-orange-100">
              <XiaoyiMascotFigure state={item.state} mood={item.mood} width={96} />
              <p className="mt-2 text-center text-[11px] font-medium text-stone-800">{item.title}</p>
              <p className="mt-0.5 text-center text-[10px] leading-4 text-stone-500">{item.note}</p>
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4 rounded-2xl bg-teal-50/60 p-4">
          <XiaoyiLoadingFigure size={72} />
          <div>
            <p className="text-sm font-medium text-teal-900">全局 Loading · 翻书查阅卷宗</p>
            <p className="mt-0.5 text-[11px] leading-5 text-teal-900/70">
              所有大模型等待统一替换为这段动画，文案「小议正在查阅卷宗……」。
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <XiaoyiFace size={28} />
            <XiaoyiFace size={34} />
            <XiaoyiFace size={44} />
          </div>
        </div>
      </section>

      {/* 静态成品 */}
      <section className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm">
        <h2 className="text-sm font-medium text-stone-800">配件组合成品（8 个社区角色）</h2>
        <div className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-8">
          {PRESETS.map((preset) => (
            <div key={preset.name} className="flex flex-col items-center gap-1">
              <AvatarFigure avatar={preset.avatar} size={72} />
              <span className="text-[10px] text-stone-600">{preset.name}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 捏脸面板 */}
      <section className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-stone-800">捏脸面板 · 实时预览</h2>
            <p className="mt-1 text-xs text-stone-500">
              11 个维度、51 个可选项自由组合；点任意选项，左侧 150px 预览立即更新。
            </p>
          </div>
          <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] text-orange-700 ring-1 ring-orange-100">
            不写库，仅预览
          </span>
        </div>
        <AvatarStudio
          avatar={avatar}
          onChange={(patch) => setAvatar((prev) => ({ ...prev, ...patch }))}
          onSave={() => undefined}
        />
      </section>
    </main>
  );
}
