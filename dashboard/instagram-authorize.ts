// =============================================================================
// instagram-authorize  (Unified Login — DASHBOARD single-file version)
// Supabase Dashboard -> Edge Functions -> Deploy a new function
//   Name:        instagram-authorize
//   Verify JWT:  ON  (leave the default enabled)
// Paste this whole file as the function code.
// =============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// --- signed state helper (inlined) ---
const encoder = new TextEncoder();
function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function importKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
  );
}
async function signState(
  payload: { uid: string; redirect: string; nonce: string; iat: number },
  secret: string,
): Promise<string> {
  const body = b64urlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await importKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return `${body}.${b64urlEncode(sig)}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const META_APP_ID = Deno.env.get("META_APP_ID");
    const META_CONFIG_ID = Deno.env.get("META_CONFIG_ID");
    const INSTAGRAM_REDIRECT_URI = Deno.env.get("INSTAGRAM_REDIRECT_URI");
    const STATE_SECRET = Deno.env.get("STATE_SECRET");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    const ALLOWED_REDIRECTS = (Deno.env.get("ALLOWED_REDIRECTS") ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean);

    if (!META_APP_ID || !META_CONFIG_ID || !INSTAGRAM_REDIRECT_URI ||
        !STATE_SECRET || !SUPABASE_URL || !SUPABASE_ANON_KEY ||
        ALLOWED_REDIRECTS.length === 0) {
      return json({ error: "server_misconfigured" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    let redirect = ALLOWED_REDIRECTS[0];
    if (req.method === "POST") {
      try {
        const body = await req.json();
        if (typeof body?.redirect === "string" && body.redirect) redirect = body.redirect;
      } catch { /* defaults */ }
    }
    if (!ALLOWED_REDIRECTS.some((p) => redirect.startsWith(p))) {
      return json({ error: "redirect_not_allowed" }, 400);
    }

    const state = await signState(
      { uid: user.id, redirect, nonce: crypto.randomUUID(), iat: Math.floor(Date.now() / 1000) },
      STATE_SECRET,
    );

    // Unified Login dialog — permissions come from config_id, so NO scope param.
    const authorizeUrl = new URL("https://www.facebook.com/dialog/oauth");
    authorizeUrl.searchParams.set("client_id", META_APP_ID);
    authorizeUrl.searchParams.set("config_id", META_CONFIG_ID);
    authorizeUrl.searchParams.set("redirect_uri", INSTAGRAM_REDIRECT_URI);
    authorizeUrl.searchParams.set("response_type", "code");
    // Ensure Meta returns a `code` (not a token) even if the config default differs.
    authorizeUrl.searchParams.set("override_default_response_type", "true");
    authorizeUrl.searchParams.set("state", state);

    return json({ authorize_url: authorizeUrl.toString() }, 200);
  } catch (e) {
    console.error("instagram-authorize error:", e);
    return json({ error: "internal_error" }, 500);
  }
});

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
