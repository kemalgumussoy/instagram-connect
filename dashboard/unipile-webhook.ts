// unipile-webhook
// -----------------------------------------------------------------------------
// Unipile calls this URL (notify_url) after a user connects an account via
// Hosted Auth. Payload: { status, account_id, name } where `name` is the
// Supabase user id we passed in unipile-connect. We fetch the account's display
// name and upsert the connection with the service role.
//
// No Supabase JWT is sent by Unipile, so deploy WITHOUT JWT verification and
// protect it with a shared ?secret= query param (UNIPILE_WEBHOOK_SECRET):
//   supabase functions deploy unipile-webhook --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const UNIPILE_WEBHOOK_SECRET = reqEnv("UNIPILE_WEBHOOK_SECRET");
    if (url.searchParams.get("secret") !== UNIPILE_WEBHOOK_SECRET) {
      return json({ error: "forbidden" }, 403);
    }

    const UNIPILE_DSN = reqEnv("UNIPILE_DSN").replace(/\/+$/, "");
    const UNIPILE_API_KEY = reqEnv("UNIPILE_API_KEY");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    const body = await req.json().catch(() => ({}));
    const status = String(body?.status ?? "");
    const accountId = String(body?.account_id ?? "");
    const userId = String(body?.name ?? ""); // our Supabase user id

    if (!accountId || !userId) {
      return json({ error: "missing_fields" }, 400);
    }
    // Only act on successful connect/reconnect.
    if (status && !/SUCCESS|RECONNECTED|CREATED/i.test(status)) {
      return json({ ok: true, ignored: status }, 200);
    }

    // Best-effort: fetch account to get a human username/display name.
    let username: string | null = null;
    try {
      const accRes = await fetch(`${UNIPILE_DSN}/api/v1/accounts/${accountId}`, {
        headers: { "X-API-KEY": UNIPILE_API_KEY, "accept": "application/json" },
      });
      const acc = await accRes.json();
      username = acc?.name ?? acc?.username ?? acc?.connection_params?.im?.username ?? null;
    } catch { /* non-fatal */ }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: userId,
        instagram_user_id: accountId, // Unipile account id = our handle for API calls
        username,
        access_token: null, // token stays on Unipile's side
        token_expires_at: null,
        scopes: [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (upsertErr) {
      console.error("upsert failed:", upsertErr);
      return json({ error: "db_upsert_failed" }, 500);
    }

    return json({ ok: true }, 200);
  } catch (e) {
    console.error("unipile-webhook fatal:", e);
    return json({ error: "internal_error" }, 500);
  }
});

function reqEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}
function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
