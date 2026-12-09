import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * service_role 客户端：仅可在服务端使用（Route Handler / Edge Function）。
 * 严禁在客户端组件中导入本文件。
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("缺少 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  }
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
