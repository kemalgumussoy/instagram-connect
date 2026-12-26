// instagram-store  (Instagram API with Facebook Login — Business Login for Instagram)
// -----------------------------------------------------------------------------
// In this flow the browser receives the user's long-lived token in a URL
// fragment (#long_lived_token=...), which never reaches a server. So the web
// client captures it and POSTs it here. This function:
//   1. verifies the Supabase user's JWT (JWT verification ON),
//   2. calls GET /me/accounts to find the Facebook Page + connected Instagram
//      Business account (and the non-expiring Page access token),
//   3. upserts the connection with the service role.
//
// No Meta app secret is used (implicit flow). Deploy WITH JWT verification:
//   supabase functions deploy instagram-store

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function graphBase(): string {
  const v = Deno.env.get("META_GRAPH_VERSION");
  return v ? `https://graph.facebook.com/${v}` : "https://graph.facebook.com";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");
    const graph = graphBase();

    // 1. Identify the Supabase user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    // Token captured by the browser from the redirect fragment.
    let token = "";
    try {
      const body = await req.json();
      token = String(body?.token ?? body?.long_lived_token ?? "").trim();
    } catch { /* ignore */ }
    if (!token) return json({ error: "missing_token" }, 400);

    // 2. Find the user's Page + connected Instagram Business account.
    const accUrl = new URL(`${graph}/me/accounts`);
    accUrl.searchParams.set(
      "fields",
      "id,name,access_token,instagram_business_account{id,username}",
    );
    accUrl.searchParams.set("access_token", token);
    const accRes = await fetch(accUrl.toString());
    const accJson = await accRes.json();
    if (!accRes.ok) {
      console.error("/me/accounts failed:", accJson);
      return json({ error: "me_accounts_failed", detail: accJson?.error?.message ?? null }, 400);
    }
    const pages = Array.isArray(accJson?.data) ? accJson.data : [];
    const page = pages.find((p: Record<string, unknown>) => p?.instagram_business_account);
    const iba = page?.instagram_business_account as { id?: string; username?: string } | undefined;
    if (!page || !iba?.id) {
      return json({ error: "no_instagram_business_account" }, 400);
    }

    // Prefer the (non-expiring) Page access token for later API calls.
    const pageToken = String(page.access_token ?? token);
    const instagramUserId = String(iba.id);
    const username = iba.username ?? null;

    // 3. Upsert with the service role.
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: user.id,
        instagram_user_id: instagramUserId,
        username,
        access_token: pageToken,
        token_expires_at: null, // Page token from a long-lived user token does not expire.
        scopes: [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (upsertErr) {
      console.error("upsert failed:", upsertErr);
      return json({ error: "db_upsert_failed" }, 500);
    }

    return json({ status: "ok", username: username ?? "" }, 200);
  } catch (e) {
    console.error("instagram-store fatal:", e);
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
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
