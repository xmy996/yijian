"use client";

import { useEffect, useState } from "react";
import { ChinaRegionCascade, type RegionSelection } from "@/components/china-region-cascade";
import { formatUserLocationAddress } from "@/lib/community-settings";

/**
 * 居民网格定位弹窗（真实社区落地版）。
 *
 * 关键取舍：
 * 1. 浏览器只能拿到经纬度，无法转成街道 / 社区 / 小区名，全国几十万个小区也做不成假下拉。
 *    → 顶部不再放「自动定位到我的小区」按钮，改为隐私提示；即使保留定位按钮，也只提示
 *      「请手动选择城市」，绝不回填硬编码的假浙江数据。
 * 2. 省 / 市 / 区：真实级联（element-china-area-data）。
 *    街道 / 社区 / 小区：全部改为文本输入框，配清晰 placeholder。
 * 3. 历史小区模糊联想：输入小区名时检索同区县已存在的小区，命中可一键回填；没有则直接手打。
 * 4. 地址实时预览：省 市 区 街道 社区 小区 [楼栋]，保存后首页与「我的」完整展示。
 */

interface InitialLocation {
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  community_name: string;
  building: string;
}

interface CommunitySuggestion {
  community_id: string;
  community_name: string;
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  full_address: string;
  buildings: string[];
}

const EMPTY_REGION: RegionSelection = { province: "", city: "", district: "" };

