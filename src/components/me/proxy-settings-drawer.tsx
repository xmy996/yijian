"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AvatarStudio } from "@/components/avatar-studio";
import { DEFAULT_AVATAR, normalizeAvatar, type AvatarConfig } from "@/lib/avatar";
import {
  CONCERN_DOMAIN_OPTIONS,
  EXPRESSION_STYLE_OPTIONS,
  VALUE_TAG_OPTIONS,
  type PersonaProfile,
} from "@/lib/app-options";
import { BUILDING_OPTIONS } from "@/lib/grid";
import { OWNERSHIP_OPTIONS } from "@/lib/ownership";
import { roleLabel } from "@/lib/roles";
import { SpeechPrefPanel } from "@/components/speech-pref-panel";
import { CommunityCardPanel } from "@/components/community-card-panel";
import { DataRightsCard, FidelitySummaryCard } from "@/components/fidelity-cards";
import { parseProxyUpdate } from "@/lib/persona-proxy";

export interface SettingsArchiveItem {
  id: string;
  title: string;
  current_stage: string;
  closure_type: string | null;
  updated_at: string;
}

export interface SettingsArchive {
  consensus: SettingsArchiveItem[];
  paused: SettingsArchiveItem[];
  watching: SettingsArchiveItem[];
}

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案讨论",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const STEPS = [
  { id: 1, label: "住址关注" },
  { id: 2, label: "表达播报" },
  { id: 3, label: "形象头像" },
  { id: 4, label: "认证档案" },
] as const;

