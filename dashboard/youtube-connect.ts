// youtube-connect  (Google OAuth 2.0, direct)
// -----------------------------------------------------------------------------
// Builds a Google OAuth consent URL so the signed-in Supabase user can connect
// their YouTube channel with YOUR OWN Google Cloud OAuth app. We ask for the
// youtube.force-ssl scope (read + post/moderate comments) and offline access so
// youtube-callback can store a refresh token. GOOGLE_CLIENT_SECRET is never used
// here (only at token exchange); GOOGLE_CLIENT_ID is public.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy youtube-connect

import { createClient } from "jsr:@supabase/supabase-js@2";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/youtube.readonly",
].join(" ");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const GOOGLE_CLIENT_ID = reqEnv("GOOGLE_CLIENT_ID");
    const STATE_SECRET = reqEnv("STATE_SECRET");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");

    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    let web = SUPABASE_URL;
    try {
      const body = await req.json();
      if (typeof body?.redirect === "string" && body.redirect) web = body.redirect;
    } catch { /* default */ }

    const state = await signState({ u: user.id, r: web }, STATE_SECRET);
    const redirectUri = `${SUPABASE_URL}/functions/v1/youtube-callback`;

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", SCOPES);
    url.searchParams.set("access_type", "offline"); // get a refresh token
    url.searchParams.set("prompt", "consent");      // force refresh token every time
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", state);

    return json({ url: url.toString() }, 200);
  } catch (e) {
    console.error("youtube-connect error:", e);
    return json({ error: "internal_error" }, 500);
  }
});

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
