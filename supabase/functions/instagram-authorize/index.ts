// instagram-authorize  (Unified Login)
// -----------------------------------------------------------------------------
// Returns a ready-to-open Facebook Login for Business / Instagram "Unified
// Login" authorize URL for the CURRENTLY AUTHENTICATED Supabase user.
//
// Unified Login uses the META app id + a login CONFIGURATION (config_id) created
// under "API setup with Unified login". Permissions come from that configuration
// (NOT from a `scope` URL param). This function runs WITH JWT verification, so
// the user id is read from the verified token and embedded in an HMAC-signed
// `state` that the callback trusts.
//
// Deploy:  supabase functions deploy instagram-authorize   (JWT verification ON)

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { signState } from "../_shared/state.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const META_APP_ID = Deno.env.get("META_APP_ID");
    const META_CONFIG_ID = Deno.env.get("META_CONFIG_ID");
    const INSTAGRAM_REDIRECT_URI = Deno.env.get("INSTAGRAM_REDIRECT_URI");
    const STATE_SECRET = Deno.env.get("STATE_SECRET");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    const ALLOWED_REDIRECTS = (Deno.env.get("ALLOWED_REDIRECTS") ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean);

    if (
      !META_APP_ID || !META_CONFIG_ID || !INSTAGRAM_REDIRECT_URI ||
      !STATE_SECRET || !SUPABASE_URL || !SUPABASE_ANON_KEY ||
      ALLOWED_REDIRECTS.length === 0
    ) {
      return json({ error: "server_misconfigured" }, 500);
    }

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) {
      return json({ error: "unauthorized" }, 401);
    }

    // Where to send the user back to after the whole flow. Must be allow-listed.
    let redirect = ALLOWED_REDIRECTS[0];
    if (req.method === "POST") {
      try {
        const body = await req.json();
        if (typeof body?.redirect === "string" && body.redirect) {
          redirect = body.redirect;
        }
      } catch { /* defaults */ }
    }
    if (!ALLOWED_REDIRECTS.some((p) => redirect.startsWith(p))) {
      return json({ error: "redirect_not_allowed" }, 400);
    }

    const state = await signState(
      {
        uid: user.id,
        redirect,
        nonce: crypto.randomUUID(),
        iat: Math.floor(Date.now() / 1000),
      },
      STATE_SECRET,
    );

    // Unified Login dialog. Permissions are defined by config_id, so we do NOT
    // pass a `scope` param here.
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
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
