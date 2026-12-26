// unipile-connect  (Unipile API v2)
// -----------------------------------------------------------------------------
// Creates a Unipile Hosted Auth link for the signed-in Supabase user so they
// can connect their Instagram account through Unipile's already-approved app
// (no Meta App Review on our side). The UNIPILE_API_KEY is secret and used only
// here.
//
// v2 identifies the user on return via a `state` parameter echoed to the
// callback. We sign it (HMAC) so a forged callback cannot bind someone else's
// account to a victim. redirect_uri points at our unipile-callback function.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy unipile-connect

import { createClient } from "jsr:@supabase/supabase-js@2";

const UNIPILE_API_URL = (Deno.env.get("UNIPILE_API_URL") ?? "https://api.unipile.com/v2").replace(/\/+$/, "");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const UNIPILE_API_KEY = reqEnv("UNIPILE_API_KEY");
    const STATE_SECRET = reqEnv("UNIPILE_STATE_SECRET");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    // Where to send the user after the callback finishes.
    let web = SUPABASE_URL;
    try {
      const body = await req.json();
      if (typeof body?.redirect === "string" && body.redirect) web = body.redirect;
    } catch { /* default */ }

    // Signed state carrying our user id and the web return URL.
    const state = await signState({ u: user.id, r: web }, STATE_SECRET);
    const redirectUri = `${SUPABASE_URL}/functions/v1/unipile-callback`;

    const payload = {
      providers: "instagram", // v2 provider names are lowercase
      expires_on: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      redirect_uri: redirectUri,
      state,
      // Force the credentials (username/password) method. The default also
      // offers UniLogin, which needs a browser extension and hangs after
      // "Allow" when the extension is not installed. To also allow importing a
      // browser session cookie, use ["credentials", "cookies"].
      config: {
        instagram: { allow_methods: ["credentials"] },
      },
    };

    const res = await fetch(`${UNIPILE_API_URL}/auth/link`, {
      method: "POST",
      headers: {
        "X-API-KEY": UNIPILE_API_KEY,
        "accept": "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    const link = body?.link ?? body?.url ?? body?.data?.link;
    if (!res.ok || !link) {
      console.error("unipile link failed:", res.status, body);
      return json({ error: "unipile_link_failed", detail: body?.title ?? body?.message ?? null }, 502);
    }

    return json({ url: link }, 200);
  } catch (e) {
    console.error("unipile-connect error:", e);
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
  let s = btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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
