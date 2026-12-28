import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
function validUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.toLowerCase()));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ ok: false, error: "method_not_allowed" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 8192) return reply({ ok: false, error: "request_too_large" }, 413);
    const body = JSON.parse(raw);
    const { action, install_id: installId, install_token: installToken } = body ?? {};
    if (!validUuid(installId) || typeof installToken !== "string" || !/^[0-9a-f]{64}$/i.test(installToken)) {
      return reply({ ok: false, error: "invalid_installation_credentials" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      (Deno.env.get("SUPABASE_SECRET_KEYS") ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"] : undefined);
    if (!url || !serviceKey) return reply({ ok: false, error: "server_configuration_error" }, 500);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const tokenHash = await sha256Hex(installToken);
    const { data: registered, error: registerError } = await admin.rpc("master_register_install", {
      p_install_id: installId, p_token_hash: tokenHash,
    });
    if (registerError) return reply({ ok: false, error: "installation_check_failed" }, 500);
    if (!registered?.ok) return reply({ ok: false, error: "installation_not_authorized" }, 401);

    if (action === "list") {
      const { data: notifications, error } = await admin.from("notifications")
        .select("id,title,body,published_at,image_urls")
        .eq("is_active", true)
        .lte("published_at", new Date().toISOString())
        .order("published_at", { ascending: false })
        .limit(100);
      if (error) return reply({ ok: false, error: "notifications_unavailable" }, 500);
      const ids = (notifications ?? []).map((item: any) => item.id);
      let reads: any[] = [];
      if (ids.length) {
        const { data, error: readError } = await admin.from("notification_reads")
          .select("notification_id,read_at")
          .eq("install_id", installId)
          .in("notification_id", ids);
        if (readError) return reply({ ok: false, error: "notification_state_unavailable" }, 500);
        reads = data ?? [];
      }
      const readMap = new Map(reads.map((row) => [row.notification_id, row.read_at]));
      return reply({ ok: true, items: (notifications ?? []).map((item: any) => ({
        ...item, is_read: readMap.has(item.id), read_at: readMap.get(item.id) ?? null,
      })) });
    }

    if (action === "mark_read") {
      if (!validUuid(body?.notification_id)) return reply({ ok: false, error: "invalid_notification" }, 400);
      const { data: notification, error: notificationError } = await admin.from("notifications")
        .select("id").eq("id", body.notification_id).eq("is_active", true)
        .lte("published_at", new Date().toISOString()).maybeSingle();
      if (notificationError || !notification) return reply({ ok: false, error: "notification_unavailable" }, 404);
      const { error } = await admin.from("notification_reads").upsert(
        { notification_id: body.notification_id, install_id: installId, read_at: new Date().toISOString() },
        { onConflict: "notification_id,install_id", ignoreDuplicates: false },
      );
      if (error) return reply({ ok: false, error: "notification_update_failed" }, 500);
      return reply({ ok: true });
    }
    return reply({ ok: false, error: "unknown_action" }, 400);
  } catch {
    return reply({ ok: false, error: "invalid_request" }, 400);
  }
});
