import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isWechatAccountEmail } from "@/lib/wechat";
import type { GridImportRow } from "@/lib/grid-import";
import { getUserCommunity } from "@/lib/server/community-store";

const MAX_ROWS = 200;

function gridEmail(row: GridImportRow, index: number): string {
  const building = row.building.replace(/[^0-9]/g, "") || "0";
  const unit = row.unit.replace(/[^0-9A-Za-z]/g, "") || "0";
  const room = row.room.replace(/[^0-9A-Za-z]/g, "") || String(index + 1);
  return `grid-${building}-${unit}-${room}@yijian.local`;
}

/** 批量导入楼栋/住户：生成（或复用）住户账号，并绑定楼栋，形成社区网格 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会主持人或管理员可以批量导入住户" },
      { status: 403 }
    );
  }

  let body: { rows?: unknown };
  const communityId = await getUserCommunity(admin, user.id);
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  if (!Array.isArray(body.rows) || body.rows.length === 0) {
    return NextResponse.json({ error: "EMPTY_ROWS", message: "没有可导入的数据，请先上传 CSV。" }, { status: 400 });
  }

  const rows: GridImportRow[] = body.rows.slice(0, MAX_ROWS).map((raw) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    return {
      building: String(row.building ?? ""),
      unit: String(row.unit ?? ""),
      room: String(row.room ?? ""),
      name: String(row.name ?? "").trim().slice(0, 20),
      phone_tail: String(row.phone_tail ?? "").replace(/\D/g, "").slice(-4),
      role: String(row.role ?? "").trim().slice(0, 20),
      invite_code: String(row.invite_code ?? "").trim().toUpperCase().slice(0, 32),
    };
  });
  const invalid = rows.find((row) => !row.name || !/^[1-6]号楼$/.test(row.building));
  if (invalid) {
    return NextResponse.json(
      { error: "INVALID_ROW", message: `“${invalid.name || "未命名"}”的楼栋或姓名不完整，请检查 CSV。` },
      { status: 400 }
    );
  }

  // 预取现有账号，避免重复创建
  const known = new Map<string, string>();
  for (let page = 1; page <= 5; page += 1) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const users = data?.users ?? [];
    for (const item of users) {
      if (item.email) known.set(item.email.toLowerCase(), item.id);
    }
    if (users.length < 200) break;
  }

  const created: Array<{ email: string; name: string; building: string }> = [];
  const userIds: string[] = [];
  let reused = 0;

  // 每批 5 户，避免一次性打爆 Supabase 连接池
  for (let start = 0; start < rows.length; start += 5) {
    const batch = rows.slice(start, start + 5);
    await Promise.all(
      batch.map(async (row, offset) => {
        const index = start + offset;
        const email = gridEmail(row, index);
        let userId = known.get(email) ?? null;
        if (userId) {
          reused += 1;
        } else {
          const { data, error } = await admin.auth.admin.createUser({
            email,
            password: "123456",
            email_confirm: true,
            user_metadata: { display_name: row.name },
          });
          if (error || !data.user) return;
          userId = data.user.id;
          known.set(email, userId);
          created.push({ email, name: row.name, building: row.building });
        }
        await admin.from("profiles").upsert(
          { id: userId, display_name: row.name, role: "resident" },
          { onConflict: "id" }
        );
        userIds.push(userId);
      })
    );
  }

  // 一次性读取这些住户最新的楼栋绑定，只在变化时写入
  const currentBinding = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: logs } = await admin
      .from("audit_logs")
      .select("actor_id, metadata, created_at")
      .eq("action", "user_building")
      .in("actor_id", userIds)
      .order("created_at", { ascending: false });
    for (const log of logs ?? []) {
      const actor = log.actor_id as string;
      if (currentBinding.has(actor)) continue;
      const building = (log.metadata as Record<string, unknown> | null)?.building;
      if (typeof building === "string") currentBinding.set(actor, building);
    }
  }

  const bindingRows = await Promise.all(
    rows.map(async (row, index) => {
      const userId = known.get(gridEmail(row, index));
      if (!userId) return null;
      if (currentBinding.get(userId) === row.building) return null;
      return {
        actor_id: userId,
        action: "user_building",
        target_type: "profile",
        target_id: userId,
        metadata: { building: row.building, source: "grid_import", community_id: communityId },
      };
    })
  );
  const validBindings = bindingRows.filter((item): item is NonNullable<typeof item> => Boolean(item));
  // 新社区批量导入后，居民首次登录必须直接进入同一个社区，而不是默认演示社区
  const communityRows = rows.flatMap((row, index) => {
    const userId = known.get(gridEmail(row, index));
    if (!userId) return [];
    return [{
      actor_id: userId,
      action: "community_selected",
      target_type: "user",
      target_id: userId,
      metadata: { community_id: communityId, source: "grid_import" },
    }];
  });
  const auditRows = [...validBindings, ...communityRows];
  for (let start = 0; start < auditRows.length; start += 100) {
    await admin.from("audit_logs").insert(auditRows.slice(start, start + 100));
  }

  const buildingCounts = new Map<string, number>();
  for (const row of rows) buildingCounts.set(row.building, (buildingCounts.get(row.building) ?? 0) + 1);

  // 第七十五阶段：同一份导入名单写入服务端白名单条目（audit_logs），供快速加入校验；不公开返回
  const whitelistRows = rows.map((row) => ({
    actor_id: user.id,
    action: "community_whitelist_entry",
    target_type: "community",
    target_id: null,
    metadata: {
      community_id: communityId,
      name: row.name,
      building: row.building,
      room: row.room,
      phone_tail: row.phone_tail,
      role: row.role || "resident",
      invite_code: row.invite_code || "",
      active: true,
      source: "grid_import",
    },
  }));
  for (let start = 0; start < whitelistRows.length; start += 100) {
    await admin.from("audit_logs").insert(whitelistRows.slice(start, start + 100));
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "grid_imported",
    target_type: "community",
    target_id: null,
    metadata: {
      community_id: communityId,
      households: rows.length,
      created: created.length,
      reused,
      buildings: [...buildingCounts.entries()].map(([name, count]) => ({ name, count })),
    },
  });

  return NextResponse.json({
    imported: rows.length,
    created: created.length,
    reused,
    buildings: [...buildingCounts.entries()].map(([name, count]) => ({ name, count })),
    sample_accounts: created
      .filter((item) => !isWechatAccountEmail(item.email))
      .slice(0, 3)
      .map((item) => ({ ...item, password: "123456" })),
  });
}
