// Supabase Edge Function: send-message
// 服务端角色校验：非成员不可发言；system 消息仅 facilitator/admin/发起人；PAUSED/CLOSED 冻结。
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "MISSING_ENV" }, 500);

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const {
    data: { user },
  } = await userClient.auth.getUser();
  if (!user) return json({ error: "UNAUTHORIZED" }, 401);

  let body: { issue_id?: string; message_type?: string; body?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }
  if (!body.issue_id) return json({ error: "MISSING_ISSUE_ID" }, 400);

  const messageType = body.message_type === "system" ? "system" : "text";
  const text = (body.body ?? "").trim();
  if (messageType === "text" && !text) return json({ error: "EMPTY_MESSAGE" }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const [{ data: issue }, { data: membership }, { data: profile }] = await Promise.all([
    admin.from("issues").select("id, current_stage, created_by").eq("id", body.issue_id).maybeSingle(),
    admin.from("issue_members").select("user_id").eq("issue_id", body.issue_id).eq("user_id", user.id).maybeSingle(),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);

  if (!issue) return json({ error: "ISSUE_NOT_FOUND" }, 404);

  const isMember = Boolean(membership);
  const isHost = issue.created_by === user.id;
  const role = profile?.role ?? "resident";

  if (!isMember && !isHost) {
    return json({ error: "NOT_ISSUE_MEMBER", message: "你不是该议题成员，无法在议见厅发言" }, 403);
  }
  if (messageType === "system" && !(isHost || role === "facilitator" || role === "admin")) {
    return json({ error: "FORBIDDEN_SYSTEM_MESSAGE", message: "只有主持人、管理员或议题发起人可以发送系统消息" }, 403);
  }
  if ((issue.current_stage === "PAUSED" || issue.current_stage === "CLOSED") && messageType !== "system") {
    return json({ error: "ISSUE_FROZEN", message: "议题已冻结：可以查看，不能发送新消息" }, 409);
  }

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({ issue_id: body.issue_id, sender_id: user.id, message_type: messageType, body: text, payload: {} })
    .select()
    .single();

  if (error) {
    const frozen = error.message.includes("ISSUE_FROZEN_READ_ONLY");
    return json({ error: frozen ? "ISSUE_FROZEN" : "MESSAGE_INSERT_FAILED", message: error.message }, frozen ? 409 : 400);
  }

  if (messageType === "system") {
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "system_message_sent",
      target_type: "issue",
      target_id: body.issue_id,
      metadata: { message_id: message.id },
    });
  }

  return json({ message }, 201);
});
