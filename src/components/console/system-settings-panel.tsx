"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ChinaRegionCascade, type RegionSelection } from "@/components/china-region-cascade";
import { DangerConfirmDialog } from "@/components/console/danger-confirm-dialog";
import { formatRegionAddress } from "@/lib/community-settings";

type Section = "basic" | "ai" | "team" | "data";

const SECTIONS: Array<{ key: Section; label: string; hint: string }> = [
  { key: "basic", label: "社区基础信息", hint: "小区名称 · 全国省市区 · 楼栋" },
  { key: "ai", label: "AI 模型与算力", hint: "自带密钥 BYOK" },
  { key: "team", label: "团队与权限", hint: "邀请码 · 官方成员" },
  { key: "data", label: "数据与安全", hint: "导出 · 重置" },
];

interface ModelConfig {
  llm_base_url: string | null;
  llm_model: string | null;
  has_llm_key: boolean;
  llm_key_masked: string | null;
  embedding_base_url: string | null;
  embedding_model: string | null;
  has_embedding_key: boolean;
  embedding_key_masked: string | null;
  updated_at: string | null;
}

interface TeamMember {
  id: string;
  display_name: string;
  role: string;
  role_label: string;
  created_at: string | null;
  is_self: boolean;
}

const EMPTY_MODEL_INPUT = {
  llm_base_url: "",
  llm_api_key: "",
  llm_model: "",
  embedding_base_url: "",
  embedding_api_key: "",
  embedding_model: "",
};
const EMPTY_DIRTY = {
  llm_base_url: false,
  llm_api_key: false,
  llm_model: false,
  embedding_base_url: false,
  embedding_api_key: false,
  embedding_model: false,
};

