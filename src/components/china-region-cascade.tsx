"use client";

import { regionData, type DataItem } from "element-china-area-data";

/**
 * 全国省 - 市 - 区/县 三级级联选择（真实行政区划数据来自 element-china-area-data）。
 * 只替换“假定位”：不再依赖浏览器经纬度硬编码到某个小区；
 * 定位失败或没有数据时，管理员可平稳地手动逐级选择，绝不卡死在默认地点。
 */
export interface RegionSelection {
  province: string;
  city: string;
  district: string;
}

const EMPTY: RegionSelection = { province: "", city: "", district: "" };

function findByName(list: DataItem[] | undefined, name: string): DataItem | null {
  if (!list || !name) return null;
  return list.find((item) => item.label === name) ?? null;
}

export function ChinaRegionCascade({
  value,
  onChange,
  disabled = false,
}: {
  value: RegionSelection;
  onChange: (next: RegionSelection) => void;
  disabled?: boolean;
}) {
  const provinces = regionData;
  const provinceNode = findByName(provinces, value.province);
  const cities = provinceNode?.children ?? [];
  const cityNode = findByName(cities, value.city);
  const districts = cityNode?.children ?? [];

  const selectClass =
    "mt-1 w-full min-w-0 rounded-lg border border-orange-100 bg-white px-3 py-2.5 text-sm text-stone-800 outline-none focus:border-orange-400 disabled:bg-stone-50 disabled:text-stone-400";

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <label className="block min-w-0 text-xs text-stone-600">
        省 / 直辖市
        <select
          data-testid="region-province"
          value={value.province}
          disabled={disabled}
          onChange={(event) => onChange({ ...EMPTY, province: event.target.value })}
          className={selectClass}
        >
          <option value="">请选择省份</option>
          {provinces.map((province) => (
            <option key={province.value} value={province.label}>
              {province.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block min-w-0 text-xs text-stone-600">
        市 / 地区
        <select
          data-testid="region-city"
          value={value.city}
          disabled={disabled || !provinceNode}
          onChange={(event) =>
            onChange({ ...value, city: event.target.value, district: "" })
          }
          className={selectClass}
        >
          <option value="">{provinceNode ? "请选择城市" : "请先选择省份"}</option>
          {cities.map((city) => (
            <option key={city.value} value={city.label}>
              {city.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block min-w-0 text-xs text-stone-600">
        区 / 县
        <select
          data-testid="region-district"
          value={value.district}
          disabled={disabled || !cityNode}
          onChange={(event) => onChange({ ...value, district: event.target.value })}
          className={selectClass}
        >
          <option value="">{cityNode ? "请选择区县" : "请先选择城市"}</option>
          {districts.map((district) => (
            <option key={district.value} value={district.label}>
              {district.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
