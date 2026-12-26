// social-connect  (SocialAPI.ai)
// -----------------------------------------------------------------------------
// Starts connecting the signed-in Supabase user's Instagram account through
// SocialAPI.ai's Meta-approved app (official Instagram OAuth — no password, no
// Meta App Review on our side). SOCIALAPI_KEY is secret and used only here.
//
// We sign a `state` (Supabase user id + web return URL) so a forged callback
// cannot bind someone else's account to a victim. redirect_uri points at our
// social-callback function.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy social-connect

import { createClient } from "jsr:@supabase/supabase-js@2";

const SOCIALAPI_URL = (Deno.env.get("SOCIALAPI_URL") ?? "https://api.social-api.ai/v1").replace(/\/+$/, "");
// Permissions for a comment bot + DM. Trim or extend as needed.
// Permissions per platform. Instagram adds DMs; YouTube has no DMs.
const PERMISSIONS: Record<string, string[]> = {
  instagram: ["posts.read", "comments.read", "comments.write", "messages.read", "messages.write"],
  youtube: ["posts.read", "posts.write", "comments.read", "comments.write", "analytics.read"],
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const SOCIALAPI_KEY = reqEnv("SOCIALAPI_KEY");
    const STATE_SECRET = reqEnv("STATE_SECRET");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    // Read the return URL and target platform from the request.
    let web = SUPABASE_URL;
    let platform = "instagram";
    try {
      const body = await req.json();
      if (typeof body?.redirect === "string" && body.redirect) web = body.redirect;
      if (typeof body?.platform === "string" && PERMISSIONS[body.platform]) platform = body.platform;
    } catch { /* defaults */ }

    // Reuse an existing brand so we don't hit the plan's brand limit. The free
    // plan allows only a couple of brands; omitting brand_id creates a new one
    // per connection and fails with billing.brands_limit.
    let brandId = Deno.env.get("SOCIALAPI_BRAND_ID") ?? "";
    if (!brandId) {
      try {
        const br = await fetch(`${SOCIALAPI_URL}/brands`, {
          headers: { "Authorization": `Bearer ${SOCIALAPI_KEY}`, "accept": "application/json" },
        });
        const bj = await br.json();
        brandId = bj?.data?.[0]?.id ?? "";
      } catch { /* fall back to auto-create */ }
    }

    const state = await signState({ u: user.id, r: web, p: platform }, STATE_SECRET);
    const redirectUri = `${SUPABASE_URL}/functions/v1/social-callback`;

    const payload: Record<string, unknown> = {
      platform,
      redirect_uri: redirectUri,
      state,
      permissions: PERMISSIONS[platform],
      select_account: true, // let the person pick which account
    };
    if (brandId) payload.brand_id = brandId;

    const res = await fetch(`${SOCIALAPI_URL}/accounts/connect`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${SOCIALAPI_KEY}`,
        "accept": "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    const link = body?.auth_url;
    if (!res.ok || !link) {
      console.error("socialapi connect failed:", res.status, body);
      return json({ error: "connect_failed", detail: body?.error?.message ?? body?.error ?? null }, 502);
    }

    return json({ url: link }, 200);
  } catch (e) {
    console.error("social-connect error:", e);
    return json({ error: "internal_error" }, 500);
  }
});

// --- signed state helpers -----------------------------------------------------
async function signState(obj: Record<string, string>, secret: string): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify(obj)));
  const sig = await hmac(payload, secret);
  return `${payload}.${sig}`;
}
async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return b64url(new Uint8Array(sig));
}
function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function reqEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}
function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