export function SystemSettingsPanel({
  onCommunityNameChanged,
  initialSection = "basic",
}: {
  onCommunityNameChanged?: (name: string) => void;
  initialSection?: Section;
}) {
  const [section, setSection] = useState<Section>(initialSection);
  const [notice, setNotice] = useState<string | null>(null);

  // 社区基础信息
  const [loadingBasic, setLoadingBasic] = useState(true);
  const [name, setName] = useState("");
  const [region, setRegion] = useState<RegionSelection>({ province: "", city: "", district: "" });
  const [street, setStreet] = useState("");
  const [communityLabel, setCommunityLabel] = useState("");
  const [buildings, setBuildings] = useState<string[]>([]);
  const [requirePhotoEvidence, setRequirePhotoEvidence] = useState(false);
  const [buildingDraft, setBuildingDraft] = useState("");
  const [basicBusy, setBasicBusy] = useState(false);
  const [basicNotice, setBasicNotice] = useState<string | null>(null);
  const [defaultBuildings, setDefaultBuildings] = useState<string[]>([]);
  const [resolvedName, setResolvedName] = useState("");

  // AI 模型
  const [modelConfig, setModelConfig] = useState<ModelConfig | null>(null);
  const [modelInput, setModelInput] = useState(EMPTY_MODEL_INPUT);
  const [modelDirty, setModelDirty] = useState(EMPTY_DIRTY);
  const [modelBusy, setModelBusy] = useState(false);
  const [modelTestBusy, setModelTestBusy] = useState(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [modelTestResult, setModelTestResult] = useState<{ ok: boolean; error: string | null } | null>(null);

  // 团队
  const [teamLoading, setTeamLoading] = useState(true);
  const [team, setTeam] = useState<{
    codes: { admin: string; property: string };
    can_revoke: boolean;
    members: TeamMember[];
  } | null>(null);
  const [teamNotice, setTeamNotice] = useState<string | null>(null);
  const [teamBusy, setTeamBusy] = useState(false);

  // 数据与安全
  const [resetName, setResetName] = useState("");
  // 高危操作二次验证：blank = 清空测试数据；create = 初始化新社区
  const [dangerMode, setDangerMode] = useState<"blank" | "create" | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [blankResetBusy, setBlankResetBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/community/settings", { cache: "no-store" });
        if (response.ok) {
          const payload = (await response.json()) as {
            name?: string;
            settings?: {
              name: string | null;
              province: string | null;
              city: string | null;
              district: string | null;
              street: string | null;
              community_label: string | null;
              buildings: string[];
              require_photo_evidence?: boolean;
            };
            default_buildings?: string[];
          };
          if (!active) return;
          setResolvedName(payload.name ?? "");
          setName(payload.settings?.name ?? "");
          setRegion({
            province: payload.settings?.province ?? "",
            city: payload.settings?.city ?? "",
            district: payload.settings?.district ?? "",
          });
          setStreet(payload.settings?.street ?? "");
          setCommunityLabel(payload.settings?.community_label ?? "");
          setBuildings(payload.settings?.buildings ?? []);
          setRequirePhotoEvidence(Boolean(payload.settings?.require_photo_evidence));
          setDefaultBuildings(payload.default_buildings ?? []);
        }
      } catch {
        // 读取失败保持空表单，管理员可手动填写
      } finally {
        if (active) setLoadingBasic(false);
      }
    })();

    void fetch("/api/community/model-config")
      .then(async (response) => (response.ok ? ((await response.json()) as ModelConfig) : null))
      .then((payload) => {
        if (!active || !payload) return;
        setModelConfig(payload);
        setModelInput({
          ...EMPTY_MODEL_INPUT,
          llm_base_url: payload.llm_base_url ?? "",
          llm_model: payload.llm_model ?? "",
          embedding_base_url: payload.embedding_base_url ?? "",
          embedding_model: payload.embedding_model ?? "",
        });
        setModelDirty({ ...EMPTY_DIRTY });
      })
      .catch(() => undefined);

    void fetch("/api/community/team")
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active) return;
        setTeam(payload);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setTeamLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  function addBuilding() {
    const value = buildingDraft.trim();
    if (!value) return;
    setBuildings((prev) => (prev.includes(value) ? prev : [...prev, value].slice(0, 60)));
    setBuildingDraft("");
  }

  async function saveBasic(event: FormEvent) {
    event.preventDefault();
    if (basicBusy) return;
    setBasicBusy(true);
    setBasicNotice(null);
    try {
      const response = await fetch("/api/community/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          province: region.province,
          city: region.city,
          district: region.district,
          street: street.trim(),
          community_label: communityLabel.trim(),
          buildings,
          require_photo_evidence: requirePhotoEvidence,
        }),
      });
      const payload = (await response.json()) as { name?: string; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "保存失败");
      if (payload.name) setResolvedName(payload.name);
      setBasicNotice("社区基础信息已保存。居民下次进入时会看到更新后的地址。");
      if (payload.name) onCommunityNameChanged?.(payload.name);
    } catch (reason) {
      setBasicNotice(reason instanceof Error ? reason.message : "保存失败");
    } finally {
      setBasicBusy(false);
    }
  }

  async function saveModelConfig(event: FormEvent) {
    event.preventDefault();
    setModelBusy(true);
    setModelNotice(null);
    try {
      const body: Record<string, string> = {};
      (Object.keys(modelDirty) as Array<keyof typeof modelDirty>).forEach((key) => {
        if (modelDirty[key] && modelInput[key].trim()) body[key] = modelInput[key].trim();
      });
      const response = await fetch("/api/community/model-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        config?: ModelConfig;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "保存失败");
      if (payload.config) setModelConfig(payload.config);
      setModelDirty({ ...EMPTY_DIRTY });
      setModelInput((prev) => ({ ...prev, llm_api_key: "", embedding_api_key: "" }));
      setModelNotice("AI 模型配置已保存。本社区后续所有 AI 交互将优先使用你填写的接口与额度。");
    } catch (reason) {
      setModelNotice(reason instanceof Error ? reason.message : "保存失败");
    } finally {
      setModelBusy(false);
    }
  }

  async function clearModelConfigHandler() {
    if (modelBusy) return;
    setModelBusy(true);
    setModelNotice(null);
    try {
      const response = await fetch("/api/community/model-config", { method: "DELETE" });
      const payload = (await response.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        config?: ModelConfig;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "清空失败");
      if (payload.config) setModelConfig(payload.config);
      setModelDirty({ ...EMPTY_DIRTY });
      setModelInput(EMPTY_MODEL_INPUT);
      setModelNotice("已清空本社区 BYOK 配置，后续 AI 交互将使用平台默认模型。");
    } catch (reason) {
      setModelNotice(reason instanceof Error ? reason.message : "清空失败");
    } finally {
      setModelBusy(false);
    }
  }

  async function testModelConfig() {
    setModelTestBusy(true);
    setModelTestResult(null);
    setModelNotice(null);
    try {
      const body: Record<string, string> = {};
      if (modelDirty.llm_api_key && modelInput.llm_api_key.trim()) body.llm_api_key = modelInput.llm_api_key.trim();
      if (modelDirty.llm_base_url) body.llm_base_url = modelInput.llm_base_url.trim();
      if (modelDirty.llm_model) body.llm_model = modelInput.llm_model.trim();
      const response = await fetch("/api/community/model-config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { ok: boolean; error: string | null; latency_ms?: number };
      if (!response.ok) throw new Error(payload.error ?? "测试失败");
      setModelTestResult({ ok: payload.ok, error: payload.error });
    } catch (reason) {
      setModelTestResult({ ok: false, error: reason instanceof Error ? reason.message : "测试失败" });
    } finally {
      setModelTestBusy(false);
    }
  }

  async function revokeMember(member: TeamMember) {
    if (!team?.can_revoke || teamBusy) return;
    const confirmed = window.confirm(`确定取消「${member.display_name}」的官方身份吗？对方将变回普通居民。`);
    if (!confirmed) return;
    setTeamBusy(true);
    setTeamNotice(null);
    try {
      const response = await fetch("/api/community/team", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: member.id, action: "revoke" }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "操作失败");
      setTeam((prev) =>
        prev ? { ...prev, members: prev.members.filter((item) => item.id !== member.id) } : prev
      );
      setTeamNotice(`已取消「${member.display_name}」的官方身份。`);
    } catch (reason) {
      setTeamNotice(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setTeamBusy(false);
    }
  }

  function exportData() {
    window.location.href = "/api/admin/export";
  }

  async function resetToBlank() {
    if (blankResetBusy) return;
    // 二次验证：需手动输入当前小区名称
    setDangerMode("blank");
  }

  async function performBlankReset() {
    setDangerMode(null);
    setBlankResetBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/community-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "blank" }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "清空失败");
      window.location.href = "/";
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "清空失败");
      setBlankResetBusy(false);
    }
  }

  async function resetCommunity() {
    const target = resetName.trim();
    if (target.length < 2 || resetBusy) return;
    // 二次验证：需手动输入将创建的小区名称
    setDangerMode("create");
  }

  async function performCommunityReset() {
    const target = resetName.trim();
    setDangerMode(null);
    setResetBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/community-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: target }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "初始化失败");
      window.location.href = "/";
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "初始化失败");
      setResetBusy(false);
    }
  }

  const addressPreview = formatRegionAddress({
    province: region.province,
    city: region.city,
    district: region.district,
    street,
    community_label: communityLabel,
  });

  return (
    <section data-testid="system-settings-panel" className="mt-4">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [&>button]:shrink-0 [&>button]:whitespace-nowrap sm:mx-0 sm:px-0">
        {SECTIONS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setSection(item.key)}
            data-testid={`settings-section-${item.key}`}
            className={`rounded-full px-3 py-1.5 text-xs transition ${
              section === item.key
                ? "bg-stone-800 text-white shadow-sm"
                : "border border-stone-200 bg-white text-stone-600 hover:border-stone-400"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {section === "basic" && (
        <form onSubmit={saveBasic} className="mt-4 space-y-4 rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm sm:p-5">
          <div>
            <h2 className="text-sm font-medium text-stone-900">社区基础信息</h2>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              这里填写的是居委会自身的办公社区信息，会显示在居民端地址与导出数据里。定位失败也没关系，可手动逐级选择。
            </p>
          </div>

          {basicNotice && (
            <p className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">{basicNotice}</p>
          )}

          <label className="block text-xs text-stone-600">
            小区名称
            <input
              data-testid="settings-community-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              placeholder={resolvedName || "例如：锦绣江南小区"}
              className="mt-1 w-full min-w-0 rounded-lg border border-orange-100 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
            />
          </label>

          <div>
            <p className="text-xs text-stone-600">所在地区（全国省 / 市 / 区）</p>
            <div className="mt-1">
              <ChinaRegionCascade value={region} onChange={setRegion} disabled={loadingBasic} />
            </div>
            {addressPreview && (
              <p className="mt-2 text-[11px] text-stone-500">地址预览：{addressPreview}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block min-w-0 text-xs text-stone-600">
              街道 / 乡镇
              <input
                data-testid="settings-street"
                value={street}
                onChange={(event) => setStreet(event.target.value)}
                maxLength={30}
                placeholder="例如：灵隐街道"
                className="mt-1 w-full min-w-0 rounded-lg border border-orange-100 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
              />
            </label>
            <label className="block min-w-0 text-xs text-stone-600">
              社区名称（居委会 / 村委会）
              <input
                data-testid="settings-community-label"
                value={communityLabel}
                onChange={(event) => setCommunityLabel(event.target.value)}
                maxLength={30}
                placeholder="例如：灵隐社区"
                className="mt-1 w-full min-w-0 rounded-lg border border-orange-100 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
              />
            </label>
          </div>

          <div>
            <p className="text-xs text-stone-600">楼栋配置</p>
            <p className="mt-0.5 text-[11px] text-stone-400">
              楼栋级议题只会推送给对应楼栋居民。留空则使用默认楼栋。
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                data-testid="settings-building-input"
                value={buildingDraft}
                onChange={(event) => setBuildingDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addBuilding();
                  }
                }}
                maxLength={20}
                placeholder="例如：7号楼"
                className="min-w-0 flex-1 rounded-lg border border-orange-100 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
              />
              <button
                type="button"
                onClick={addBuilding}
                className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2.5 text-xs font-medium text-orange-800"
              >
                添加楼栋
              </button>
            </div>
            {buildings.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {buildings.map((building) => (
                  <span
                    key={building}
                    className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-[11px] text-orange-800 ring-1 ring-orange-100"
                  >
                    {building}
                    <button
                      type="button"
                      aria-label={`移除 ${building}`}
                      onClick={() => setBuildings((prev) => prev.filter((item) => item !== building))}
                      className="text-orange-500 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-stone-400">
                当前使用默认楼栋{defaultBuildings.length > 0 ? `：${defaultBuildings.join("、")}` : ""}。
              </p>
            )}
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                data-testid="settings-require-photo"
                checked={requirePhotoEvidence}
                onChange={(event) => setRequirePhotoEvidence(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-rose-600"
              />
              <span>
                <span className="block text-sm font-medium text-rose-900">公共维修必须带图（验真模式）</span>
                <span className="mt-0.5 block text-[11px] leading-5 text-rose-900/70">
                  开启后，公共维修类议题必须先发现场照片，才能发布立场卡——杜绝“没看过现场就表态”。
                  不影响其他模板，也不会阻止居民正常发言。
                </span>
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={basicBusy || loadingBasic}
            data-testid="settings-save-basic"
            className="w-full rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50 sm:w-auto"
          >
            {basicBusy ? "保存中…" : "保存社区基础信息"}
          </button>
        </form>
      )}

      {section === "ai" && (
        <form onSubmit={saveModelConfig} className="mt-4 space-y-4 rounded-2xl border border-teal-200 bg-teal-50/50 p-4 shadow-sm sm:p-5">
          <div>
            <h2 className="text-sm font-medium text-teal-900">AI 模型与算力（自带密钥 BYOK）</h2>
            <p className="mt-1 text-xs leading-5 text-teal-900/75">
              <strong>大白话说明：</strong>若不配置，将使用平台免费额度（可能排队 / 受限）；配置后，AI 将消耗<strong>您自己的 API 余额</strong>，保障本社区议事数据隐私与独立算力。
            </p>
            <p className="mt-1 text-[11px] leading-5 text-teal-900/60">
              支持所有兼容 OpenAI 格式的接口（如 DeepSeek、智谱、Kimi、通义千问等）。API Key 加密存储，仅服务端可解密，绝不明文返回前端。
            </p>
          </div>

          {modelNotice && (
            <p className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs text-teal-800">{modelNotice}</p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block min-w-0 text-xs text-stone-600">
              LLM Base URL
              <input
                value={modelInput.llm_base_url}
                onChange={(event) => {
                  setModelInput((prev) => ({ ...prev, llm_base_url: event.target.value }));
                  setModelDirty((prev) => ({ ...prev, llm_base_url: true }));
                }}
                placeholder="https://api.deepseek.com/v1"
                className="mt-1 w-full min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
            </label>
            <label className="block min-w-0 text-xs text-stone-600">
              LLM API Key
              <input
                type="password"
                value={modelInput.llm_api_key}
                onChange={(event) => {
                  setModelInput((prev) => ({ ...prev, llm_api_key: event.target.value }));
                  setModelDirty((prev) => ({ ...prev, llm_api_key: true }));
                }}
                placeholder={modelConfig?.has_llm_key ? "留空则不修改现有密钥" : "sk-..."}
                className="mt-1 w-full min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
              <span className="mt-1 block text-[11px] text-stone-400">
                {modelConfig?.has_llm_key ? `已配置（${modelConfig.llm_key_masked}）` : "未配置"}
              </span>
            </label>
            <label className="block min-w-0 text-xs text-stone-600">
              LLM 模型名
              <input
                value={modelInput.llm_model}
                onChange={(event) => {
                  setModelInput((prev) => ({ ...prev, llm_model: event.target.value }));
                  setModelDirty((prev) => ({ ...prev, llm_model: true }));
                }}
                placeholder="deepseek-chat"
                className="mt-1 w-full min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block min-w-0 text-xs text-stone-600">
              Embedding Base URL
              <input
                value={modelInput.embedding_base_url}
                onChange={(event) => {
                  setModelInput((prev) => ({ ...prev, embedding_base_url: event.target.value }));
                  setModelDirty((prev) => ({ ...prev, embedding_base_url: true }));
                }}
                placeholder="https://api.siliconflow.cn/v1"
                className="mt-1 w-full min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
            </label>
            <label className="block min-w-0 text-xs text-stone-600">
              Embedding API Key
              <input
                type="password"
                value={modelInput.embedding_api_key}
                onChange={(event) => {
                  setModelInput((prev) => ({ ...prev, embedding_api_key: event.target.value }));
                  setModelDirty((prev) => ({ ...prev, embedding_api_key: true }));
                }}
                placeholder={modelConfig?.has_embedding_key ? "留空则不修改现有密钥" : "sk-..."}
                className="mt-1 w-full min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
              <span className="mt-1 block text-[11px] text-stone-400">
                {modelConfig?.has_embedding_key ? `已配置（${modelConfig.embedding_key_masked}）` : "未配置"}
              </span>
            </label>
            <label className="block min-w-0 text-xs text-stone-600">
              Embedding 模型名（1024 维）
              <input
                value={modelInput.embedding_model}
                onChange={(event) => {
                  setModelInput((prev) => ({ ...prev, embedding_model: event.target.value }));
                  setModelDirty((prev) => ({ ...prev, embedding_model: true }));
                }}
                placeholder="BAAI/bge-m3"
                className="mt-1 w-full min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
            </label>
          </div>

          {modelTestResult && (
            <p
              className={`rounded-lg px-3 py-2 text-xs ${
                modelTestResult.ok ? "bg-teal-100 text-teal-900" : "bg-rose-50 text-rose-800"
              }`}
            >
              {modelTestResult.ok ? "连接成功，Key 有效。" : `连接失败：${modelTestResult.error ?? "未知错误"}`}
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => void testModelConfig()}
              disabled={modelTestBusy}
              className="rounded-xl border border-teal-400 bg-white px-4 py-2.5 text-xs font-medium text-teal-800 disabled:opacity-50"
            >
              {modelTestBusy ? "正在测试…" : "测试连通性"}
            </button>
            <button
              type="submit"
              disabled={modelBusy}
              className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              {modelBusy ? "保存中…" : "保存 AI 模型配置"}
            </button>
            <button
              type="button"
              data-testid="model-config-clear"
              onClick={() => void clearModelConfigHandler()}
              disabled={modelBusy}
              className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-medium text-stone-600 disabled:opacity-50"
            >
              清空 BYOK 并切回平台默认
            </button>
          </div>
          {modelConfig?.updated_at && (
            <p className="text-[11px] text-stone-400">
              上次更新：{new Date(modelConfig.updated_at).toLocaleString("zh-CN")}
            </p>
          )}
        </form>
      )}

      {section === "team" && (
        <div className="mt-4 space-y-4">
          <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4 shadow-sm sm:p-5">
            <h2 className="text-sm font-medium text-violet-900">官方邀请码</h2>
            <p className="mt-1 text-xs leading-5 text-violet-900/75">
              把邀请码发给真实的社区工作人员：他们注册后在【我的 - 官方认证】输入对应暗号，即可获得官方身份。请勿在居民群公开传播。
            </p>
            {teamLoading ? (
              <p className="mt-3 text-xs text-stone-400">正在加载邀请码…</p>
            ) : team ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-violet-200 bg-white p-3">
                  <p className="text-[11px] text-stone-500">居委会主任（admin）</p>
                  <p data-testid="activation-code-admin" className="mt-1 font-mono text-sm font-semibold text-violet-900">
                    {team.codes.admin}
                  </p>
                </div>
                <div className="rounded-xl border border-violet-200 bg-white p-3">
                  <p className="text-[11px] text-stone-500">物业 / 协管员（facilitator）</p>
                  <p data-testid="activation-code-property" className="mt-1 font-mono text-sm font-semibold text-violet-900">
                    {team.codes.property}
                  </p>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-rose-700">邀请码加载失败，请刷新重试。</p>
            )}
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-sm font-medium">现有官方成员</h2>
            {teamNotice && <p className="mt-2 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-700">{teamNotice}</p>}
            {teamLoading ? (
              <p className="mt-3 text-xs text-stone-400">正在加载成员…</p>
            ) : team && team.members.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {team.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-stone-800">
                        {member.display_name}
                        {member.is_self && <span className="ml-1 text-[11px] text-stone-400">（我）</span>}
                      </p>
                      <p className="text-[11px] text-stone-500">{member.role_label}</p>
                    </div>
                    {team.can_revoke && !member.is_self && (
                      <button
                        type="button"
                        onClick={() => void revokeMember(member)}
                        disabled={teamBusy}
                        className="rounded-lg border border-rose-200 bg-white px-3 py-1 text-[11px] text-rose-700 disabled:opacity-50"
                      >
                        取消官方身份
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs text-stone-400">暂无官方成员。</p>
            )}
          </div>
        </div>
      )}

      {section === "data" && (
        <div className="mt-4 space-y-4">
          {notice && <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-700">{notice}</p>}

          <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 shadow-sm sm:p-5">
            <h2 className="text-sm font-medium text-teal-900">一键导出社区数据</h2>
            <p className="mt-1 text-xs leading-5 text-teal-900/75">
              导出本社区的议题、谈拢卡、任务与执行凭证指纹为 JSON，便于归档、迁移或存档。
            </p>
            <button
              type="button"
              onClick={exportData}
              data-testid="settings-export"
              className="mt-3 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white sm:w-auto"
            >
              导出社区 JSON 数据
            </button>
          </div>

          <div data-testid="blank-reset" className="rounded-2xl border border-rose-300 bg-rose-50/80 p-4 shadow-sm sm:p-5">
            <h2 className="text-sm font-medium text-rose-950">一键清空测试数据 · 重置为空白社区</h2>
            <p className="mt-1 text-xs leading-5 text-rose-900/75">
              清空当前社区的议题、消息、立场卡、方案包、谈拢卡、任务、社区专属案例和楼栋绑定。登录账号与全局政策知识不会被删除。
            </p>
            <button
              type="button"
              data-testid="submit-blank-reset"
              onClick={() => void resetToBlank()}
              disabled={blankResetBusy}
              className="mt-3 w-full rounded-xl border border-rose-400 bg-rose-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50 sm:w-auto"
            >
              {blankResetBusy ? "正在清空…" : "清空并重置为空白社区"}
            </button>
          </div>

          <div data-testid="community-reset" className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-sm font-medium">初始化全新社区</h2>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              清除当前社区的演示数据，换成一个干净的新社区。全局政策知识会保留。
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                value={resetName}
                onChange={(event) => setResetName(event.target.value)}
                maxLength={30}
                placeholder="输入新小区名称，例如：锦绣江南"
                className="min-w-0 flex-1 rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
              />
              <button
                type="button"
                data-testid="submit-community-reset"
                onClick={() => void resetCommunity()}
                disabled={resetBusy || resetName.trim().length < 2}
                className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 disabled:opacity-50"
              >
                {resetBusy ? "正在初始化…" : "清空并创建新社区"}
              </button>
            </div>
          </div>
        </div>
      )}

      <DangerConfirmDialog
        open={dangerMode !== null}
        title={dangerMode === "create" ? "初始化新社区" : "清空当前社区测试数据"}
        description={
          dangerMode === "create"
            ? `当前社区的议题、消息、社区专属案例和楼栋绑定将被清空，且无法恢复。\n登录账号与全局政策知识不会删除。`
            : "议题、消息、立场卡、方案包、谈拢卡、任务、社区专属案例和楼栋绑定都会被清空，且无法恢复。\n登录账号与全局政策知识不会删除。"
        }
        keyword={dangerMode === "create" ? resetName.trim() : name.trim() || "清空数据"}
        confirmLabel={dangerMode === "create" ? "清空并创建" : "确认清空"}
        busy={dangerMode === "create" ? resetBusy : blankResetBusy}
        onCancel={() => setDangerMode(null)}
        onConfirm={() => {
          if (dangerMode === "create") void performCommunityReset();
          else if (dangerMode === "blank") void performBlankReset();
        }}
      />
    </section>
  );
}
