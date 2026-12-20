import type { createAdminClient } from "@/lib/supabase/admin";
import {
  COMMUNITIES,
  communityName,
  createCustomCommunityId,
} from "@/lib/community";
import {
  BUILTIN_COMMUNITY_REGIONS,
  regionLabel,
  type CommunityRegion,
} from "@/lib/community-regions";
import { setCommunitySettings } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

export interface CommunityDirectoryItem extends CommunityRegion {
  id: string;
  name: string;
  region_label: string;
  is_builtin: boolean;
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 小区名录：内置演示社区 + 居民申请创建的自定义小区。
 * 不新增表：自定义小区来自 audit_logs(action=community_settings_updated / community_created)。
 */
export async function listCommunityDirectory(admin: Admin): Promise<CommunityDirectoryItem[]> {
  const items = new Map<string, CommunityDirectoryItem>();
  for (const community of COMMUNITIES) {
    const region = BUILTIN_COMMUNITY_REGIONS[community.id] ?? { province: "", city: "", district: "" };
    items.set(community.id, {
      id: community.id,
      name: community.name,
      province: region.province,
      city: region.city,
      district: region.district,
      region_label: regionLabel(region),
      is_builtin: true,
    });
  }

  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .in("action", ["community_settings_updated", "community_created"])
    .order("created_at", { ascending: false })
    .limit(400);
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const id = clean(meta.community_id);
    if (!id || !id.startsWith("custom:") || items.has(id)) continue;
    const name = clean(meta.name) || clean(meta.community_label) || communityName(id);
    if (!name) continue;
    const region = {
      province: clean(meta.province),
      city: clean(meta.city),
      district: clean(meta.district),
    };
    items.set(id, {
      id,
      name,
      ...region,
      region_label: regionLabel(region),
      is_builtin: false,
    });
  }
  return Array.from(items.values());
}

export async function searchCommunityDirectory(
  admin: Admin,
  input: { q?: string; province?: string; city?: string; district?: string }
): Promise<CommunityDirectoryItem[]> {
  const q = clean(input.q).toLowerCase();
  const province = clean(input.province);
  const city = clean(input.city);
  const district = clean(input.district);
  const all = await listCommunityDirectory(admin);
  return all.filter((item) => {
    if (province && item.province !== province) return false;
    if (city && item.city !== city) return false;
    if (district && item.district !== district) return false;
    if (!q) return true;
    const haystack = `${item.name} ${item.province} ${item.city} ${item.district}`.toLowerCase();
    return haystack.includes(q);
  });
}

export async function findCommunityByName(admin: Admin, rawName: string) {
  const name = clean(rawName);
  if (!name) return null;
  const all = await listCommunityDirectory(admin);
  return all.find((item) => item.name === name) ?? null;
}

export async function createCommunityRecord(
  admin: Admin,
  actorId: string,
  input: { name: string; province?: string; city?: string; district?: string }
): Promise<CommunityDirectoryItem> {
  const name = clean(input.name);
  const province = clean(input.province);
  const city = clean(input.city);
  const district = clean(input.district);
  const id = createCustomCommunityId(name);
  await setCommunitySettings(admin, id, actorId, {
    name,
    province,
    city,
    district,
    street: "",
    community_label: name,
    buildings: [],
    require_photo_evidence: false,
  });
  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "community_created",
    target_type: "community",
    target_id: null,
    metadata: { community_id: id, name, province, city, district },
  });
  const region = { province, city, district };
  return {
    id,
    name,
    ...region,
    region_label: regionLabel(region),
    is_builtin: false,
  };
}