function ArchiveList({ title, items, empty }: { title: string; items: SettingsArchiveItem[]; empty: string }) {
  return (
    <div>
      <h4 className="text-[11px] font-medium text-stone-500">
        {title}（{items.length}）
      </h4>
      {items.length === 0 ? (
        <p className="mt-1 text-[11px] text-stone-400">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {items.slice(0, 5).map((item) => (
            <li key={item.id}>
              <Link
                href={`/messages?c=${item.id}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs transition hover:bg-orange-50"
              >
                <span className="truncate text-stone-700">{item.title}</span>
                <span className="shrink-0 text-[10px] text-stone-400">
                  {STAGE_LABEL[item.current_stage] ?? item.current_stage}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 第六十七阶段：议小伴代管设置抽屉（四步）。
 * 主屏默认不渲染任何长表单；只有点击后才挂载，关闭即卸载，页面长度不变。
 */
export function ProxySettingsDrawer({
  onClose,
  persona,
  onSavePersona,
  saving,
  notice,
  onAnonymize,
  anonymizeBusy,
  archive,
  doneTasks,
  sessionUserId,
  role,
  initialStep = 1,
}: {
  onClose: () => void;
  persona: PersonaProfile;
  onSavePersona: (next: PersonaProfile, okText?: string) => Promise<boolean>;
  saving: boolean;
  notice: string | null;
  onAnonymize: () => void;
  anonymizeBusy: boolean;
  archive: SettingsArchive;
  doneTasks: number;
  sessionUserId: string | null;
  role: string;
  initialStep?: number;
}) {
  const [step, setStep] = useState<number>(initialStep);
  const [draft, setDraft] = useState<PersonaProfile>(persona);
  const [proxyInput, setProxyInput] = useState("");
  const [proxyReply, setProxyReply] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<AvatarConfig>(DEFAULT_AVATAR);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [activationCode, setActivationCode] = useState("");
  const [activationBusy, setActivationBusy] = useState(false);
  const [activationNotice, setActivationNotice] = useState<string | null>(null);
  const [senior, setSenior] = useState(false);

  useEffect(() => {
    setDraft(persona);
  }, [persona]);

  useEffect(() => {
    try {
      setSenior(window.localStorage.getItem("yijian.senior-mode") === "1");
    } catch {
      setSenior(false);
    }
  }, []);

  // 捏脸配置只在需要时拉取，避免主屏预加载
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/avatar", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as { avatar?: AvatarConfig };
        if (active && payload.avatar) setAvatar(normalizeAvatar(payload.avatar));
      } catch {
        // 使用默认头像
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function toggleDraft(field: "value_tags" | "concern_domains", value: string) {
    setDraft((prev) => {
      const list = prev[field];
      if (field === "value_tags" && !list.includes(value) && list.length >= 5) {
        setProxyReply("价值偏好最多选 5 个，先取消一个再添加。");
        return prev;
      }
      return {
        ...prev,
        [field]: list.includes(value) ? list.filter((item) => item !== value) : [...list, value],
      };
    });
  }

  async function handleProxyChat(event: FormEvent) {
    event.preventDefault();
    const text = proxyInput.trim();
    if (!text || saving) return;
    const { next: parsed, changes } = parseProxyUpdate(text, draft);
    const next: PersonaProfile = { ...draft, ...parsed, concern_domains: parsed.concern_domains };
    if (changes.length === 0) {
      setProxyReply("小议没听出要改哪项。可以这样说：我住3号楼，我是租户；或者：以后多关注停车和噪音。");
      return;
    }
    setDraft(next);
    const ok = await onSavePersona(next);
    setProxyReply(
      ok
        ? `小议记下了：${changes.join(" · ")}。后续按这个替你筛选议题和提醒，但不会替你表态。`
        : "刚才没记上，网络可能有点慢，再说一次试试？"
    );
    if (ok) setProxyInput("");
  }

  async function saveAvatar() {
    setAvatarNotice(null);
    setAvatarSaving(true);
    try {
      const response = await fetch("/api/avatar", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(avatar),
      });
      const payload = (await response.json()) as { avatar?: AvatarConfig; error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "头像保存失败");
      if (payload.avatar) setAvatar(normalizeAvatar(payload.avatar));
      setAvatarNotice("头像已保存。");
    } catch (reason) {
      setAvatarNotice(reason instanceof Error ? reason.message : "头像保存失败");
    } finally {
      setAvatarSaving(false);
    }
  }

  async function activateOfficial() {
    if (activationBusy) return;
    const code = activationCode.trim();
    if (!code) {
      setActivationNotice("请输入邀请码。");
      return;
    }
    setActivationBusy(true);
    setActivationNotice(null);
    try {
      const response = await fetch("/api/me/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const payload = (await response.json()) as { role?: string; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "认证失败");
      setActivationNotice(payload.message ?? "认证成功。");
      setActivationCode("");
    } catch (reason) {
      setActivationNotice(reason instanceof Error ? reason.message : "认证失败");
    } finally {
      setActivationBusy(false);
    }
  }

  function toggleSenior(next: boolean) {
    setSenior(next);
    try {
      window.localStorage.setItem("yijian.senior-mode", next ? "1" : "0");
    } catch {
      // 忽略存储失败
    }
    document.documentElement.classList.toggle("senior-mode", next);
  }

  const ownershipLabel = OWNERSHIP_OPTIONS.find((option) => option.value === draft.ownership)?.label ?? "产权未设置";
  const building = draft.building || "楼栋未绑定";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-0 md:p-4"
      onClick={onClose}
      data-testid="proxy-settings-backdrop"
    >
      <aside
        data-testid="proxy-settings-drawer"
        data-modal="centered"
        data-step={step}
        className="flex h-full w-full max-w-[720px] flex-col overflow-hidden bg-white shadow-2xl md:h-auto md:max-h-[88vh] md:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="shrink-0 border-b border-orange-100 bg-orange-50/60 px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] text-orange-700">议小伴代管设置 · 分步设置</p>
              <h2 className="mt-0.5 text-base font-semibold text-stone-900">说一句就能改，不用填长表</h2>
              <p className="mt-0.5 text-[11px] text-stone-500">
                当前：{building} · {ownershipLabel}
              </p>
            </div>
            <button
              type="button"
              data-testid="proxy-drawer-close"
              onClick={onClose}
              aria-label="关闭议小伴代管设置"
              className="shrink-0 rounded-full border border-orange-200 bg-white px-2.5 py-1 text-xs text-stone-500 hover:bg-orange-50"
            >
              关闭 ×
            </button>
          </div>
          <nav className="mt-3 grid grid-cols-4 gap-1" aria-label="设置步骤">
            {STEPS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`proxy-step-${item.id}`}
                aria-current={step === item.id ? "step" : undefined}
                onClick={() => setStep(item.id)}
                className={`rounded-full px-1.5 py-1.5 text-[11px] transition ${
                  step === item.id
                    ? "bg-orange-600 font-medium text-white"
                    : "border border-orange-200 bg-white text-stone-600 hover:bg-orange-50"
                }`}
              >
                {item.id}. {item.label}
              </button>
            ))}
          </nav>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {notice && (
            <p className="mb-2 rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900" data-testid="me-notice">
              {notice}
            </p>
          )}

          {step === 1 && (
            <section data-testid="proxy-step-panel-1" className="space-y-3">
              <form onSubmit={handleProxyChat} className="flex items-center gap-2" data-testid="proxy-chat-form">
                <input
                  value={proxyInput}
                  onChange={(event) => setProxyInput(event.target.value)}
                  data-testid="proxy-chat-input"
                  placeholder="对小议说：我住3号楼，我是租户；关注停车和噪音"
                  className="min-w-0 flex-1 rounded-2xl border border-orange-200 bg-white px-3 py-2 text-xs outline-none placeholder:text-stone-400 focus:border-orange-400"
                />
                <button
                  type="submit"
                  disabled={saving || !proxyInput.trim()}
                  data-testid="proxy-chat-send"
                  className="shrink-0 rounded-2xl bg-[#0D9488] px-3.5 py-2 text-xs font-medium text-white disabled:bg-stone-300"
                >
                  {saving ? "记着…" : "交给小议"}
                </button>
              </form>
              {proxyReply && (
                <p className="rounded-xl bg-orange-50 px-3 py-2 text-[11px] leading-5 text-orange-900" data-testid="proxy-chat-reply">
                  {proxyReply}
                </p>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-[11px] text-stone-500">
                  所属楼栋
                  <select
                    data-testid="building-select"
                    value={draft.building ?? ""}
                    onChange={(event) => setDraft((prev) => ({ ...prev, building: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-orange-400"
                  >
                    <option value="">暂不绑定</option>
                    {BUILDING_OPTIONS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <p className="text-[11px] text-stone-500">产权状态</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {OWNERSHIP_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, ownership: option.value }))}
                        title={option.note}
                        className={`rounded-full px-2.5 py-1 text-[11px] ${
                          draft.ownership === option.value
                            ? "bg-teal-600 text-white"
                            : "border border-stone-200 bg-white text-stone-600"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <p className="text-[11px] text-stone-500">关注领域（可多选）</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {CONCERN_DOMAIN_OPTIONS.map((domain) => (
                    <button
                      key={domain}
                      type="button"
                      onClick={() => toggleDraft("concern_domains", domain)}
                      className={`rounded-full px-2.5 py-1 text-[11px] ${
                        draft.concern_domains.includes(domain)
                          ? "bg-orange-600 text-white"
                          : "border border-stone-200 bg-white text-stone-600"
                      }`}
                    >
                      {domain}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] text-stone-500">价值偏好（可多选，最多 5 个）</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {VALUE_TAG_OPTIONS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleDraft("value_tags", tag)}
                      className={`rounded-full px-2.5 py-1 text-[11px] ${
                        draft.value_tags.includes(tag)
                          ? "bg-teal-600 text-white"
                          : "border border-stone-200 bg-white text-stone-600"
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="save-persona"
                  disabled={saving}
                  onClick={() => void onSavePersona(draft, "已保存。产权会在极简表决与谈拢卡确认时生效：租户诉求会附在纪要后，但不计入业主票数。")}
                  className="rounded-full bg-orange-600 px-4 py-1.5 text-xs font-medium text-white disabled:bg-stone-300"
                >
                  {saving ? "保存中…" : "保存这一步"}
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-600"
                >
                  下一步 →
                </button>
              </div>
            </section>
          )}

          {step === 2 && (
            <section data-testid="proxy-step-panel-2" className="space-y-3">
              <div>
                <p className="text-[11px] text-stone-500">表达风格（议小伴替你整理话术时使用，不替你表态）</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {EXPRESSION_STYLE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, expression_style: option.value }))}
                      className={`rounded-full px-3 py-1 text-[11px] ${
                        draft.expression_style === option.value
                          ? "bg-teal-600 text-white"
                          : "border border-stone-200 bg-white text-stone-600"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-start gap-2 rounded-xl bg-stone-50 px-3 py-2 text-[11px] text-stone-600">
                <input
                  type="checkbox"
                  checked={draft.proxy_signal_enabled}
                  onChange={(event) => setDraft((prev) => ({ ...prev, proxy_signal_enabled: event.target.checked }))}
                  className="mt-0.5"
                />
                <span>弱信号代理（默认关闭）：允许议小伴在私聊里替你留意与关注领域相关的议题；不会替你投票或发布。</span>
              </label>
              <label className="flex items-start gap-2 rounded-xl bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
                <input
                  type="checkbox"
                  data-testid="senior-mode-toggle"
                  checked={senior}
                  onChange={(event) => toggleSenior(event.target.checked)}
                  className="mt-0.5"
                />
                <span>长者模式：全局字号放大、按钮热区加大，播报按钮更醒目。</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void onSavePersona(draft, "表达风格已保存。")}
                  className="rounded-full bg-orange-600 px-4 py-1.5 text-xs font-medium text-white disabled:bg-stone-300"
                >
                  {saving ? "保存中…" : "保存表达设置"}
                </button>
              </div>
              <SpeechPrefPanel />
            </section>
          )}

          {step === 3 && (
            <section data-testid="proxy-step-panel-3">
              <p className="text-[11px] leading-5 text-stone-500">
                头像与捏脸只用于群聊和发言展示，随时可以改；保存后立即生效。
              </p>
              <AvatarStudio
                avatar={avatar}
                onChange={(patch) => setAvatar((prev) => normalizeAvatar({ ...prev, ...patch }))}
                onSave={() => void saveAvatar()}
                saving={avatarSaving}
              />
              {avatarNotice && <p className="mt-2 text-[11px] text-teal-700">{avatarNotice}</p>}
            </section>
          )}

          {step === 4 && (
            <section data-testid="proxy-step-panel-4" className="space-y-4">
              <div className="rounded-2xl border border-stone-200 p-3">
                <h3 className="text-xs font-semibold text-stone-700">官方身份认证（居委会 / 物业）</h3>
                <p className="mt-1 text-[11px] text-stone-500">当前身份：{roleLabel(role)}</p>
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    value={activationCode}
                    onChange={(event) => setActivationCode(event.target.value)}
                    placeholder="输入邀请码"
                    className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void activateOfficial()}
                    disabled={activationBusy}
                    className="shrink-0 rounded-lg bg-stone-800 px-3 py-1.5 text-xs text-white disabled:opacity-50"
                  >
                    {activationBusy ? "认证中…" : "认证"}
                  </button>
                </div>
                {activationNotice && <p className="mt-1 text-[10px] text-teal-700">{activationNotice}</p>}
              </div>

              <div className="rounded-2xl border border-stone-200 p-3">
                <h3 className="mb-1 text-xs font-semibold text-stone-700">数字名片与详细档案（低频）</h3>
                <CommunityCardPanel />
                <div className="mt-3 space-y-2 border-t border-stone-100 pt-3">
                  <ArchiveList title="已达成共识" items={archive.consensus} empty="还没达成共识" />
                  <ArchiveList title="休会中的议题" items={archive.paused} empty="没有休会中的议题" />
                  <ArchiveList title="我关注的议题" items={archive.watching} empty="还没关注议题" />
                  {doneTasks > 0 && <p className="text-[10px] text-stone-400">已完成任务 {doneTasks} 项</p>}
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 p-3">
                <h3 className="text-xs font-semibold text-stone-700">履约信用明细</h3>
                <FidelitySummaryCard />
              </div>

              <div className="rounded-2xl border border-stone-200 p-3">
                <h3 className="text-xs font-semibold text-stone-700">数据与授权</h3>
                <p data-testid="t0-leave-reminder" className="mb-2 rounded-lg bg-orange-50 px-2.5 py-1.5 text-[10px] leading-4 text-orange-900">
                  总管家提醒：离开社区前，记得先导出个人数据或办理搬离；你的贡献记录和谈拢卡确认记录会按规则保留。
                </p>
                <DataRightsCard sessionUserId={sessionUserId} />
                <button
                  type="button"
                  onClick={onAnonymize}
                  disabled={anonymizeBusy}
                  className="mt-2 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-600 disabled:opacity-50"
                >
                  {anonymizeBusy ? "脱敏中…" : "申请数据脱敏"}
                </button>
              </div>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
