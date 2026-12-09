"use client";

import { useEffect, useState } from "react";
import {
  cascadePathForCommunity,
  findNodeByPath,
  nextLevelOptions,
  reverseGeocodeMock,
  type GridNode,
} from "@/lib/grid-locations";

const LEVEL_LABELS = ["省", "市", "区/县", "街道", "社区", "小区"];

export function LocationOnboardingModal({
  open,
  onClose,
  onSaved,
  initialCommunityId,
  initialBuilding,
  dismissable = true,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  initialCommunityId?: string;
  initialBuilding?: string;
  dismissable?: boolean;
}) {
  const [codes, setCodes] = useState<string[]>([]);
  const [building, setBuilding] = useState("");
  const [locating, setLocating] = useState(false);
  const [locateNotice, setLocateNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 打开时回显当前选择
  useEffect(() => {
    if (!open) return;
    if (initialCommunityId) {
      setCodes(cascadePathForCommunity(initialCommunityId));
      setBuilding(initialBuilding ?? "");
    } else {
      setCodes([]);
      setBuilding("");
    }
    setLocateNotice(null);
    setError(null);
  }, [open, initialCommunityId, initialBuilding]);

  if (!open) return null;

  const leaf: GridNode | null = findNodeByPath(codes);
  const communityId = leaf?.community_id;
  const buildings = leaf?.buildings ?? [];
  const reachedCommunity = codes.length === LEVEL_LABELS.length;

  function selectAt(depth: number, code: string) {
    setError(null);
    setLocateNotice(null);
    setCodes((previous) => previous.slice(0, depth).concat(code));
    setBuilding("");
  }

  function applyMock(lat: number, lng: number) {
    const result = reverseGeocodeMock(lat, lng);
    setCodes(cascadePathForCommunity(result.community_id));
    setBuilding(result.building);
    setLocating(false);
    setLocateNotice("已根据定位匹配到所在小区与楼栋，确认无误后点击保存。");
  }

  function locate() {
    setLocating(true);
    setLocateNotice(null);
    setError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      // 不支持定位 API：演示用模拟坐标兜底，保证流程不中断
      applyMock(30.2467, 120.1551);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => applyMock(position.coords.latitude, position.coords.longitude),
      () => applyMock(30.2467, 120.1551),
      { timeout: 8000, maximumAge: 60000 }
    );
  }

  async function save() {
    if (!communityId || saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ community_id: communityId, building }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "保存位置失败");
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存位置失败");
    } finally {
      setSaving(false);
    }
  }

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
              绑定到具体楼栋后，楼栋级议题会精准推送给您；首页也会显示您所在的小区与楼栋。
            </p>
          </div>
          {dismissable && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="min-h-9 min-w-9 rounded-full border border-stone-200 bg-white text-stone-500"
            >
              ×
            </button>
          )}
        </div>

        <button
          type="button"
          data-testid="location-auto-detect"
          onClick={locate}
          disabled={locating}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
        >
          📍 {locating ? "正在定位…" : "自动定位到我的小区"}
        </button>
        {locateNotice && (
          <p className="mt-2 rounded-lg bg-teal-50 p-2 text-[11px] leading-5 text-teal-800">{locateNotice}</p>
        )}

        <div className="mt-4 space-y-3">
          {LEVEL_LABELS.map((label, depth) => {
            const options = nextLevelOptions(codes.slice(0, depth));
            const selected = codes[depth] ?? "";
            const enabled = depth === 0 || codes.length > depth;
            return (
              <label key={label} className="block text-xs text-stone-600">
                {label}
                <select
                  value={selected}
                  disabled={!enabled}
                  onChange={(event) => selectAt(depth, event.target.value)}
                  data-testid={`location-level-${label}`}
                  className="mt-1 w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 disabled:opacity-50"
                >
                  <option value="">请选择{label}</option>
                  {options.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>

        {reachedCommunity && communityId && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
            <p className="text-xs font-medium text-amber-900">所属楼栋 / 单元（可选）</p>
            <p className="mt-0.5 text-[11px] leading-5 text-amber-900/70">
              楼栋级议题只推送给对应楼栋居民。暂不绑定也能看全小区议题，之后可在「我的」里补充。
            </p>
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
              {buildings.map((b) => {
                const active = building === b;
                return (
                  <button
                    key={b}
                    type="button"
                    data-testid="location-building-chip"
                    onClick={() => setBuilding(b)}
                    className={
                      active
                        ? "rounded-full bg-amber-700 px-3 py-1 text-[11px] text-white"
                        : "rounded-full border border-amber-300 bg-white px-3 py-1 text-[11px] text-amber-900"
                    }
                  >
                    {b}
                  </button>
                );
              })}
            </div>
          </div>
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
            disabled={!reachedCommunity || !communityId || saving}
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
