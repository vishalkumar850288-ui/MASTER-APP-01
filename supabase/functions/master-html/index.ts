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
function validToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.toLowerCase()));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ ok: false, error: "method_not_allowed" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 12000) return reply({ ok: false, error: "request_too_large" }, 413);
    const body = JSON.parse(raw);
    const { action, install_id: installId, install_token: installToken, batch_id: batchId } = body ?? {};
    if (action !== "load_html_batch" || !validUuid(installId) || !validToken(installToken) || !validUuid(batchId)) {
      return reply({ ok: false, error: "invalid_request" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      (Deno.env.get("SUPABASE_SECRET_KEYS") ? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"] : undefined);
    if (!url || !serviceKey) return reply({ ok: false, error: "server_configuration_error" }, 500);

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const tokenHash = await sha256Hex(installToken);
    const { data: access, error: accessError } = await admin.rpc("master_has_batch_access", {
      p_install_id: installId,
      p_token_hash: tokenHash,
      p_batch: batchId,
    });
    if (accessError) return reply({ ok: false, error: "access_check_failed" }, 500);
    if (!access?.ok) return reply({ ok: false, error: "installation_not_authorized" }, 401);
    if (!access?.has_access) {
      return reply({ ok: false, error: access?.reason === "device_verification_required" ? "device_verification_required" : "access_expired" }, 403);
    }

    const { data: batch, error: batchError } = await admin.from("batches")
      .select("html_enabled,html_storage_path")
      .eq("id", batchId)
      .eq("is_active", true)
      .is("deleted_at", null)
      .or("publish_at.is.null,publish_at.lte." + new Date().toISOString())
      .maybeSingle();
    if (batchError) return reply({ ok: false, error: "batch_query_failed" }, 500);
    if (!batch?.html_enabled || !batch.html_storage_path) return reply({ ok: false, error: "html_batch_unavailable" }, 404);

    const path = String(batch.html_storage_path).replace(/^\/+/, "");
    if (!path || path.split("/").some((part: string) => part === "..")) return reply({ ok: false, error: "invalid_storage_path" }, 400);
    const { data: signed, error: signError } = await admin.storage.from("master-protected").createSignedUrl(path, 900);
    if (signError || !signed?.signedUrl) return reply({ ok: false, error: "html_unavailable" }, 404);
    return reply({ ok: true, url: signed.signedUrl, expires_in: 900 });
  } catch {
    return reply({ ok: false, error: "invalid_request" }, 400);
  }
});
