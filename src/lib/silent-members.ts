/**
 * 第六十八阶段 T3 专项能力：沉默者代表（纯函数）。
 * 识别 30 天无公开发言 / 无快速表态的已加入居民，只在主任台/群信息提醒人数，
 * 永远不输出姓名、房号，不公开点名。
 */

export interface SilentMemberInput {
  id: string;
  building: string;
  is_official: boolean;
}

export interface SilentSummary {
  total: number;
  buildings: Array<{ building: string; count: number }>;
  note: string;
}

export function summarizeSilentMembers(
  members: SilentMemberInput[],
  activeUserIds: Iterable<string>
): SilentSummary {
  const active = new Set(activeUserIds);
  const byBuilding = new Map<string, number>();
  let total = 0;
  for (const member of members) {
    if (member.is_official) continue;
    if (active.has(member.id)) continue;
    total += 1;
    const building = member.building || "未绑定楼栋";
    byBuilding.set(building, (byBuilding.get(building) ?? 0) + 1);
  }
  const buildings = Array.from(byBuilding.entries())
    .map(([building, count]) => ({ building, count }))
    .sort((a, b) => b.count - a.count || a.building.localeCompare(b.building, "zh-CN"));
  return { total, buildings, note: "仅统计人数，不公开点名" };
}

export function silentReminderText(total: number): string {
  if (total <= 0) return "近 30 天没有长期未发声成员，参与面正常。";
  return `本小区有 ${total} 位未发声成员（30 天无公开发言）。不公开点名，建议主持人私下关心，不要公屏点名。`;
}