export function LocationOnboardingModal({
  open,
  onClose,
  onSaved,
  initialLocation,
  dismissable = true,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  initialLocation?: InitialLocation;
  dismissable?: boolean;
}) {
  const [region, setRegion] = useState<RegionSelection>(EMPTY_REGION);
  const [street, setStreet] = useState("");
  const [communityLabel, setCommunityLabel] = useState("");
  const [communityName, setCommunityName] = useState("");
  const [building, setBuilding] = useState("");

  const [suggestions, setSuggestions] = useState<CommunitySuggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState<CommunitySuggestion | null>(null);

  const [locating, setLocating] = useState(false);
  const [locateNotice, setLocateNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 打开时回显当前定位
  useEffect(() => {
    if (!open) return;
    if (initialLocation) {
      setRegion({
        province: initialLocation.province ?? "",
        city: initialLocation.city ?? "",
        district: initialLocation.district ?? "",
      });
      setStreet(initialLocation.street ?? "");
      setCommunityLabel(initialLocation.community_label ?? "");
      setCommunityName(initialLocation.community_name ?? "");
      setBuilding(initialLocation.building ?? "");
    } else {
      setRegion(EMPTY_REGION);
      setStreet("");
      setCommunityLabel("");
      setCommunityName("");
      setBuilding("");
    }
    setSuggestions([]);
    setActiveSuggestion(null);
    setLocateNotice(null);
    setError(null);
  }, [open, initialLocation]);

  // 历史小区模糊联想：输入小区名时检索同区县已存在的小区
  useEffect(() => {
    const q = communityName.trim();
    if (q.length < 1) {
      setSuggestions([]);
      return;
    }
    const handle = setTimeout(() => {
      let active = true;
      setSuggestLoading(true);
      const params = new URLSearchParams();
      if (region.province) params.set("province", region.province);
      if (region.city) params.set("city", region.city);
      if (region.district) params.set("district", region.district);
      params.set("q", q);
      void fetch(`/api/community/suggest?${params.toString()}`, { cache: "no-store" })
        .then(async (response) => (response.ok ? ((await response.json()) as { suggestions?: CommunitySuggestion[] }) : null))
        .then((payload) => {
          if (!active) return;
          setSuggestions(payload?.suggestions ?? []);
        })
        .catch(() => {
          if (active) setSuggestions([]);
        })
        .finally(() => {
          if (active) setSuggestLoading(false);
        });
      return () => {
        active = false;
      };
    }, 300);
    return () => clearTimeout(handle);
  }, [communityName, region.province, region.city, region.district]);

  if (!open) return null;

  function pickSuggestion(item: CommunitySuggestion) {
    setRegion({ province: item.province, city: item.city, district: item.district });
    setStreet(item.street);
    setCommunityLabel(item.community_label);
    setCommunityName(item.community_name);
    setActiveSuggestion(item);
    setSuggestions([]);
    setError(null);
  }

  // 弱化版定位：只拿经纬度并提示，绝不回填假数据
  function tryLocate() {
    setLocating(true);
    setLocateNotice(null);
    setError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocating(false);
      setLocateNotice("当前浏览器不支持定位，请手动选择您所在的城市。");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        setLocating(false);
        setLocateNotice("已获取到您的位置，为了精准匹配，请在下拉框中手动选择您的城市。");
      },
      () => {
        setLocating(false);
        setLocateNotice("未能获取定位，请手动选择您所在的城市。");
      },
      { timeout: 8000, maximumAge: 60000 }
    );
  }

  const canSave = communityName.trim().length >= 2 && !saving;
  const addressPreview = formatUserLocationAddress({
    province: region.province,
    city: region.city,
    district: region.district,
    street,
    community_label: communityLabel,
    community_name: communityName,
    building,
  });

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          province: region.province,
          city: region.city,
          district: region.district,
          street: street.trim(),
          community_label: communityLabel.trim(),
          community_name: communityName.trim(),
          building: building.trim(),
        }),
      });
      const payload = (await response.json()) as { ok?: boolean; message?: string; error?: string };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.message ?? payload.error ?? "保存位置失败");
      }
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存位置失败");
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    "mt-1 w-full min-w-0 rounded-lg border border-orange-100 bg-white px-3 py-2.5 text-sm text-stone-800 outline-none focus:border-orange-400";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-stone-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={dismissable ? onClose : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-modal-title"
        data-testid="location-onboarding-modal"
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-[1.75rem] border border-orange-200 bg-[#fffaf2] p-5 shadow-2xl sm:rounded-[1.75rem] sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold tracking-[0.2em] text-orange-700">15 分钟生活圈 · 网格定位</p>
            <h2 id="location-modal-title" className="mt-1 text-lg font-semibold text-stone-900">
              选择您的小区
            </h2>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              绑定后，楼栋级议题会精准推送给您；首页与「我的」会显示完整地址。只需设置一次。
            </p>
          </div>
          {dismissable && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="min-h-9 min-w-9 shrink-0 rounded-full border border-stone-200 bg-white text-stone-500"
            >
              ×
            </button>
          )}
        </div>

        {/* 隐私提示：替代原来的「自动定位到我的小区」按钮 */}
        <div
          data-testid="location-privacy-hint"
          className="mt-4 flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2.5"
        >
          <span aria-hidden className="text-sm leading-5">
            📍
          </span>
          <p className="text-[11px] leading-5 text-sky-900/80">
            为保护隐私，请手动选择您所在的网格区域（只需设置一次）。
          </p>
        </div>

        <button
          type="button"
          onClick={tryLocate}
          disabled={locating}
          className="mt-2 text-[11px] text-sky-700 underline-offset-2 hover:underline disabled:opacity-60"
        >
          {locating ? "正在获取位置…" : "试试用浏览器定位（仅作参考，仍需手动选择城市）"}
        </button>
        {locateNotice && (
          <p className="mt-1.5 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] leading-5 text-sky-800">{locateNotice}</p>
        )}

        <div className="mt-4 space-y-3">
          <div>
            <p className="text-xs text-stone-600">所在地区（省 / 市 / 区）</p>
            <div className="mt-1">
              <ChinaRegionCascade value={region} onChange={setRegion} />
            </div>
          </div>

          <label className="block text-xs text-stone-600">
            街道 / 乡镇
            <input
              data-testid="location-street"
              value={street}
              onChange={(event) => {
                setStreet(event.target.value);
                setActiveSuggestion(null);
              }}
              maxLength={30}
              placeholder="如：灵隐街道"
              autoComplete="address-level3"
              className={inputClass}
            />
          </label>

          <label className="block text-xs text-stone-600">
            社区（居委会 / 村委会）
            <input
              data-testid="location-community-label"
              value={communityLabel}
              onChange={(event) => {
                setCommunityLabel(event.target.value);
                setActiveSuggestion(null);
              }}
              maxLength={30}
              placeholder="如：灵隐社区"
              autoComplete="address-level2"
              className={inputClass}
            />
          </label>

          <label className="block text-xs text-stone-600">
            小区名称 <span className="text-rose-500">*</span>
            <input
              data-testid="location-community-name"
              value={communityName}
              onChange={(event) => {
                setCommunityName(event.target.value);
                setActiveSuggestion(null);
              }}
              maxLength={40}
              placeholder="如：阳光花园小区"
              autoComplete="address-level1"
              className={inputClass}
            />
          </label>

          {/* 历史小区模糊联想 */}
          {suggestLoading && (
            <p className="text-[11px] text-stone-400">正在查找同区县已有小区…</p>
          )}
          {!suggestLoading && suggestions.length > 0 && (
            <ul className="space-y-1.5 rounded-xl border border-orange-100 bg-white p-2">
              <li className="px-1 text-[10px] text-stone-400">同区县已有小区，点击可一键回填</li>
              {suggestions.map((item) => (
                <li key={item.community_id}>
                  <button
                    type="button"
                    onClick={() => pickSuggestion(item)}
                    className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-orange-50"
                  >
                    <span className="block text-sm font-medium text-stone-800">{item.community_name}</span>
                    <span className="block truncate text-[11px] text-stone-500">{item.full_address}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 楼栋：手输为主；命中已有小区且配置了楼栋时，提供快捷芯片 */}
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <p className="text-xs font-medium text-amber-900">所属楼栋 / 单元（可选）</p>
          <p className="mt-0.5 text-[11px] leading-5 text-amber-900/70">
            楼栋级议题只推送给对应楼栋居民。暂不绑定也能看全小区议题，之后可在「我的」里补充。
          </p>
          <input
            data-testid="location-building"
            value={building}
            onChange={(event) => setBuilding(event.target.value)}
            maxLength={20}
            placeholder="如：3号楼（不填则暂不绑定）"
            className="mt-2 w-full min-w-0 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:border-amber-400"
          />
          {activeSuggestion && activeSuggestion.buildings.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setBuilding("")}
                className={
                  building === ""
                    ? "rounded-full bg-stone-700 px-3 py-1 text-[11px] text-white"
                    : "rounded-full border border-stone-300 bg-white px-3 py-1 text-[11px] text-stone-600"
                }
              >
                暂不绑定
              </button>
              {activeSuggestion.buildings.map((b) => (
                <button
                  key={b}
                  type="button"
                  data-testid="location-building-chip"
                  onClick={() => setBuilding(b)}
                  className={
                    building === b
                      ? "rounded-full bg-amber-700 px-3 py-1 text-[11px] text-white"
                      : "rounded-full border border-amber-300 bg-white px-3 py-1 text-[11px] text-amber-900"
                  }
                >
                  {b}
                </button>
              ))}
            </div>
          )}
        </div>

        {addressPreview && (
          <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 text-[11px] text-stone-600">
            地址预览：<span className="font-medium text-stone-800">{addressPreview}</span>
          </p>
        )}

        {error && <p className="mt-3 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-800">{error}</p>}

        <div className="mt-5 flex items-center justify-end gap-2">
          {dismissable && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-200 px-4 py-2 text-sm text-stone-600 hover:bg-stone-50"
            >
              稍后再说
            </button>
          )}
          <button
            type="button"
            data-testid="location-save"
            disabled={!canSave}
            onClick={() => void save()}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {saving ? "保存中…" : "保存并进入"}
          </button>
        </div>
      </div>
    </div>
  );
}
